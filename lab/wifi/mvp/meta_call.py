"""Per-phone Meta relay and matched media-path evidence. No screen or sound input."""
from hashlib import blake2s
from ipaddress import ip_address
import re
import secrets
import struct
from types import SimpleNamespace

from airfield.wifi_support.metadata import MetadataParser
from .protocol_evidence import ip_bytes
from .video_evidence import VideoTraffic, udp_datagram, udp_payload, rtp_header

SCHEMA = 'meta-call-traffic-v2'
REALM = b'turner.facebook'
COOKIE = b'\x21\x12\xa4\x42'
PAIR = re.compile(rb'([A-Za-z0-9+/]{4,256}):([A-Za-z0-9+/]{4,256})')


def stun(data):
    if len(data)<20 or data[0]&0xc0 or data[4:8]!=COOKIE:return None
    kind, length=struct.unpack_from('!HH',data)
    if length%4 or length!=len(data)-20:return None
    fields={}; at=20
    while at<len(data):
        tag,size=struct.unpack_from('!HH',data,at)
        start=at+4; at=start+((size+3)//4)*4
        if at>len(data):return None
        if tag in (6,8,9,0x12,0x13,0x14,0x15,0x20,0x24,0x25,0x8029,0x802a,0xc057,0xdaba):
            if tag in fields:return None
            fields[tag]=data[start:start+size]
    return kind,fields


class LinkedMedia(VideoTraffic):
    def packet_header(self,packet):
        return packet.rtp


class CallAudio(LinkedMedia):
    kind='audio'

    def qualifies(self,q):
        span=(q[-1]['t']-q[0]['t'])/1e9
        if span<1.5 or len(q)<6:return False
        ticks=((q[-1]['stamp']-q[0]['stamp'])&0xffffffff)/span
        return (2<=len(q)/span<=65 and 43200<=ticks<=52800 and
                len({x['stamp'] for x in q})==len(q) and sum(x['size']<=512 for x in q)>=.95*len(q))


class MetaCall:
    def __init__(self,gateway,station):
        self.gateway=bytes.fromhex(gateway.replace(':','')); self.station=bytes.fromhex(station.replace(':',''))
        # Only this private display reader can inspect a matched non-public path.
        # The existing Internet-only selector, packet graphs and musical inputs use their own parser.
        self.parser=MetadataParser(gateway)
        self.key=secrets.token_bytes(16)
        self.reset()

    def reset(self):
        self.enabled=False; self.last=None; self.setup=self.check=-1e15; self.check_source=None
        self.challenges={}; self.relays={}; self.relay_nonces={}; self.pairs={}; self.paths={}
        self.advertised={}; self.nominations={}; self.path_sources={}
        self.transactions={}; self.continuing={}
        self.pending=[]
        self.meters={(kind,direction):cls(direction=direction) for kind,cls in
                     (('audio',CallAudio),('video',LinkedMedia)) for direction in ('up','down')}
        self.rates={}
        self.observed_headers={'up':0,'down':0}
        self.matched_headers={'up':0,'down':0}

    def digest(self,value):
        return blake2s(value,key=self.key,digest_size=16).digest()

    def pair(self,message):
        if not message or message[0]!=1:return None
        fields=message[1]; match=PAIR.fullmatch(fields.get(6,b''))
        if (not match or len(fields.get(8,b''))!=20 or len(fields.get(0x24,b''))!=4 or
                not any(len(fields.get(k,b''))==8 for k in (0x8029,0x802a))):return None
        return self.digest(b':'.join(sorted(match.groups())))

    def advertised_peer(self,value,mask):
        if len(value) not in (8,20) or value[:2]!=(b'\0\1' if len(value)==8 else b'\0\2'):return None
        port=int.from_bytes(value[2:4],'big')^0x2112
        host=bytes(v^m for v,m in zip(value[4:],mask))
        if not port or ip_address(host).is_multicast or ip_address(host).is_unspecified:return None
        return self.digest(host+port.to_bytes(2,'big'))

    def packet_peer(self,frame,direction):
        ip,start,_=udp_datagram(frame)
        offset,width=(12,4) if ip[0]>>4==4 else (8,16)
        if direction=='up':offset+=width; start+=2
        return self.digest(ip[offset:offset+width]+ip[start:start+2])

    def signaling(self,data,flow,direction,now,frame):
        message=stun(data)
        if not message:return
        kind,attrs=message
        if attrs.get(0x14)==REALM and 1<=len(attrs.get(0x15,b''))<=256:
            ip=ip_bytes(frame)
            offset,width=(12,4) if ip[0]>>4==4 else (8,16)
            if direction=='up':offset+=width
            remote=ip_address(ip[offset:offset+width])
            if not remote.is_global or remote.is_multicast:return
            nonce=self.digest(attrs[0x15])
            if kind==0x113 and direction=='down' and attrs.get(9,b'')[2:4]==b'\x04\x01':
                self.challenges[flow]=(nonce,now)
            elif kind==3 and direction=='up' and len(attrs.get(8,b''))==20:
                challenge=self.challenges.get(flow)
                if challenge and challenge[0]==nonce and 0<=now-challenge[1]<=10000:
                    self.relays[flow]=now; self.relay_nonces[flow]=nonce; self.setup=now
        if flow in self.relays and 0<=now-self.relays[flow]<=60000:
            if (kind==8 and direction=='up' and attrs.get(0x14)==REALM and len(attrs.get(8,b''))==20
                    and 0<len(attrs.get(6,b''))<=512 and 0<len(attrs.get(0x15,b''))<=256
                    and self.digest(attrs[0x15])==self.relay_nonces.get(flow)):
                peer=self.advertised_peer(attrs.get(0x12,b''),data[4:20])
                if peer:self.advertised[peer]=now
            if (kind,direction) in ((0x17,'down'),(0x16,'up')) and len(attrs.get(0x12,b'')) in (8,20):
                pair=self.pair(stun(attrs.get(0x13,b'')))
                if pair:self.pairs[pair]=now; self.setup=now
        transaction=flow,self.digest(data[8:20])
        if kind==0x101 and len(attrs.get(0x20,b'')) in (8,20) and len(attrs.get(8,b''))==20:
            nomination=self.nominations.pop(transaction,None)
            if nomination:
                pair,sent,at,source=nomination
                old=self.paths.get(flow)
                if sent!=direction and 0<=now-at<=2000 and (old is None or old[0]==pair):
                    self.paths[flow]=(pair,now)
                    if self.path_sources.get(flow)!='relay_session':self.path_sources[flow]=source
                    self.check=now;self.check_source=self.path_sources[flow]
        if flow in self.relays or flow in self.paths:
            # Two sides of the same transaction on the already matched connection.
            # A lone keep-alive cannot claim that an audio or video stream is present.
            if kind==1:
                self.transactions[transaction]=(direction,now)
            elif kind==0x101 and len(attrs.get(0x20,b'')) in (8,20):
                request=self.transactions.pop(transaction,None)
                if request and request[0]!=direction and 0<=now-request[1]<=2000:
                    self.check=now;self.check_source=self.path_sources.get(flow,'relay')
        direct=self.pair(message)
        if direct:
            # A reused tuple with new ICE credentials cannot inherit an older call.
            old=self.paths.get(flow)
            if old and old[0]!=direct:
                self.paths.pop(flow)
                self.path_sources.pop(flow,None)
                self.nominations={k:v for k,v in self.nominations.items() if k[0]!=flow}
                self.continuing={k:t for k,t in self.continuing.items() if k[0]!=flow}
                self.pending=[p for p in self.pending if p.flow!=flow]
                for meter in self.meters.values():meter.reset()
                self.rates.clear()
            if direct in self.pairs and 0<=now-self.pairs[direct]<=20000:
                self.paths[flow]=(direct,now);self.path_sources[flow]='relay_session'
            elif old and old[0]==direct and 0<=now-old[1]<=15000:
                self.paths[flow]=(direct,now)
            elif attrs.get(0x25)==b'' and len(attrs.get(0x802a,b''))==8 and self.relays:
                peer=self.packet_peer(frame,direction)
                if 0<=now-self.advertised.get(peer,-1e15)<=20000:
                    source='advertised_peer'
                elif (len(attrs.get(0xc057,b''))==4 and len(attrs.get(0xdaba,b''))==4 and
                      any(0<=now-t<=15000 for t in self.relays.values())):
                    # This is a real nominated ICE path, with the markers observed
                    # beside a Meta allocation. Its app ownership remains inferred.
                    source='concurrent_ice'
                else:return
                self.nominations[transaction]=(direct,direction,now,source)
        if (max(map(len,(self.paths,self.pairs,self.relays,self.challenges,self.advertised)))>64 or
                max(len(self.transactions),len(self.nominations))>128):self.reset()

    def observe(self,frame,length,router_ns,now):
        if not self.enabled or len(frame)!=length or length<42:return
        if not ((frame[:6]==self.gateway and frame[6:12]==self.station) or
                (frame[6:12]==self.gateway and frame[:6]==self.station)):return
        body=udp_payload(frame)
        if not body:return
        signal=len(body)>=20 and body[4:8]==COOKIE and body[0]<4
        # Dynamic RTP payload numbers are negotiated per call. Identify their
        # media by clock, cadence and sequence on a proven path.
        media=(self.paths or self.relays) and len(body)>=12 and body[0]>>6==2 and (body[1]&127)>=96
        if not signal and not media:return
        meta=self.parser.parse(frame,router_ns/1e9,length)
        if not meta or meta['protocol']!='udp':return
        flow,direction=meta['flow_id'],meta['direction']
        if signal:
            self.signaling(body,flow,direction,now,frame)
        else:
            header=rtp_header(body,range(96,128))
            if header is None:return
            self.observed_headers[direction]+=1
            if flow not in self.paths:return
            key=(flow,header['ssrc'],header['pt'],direction)
            if now-self.paths[flow][1]>15000 and now-self.continuing.get(key,-1e15)>1250:return
            if len(self.pending)>=2048:self.reset();return
            self.matched_headers[direction]+=1
            self.pending.append(SimpleNamespace(flow=flow,direction=direction,protocol='udp',valid=True,
                received_ms=now,observed_router_ns=router_ns,rtp=header))

    def advance(self,now,available):
        if not available or self.last is not None and not 0<=now-self.last<=750:
            if self.enabled:self.reset()
            if not available:return
        self.enabled=True
        if self.last is not None and now-self.last<250:return
        self.last=now
        self.challenges={k:v for k,v in self.challenges.items() if now-v[1]<=10000}
        self.relays={k:t for k,t in self.relays.items() if now-t<=60000}
        self.relay_nonces={k:v for k,v in self.relay_nonces.items() if k in self.relays}
        self.pairs={k:t for k,t in self.pairs.items() if now-t<=20000}
        self.transactions={k:v for k,v in self.transactions.items() if now-v[1]<=2000}
        self.nominations={k:v for k,v in self.nominations.items() if now-v[2]<=2000}
        self.advertised={k:t for k,t in self.advertised.items() if now-t<=20000}
        self.continuing={k:t for k,t in self.continuing.items() if now-t<=1250}
        recent_paths={k[0] for k in self.continuing}
        self.paths={k:v for k,v in self.paths.items() if now-v[1]<=15000 or k in recent_paths}
        self.path_sources={k:s for k,s in self.path_sources.items() if k in self.paths}
        for key,meter in self.meters.items():
            result=meter.update(self.pending,now,self.paths)
            valid=result['valid'] and result.get('mbps',0)>0
            self.rates[key]=result['mbps'] if valid else None
            if valid:
                stream=meter.selected
                self.continuing[(*stream,key[1])]=meter.streams[stream][-1]['receipt']
        self.pending.clear()

    def snapshot(self,now):
        available=self.enabled and self.last is not None and 0<=now-self.last<=750
        rates=self.rates if available else {}
        setup=available and 0<=now-self.setup<=2000
        path=available and 0<=now-self.check<=2000
        sources={self.path_sources.get(meter.selected[0]) for k,meter in self.meters.items() if rates.get(k) and meter.selected}
        return dict(schema=SCHEMA,revision='peer-candidates-v3',available=bool(available),call=bool(setup or path or any(rates.values())),
                    setup=bool(setup),setup_ms=self.setup if setup else None,
                    path_ms=self.check if path else None,path_link=self.check_source if path else None,
                    sample_ms=self.last if available else None,
                    audio_mbps=rates.get(('audio','up')),video_mbps=rates.get(('video','up')),
                    audio_in_mbps=rates.get(('audio','down')),video_in_mbps=rates.get(('video','down')),
                    media_link='concurrent_ice' if 'concurrent_ice' in sources else 'matched' if sources else None,
                    diagnostics=dict(relays=len(self.relays),pairs=len(self.pairs),paths=len(self.paths),advertised=len(self.advertised),
                                     observed_headers=dict(self.observed_headers),matched_headers=dict(self.matched_headers)))
