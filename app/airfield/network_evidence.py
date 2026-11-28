"""Per-phone router evidence, including an independent tunnel observation.

The activity classifier is unchanged; the presentation can route visible VPN
traffic to its own explicitly selected instrument.
"""
from collections import Counter, OrderedDict, deque
import ipaddress
import math
import re

from .network_catalogue import catalogue, hostname, system_service
from .network_wire import discovery_type, dns_messages, lease_facts, transport
from .local_disclosures import mdns_announcement, dhcp_announcement, text
from .http_disclosures import HTTP_FIELDS, disclosure
from .vpn_evidence import VpnEvidence

DISPLAY_FIELDS=('tcp.analysis.ack_rtt','tcp.analysis.retransmission','tcp.analysis.fast_retransmission',
                'tcp.analysis.spurious_retransmission','tls.handshake.ja4','tls.handshake.extensions_alpn_str',
                'tls.handshake.type','tls.handshake.version','tls.handshake.extensions.supported_version',
                'tls.handshake.ciphersuite','tls.handshake.extension.type')+HTTP_FIELDS
WINDOW=30000


def dns_hostname(raw):
    value=raw.lower().rstrip('.')
    return value if len(value)<=253 and all(re.fullmatch(r'[a-z0-9_-]{1,63}',p) for p in value.split('.')) else ''


SPOTIFY_SERVICE = '_spotify-connect._tcp.local'


def spotify_instance(name):
    suffix = '.' + SPOTIFY_SERVICE
    if name and name.lower().endswith(suffix):
        return text(name[:-len(suffix)]) or None


def remember(mapping,key,value,limit):
    mapping[key]=value
    mapping.move_to_end(key)
    if len(mapping)>limit:mapping.popitem(last=False)


class NetworkEvidence:
    fields=DISPLAY_FIELDS

    def __init__(self, gateway, mac, *, include_http=True):
        if not include_http:
            self.fields = DISPLAY_FIELDS[:-len(HTTP_FIELDS)]
        self.mac=bytes.fromhex(mac.replace(':',''))
        self.gateway=bytes.fromhex(gateway.replace(':',''))
        self.directory=catalogue()
        self.transport_details=True
        self.reset()

    def reset(self):
        self.vpn = VpnEvidence()
        self.slots=deque(maxlen=31)
        self.events=deque(maxlen=256)
        self.detail_seen=OrderedDict()
        self.queries=OrderedDict();self.answers=OrderedDict();self.flows=OrderedDict();self.peers=OrderedDict()
        self.sequence=0;self.end=None;self.cached=None
        self.http_diagnostic=dict(reader='http-disclosures-v4',field_rows=0,port80_payload_packets=0,
                                  decoded_requests=0,disclosures=0,last_disclosure=None)

    def bucket(self,t):
        second=int(t//1000)
        if not self.slots or self.slots[-1]['s']!=second:
            self.slots.append(dict(s=second,nets=Counter(),peers=set(),services=Counter(),trackers=Counter(),
                                   profiles=set(),protocols=set(),packets=0,rtt_sum=0.,rtt_n=0,repeated=0,limited=False))
        return self.slots[-1]

    def event(self,t,kind,label,source='Gateway',**extra):
        # Repeated handshakes/announcements must not crowd DNS out of the feed.
        if kind in ('Connection detail','Device detail','System contact','Listed domain contacted','Phone sought','Phone offered',
                    'Spotify device lookup','Spotify device advertised to phone','HTTP disclosure'):
            key=(kind,label,extra.get('field'),source)
            if kind=='HTTP disclosure':key+=(tuple(extra.get('details',())),extra.get('sensitive',False))
            if 0<=t-self.detail_seen.get(key,-float('inf'))<1000:return
            remember(self.detail_seen,key,t,512)
        self.sequence+=1;self.cached=None
        self.events.append(dict(id=self.sequence,t=round(t),kind=kind,label=label,source=source,**extra))

    def dns(self,w,up,msg,t,source):
        tx,reply,rcode,truncated,questions,records=msg
        if not questions or len(questions)!=1 or up==reply:return
        host,qt=questions[0];host=dns_hostname(host)
        domain=self.directory.public_domain(host)
        if not host:return
        # Both endpoints, transport, ID and the original question must match.
        pair=(w.src,w.sport,w.dst,w.dport) if up else (w.dst,w.dport,w.src,w.sport)
        key=(pair,w.proto,tx,host,qt)
        if not reply:
            remember(self.queries,key,t,256)
            self.event(t,'Asked for',host,source,host=host,domain=domain,qtype=qt);return
        asked=self.queries.pop(key,None)
        if asked is None or not 0<=t-asked<=10000:return
        if rcode or truncated:
            self.event(t,'DNS reply',host,source,host=host,domain=domain,qtype=qt,detail='Incomplete reply' if truncated else 'Resolver response code '+str(rcode));return
        aliases={}
        for owner,kind,ttl,val in records:
            if kind!=5 or not val:continue
            owner=dns_hostname(owner);target=dns_hostname(val)
            if not owner or not target:return
            if owner in aliases and aliases[owner][0]!=target:return
            aliases[owner]=(target,min(ttl,aliases.get(owner,(target,ttl))[1]))
        owner=host;ttl_limit=86400;visited=set();chain=[]
        while owner in aliases:
            if owner in visited or len(visited)>=12:return
            visited.add(owner);target,ttl=aliases[owner]
            item=dict(owner=owner,target=target,ttl=ttl)
            tracker=self.directory.tracker(target)
            if tracker:item['tracker']=dict(company=tracker[0],role=tracker[1],basis='Listed DNS alias; contact not established')
            chain.append(item)
            owner=target;ttl_limit=min(ttl_limit,ttl)
        rows=[(val,min(ttl,ttl_limit)) for name,kind,ttl,val in records
              if name==owner and kind in (1,28) and qt in (kind,255) and val]
        ttl=min((v for _,v in rows),default=None)
        alias=owner if owner!=host else ''
        self.event(t,'DNS reply',host,source,host=host,domain=domain,qtype=qt,alias=alias,
                   aliases=chain,ttl=ttl,answer_count=len(rows),
                   answers=[dict(address=str(ipaddress.ip_address(addr)),ttl=life) for addr,life in rows[:32]])
        for addr,life in rows[:32]:
            bindings={n:expiry for n,expiry in self.answers.get(addr,{}).items() if expiry>t}
            if life:bindings[host]=t+min(life,120)*1000
            else:bindings.pop(host,None)
            # Never silently narrow ambiguous bindings into a unique service claim.
            if len(bindings)>8:bindings={'Multiple domains':max(bindings.values())}
            remember(self.answers,addr,bindings,512)

    def packet(self,p):
        frame=p.evidence_frame
        w=transport(frame)
        if not w:return
        up=p.direction=='up'
        if (frame[6:12],frame[:6])!=((self.mac,self.gateway) if up else (self.gateway,self.mac)):return
        t=p.time_ms;b=self.bucket(t);addr=w.dst if up else w.src
        if addr not in self.peers:
            ip=ipaddress.ip_address(addr)
            if not ip.is_global or ip.is_multicast or ip.is_reserved:return
            remember(self.peers,addr,self.directory.network(addr) or (0,'Unlisted network'),512)
        network=self.peers[addr]
        self.vpn.observe(w, frame[w.body:w.end], p.direction, t)
        if up and w.proto==6 and w.dport==80 and w.end>w.body:self.http_diagnostic['port80_payload_packets']+=1
        b['packets']+=1
        if network in b['nets'] or len(b['nets'])<64:b['nets'][network]+=1
        else:b['limited']=True
        if len(b['peers'])<256:b['peers'].add(addr)
        else:b['limited']=True
        if 53 in (w.sport,w.dport):
            for msg in dns_messages(frame,w):self.dns(w,up,msg,t,'Gateway DNS')
        elif up:
            flow=(p.protocol,p.flow)
            last=self.flows.get(flow,-float('inf'))
            new=(w.proto==17 and t-last>30000) or (w.proto==6 and w.flags&0x12==0x02 and t-last>1500)
            remember(self.flows,flow,t,1024)
            if new:
                domains=sorted(k for k,expiry in self.answers.get(addr,{}).items() if t<expiry)
                if domains:self.event(t,'Traffic to DNS answer',', '.join(domains),detail='Several possible names' if len(domains)>1 else 'Address matched within its lifetime')
        if up:
            hs={hostname(n) for n,outer in p.names if not outer}
            if len(hs)==1 and all(not outer for _,outer in p.names):
                h=hs.pop()
                system=system_service(h);tracker=self.directory.tracker(h)
                if system:
                    b['services'][system]+=1;self.event(t,'System contact',system)
                if tracker:
                    name,role=tracker
                    if name in b['trackers'] or len(b['trackers'])<32:b['trackers'][name]+=1
                    self.event(t,'Listed domain contacted',h,host=h,domain=self.directory.public_domain(h),detail=name+' · '+role,company=name,role=role)
        extra=getattr(p,'display_fields',())
        if len(extra) in (6,11,len(DISPLAY_FIELDS)):
            rtt,retr,fast,spur,ja4,alpn=extra[:6]
            if retr or fast or spur:b['repeated']+=1
            if rtt:
                try:value=float(rtt.split('|')[0])*1000
                except ValueError:value=-1
                if math.isfinite(value) and 0<=value<=120000:b['rtt_sum']+=value;b['rtt_n']+=1
            if up and ja4:
                for v in ja4.split('|')[:4]:
                    if len(b['profiles'])<32 and re.fullmatch('[a-z0-9_]{10,60}',v):
                        b['profiles'].add(v)
                        self.event(t,'Connection detail',v,'Client handshake',field='JA4',direction='up',flow=str(p.flow)[:160])
                b['protocols'].update(v for v in alpn.split('|') if v in ('h2','h3','http/1.1'))
            if len(extra)>=11:self.handshake(t,up,extra[5:11],b,str(p.flow)[:160])
            if up and len(extra)==len(DISPLAY_FIELDS):
                self.http_diagnostic['field_rows']+=1
                if extra[12]:self.http_diagnostic['decoded_requests']+=1
                http=disclosure(extra[11:])
                if http:
                    self.http_diagnostic['disclosures']+=1
                    self.http_diagnostic['last_disclosure']=dict(t=round(t),**http)
                    self.event(t,'HTTP disclosure',http['host'],**http)

    def handshake(self,t,up,fields,b,flow):
        alpn,types,legacy,supported,ciphers,extensions=fields
        # Mixed/reassembled messages cannot reliably attribute offers vs selection.
        if set(types.split('|'))!=({'1'} if up else {'2'}):return
        source='Client handshake' if up else 'Server handshake'
        def emit(label,field,**extra):
            self.event(t,'Connection detail',label,source,field=field,direction='up' if up else 'down',flow=flow,**extra)
        versions={'0x0301':'TLS 1.0','0x0302':'TLS 1.1','0x0303':'TLS 1.2','0x0304':'TLS 1.3'}
        for value in dict.fromkeys((supported or legacy).split('|')):
            if value in versions:emit(versions[value],'TLS offered' if up else 'TLS selected',raw=value)
        for value in dict.fromkeys(alpn.split('|')):
            if value in ('h2','h3','http/1.1'):
                emit(value,'ALPN offered' if up else 'ALPN selected')
                if up:b['protocols'].add(value)
        for field,raw in [('Cipher offers' if up else 'Cipher selected',ciphers),('Extension types',extensions)]:
            values=list(dict.fromkeys(v for v in raw.split('|')[:64] if re.fullmatch(r'(?:0x[0-9a-fA-F]{4}|[0-9]{1,5})',v)))
            if values:emit(', '.join(values),field)

    def update(self,packets,end,available):
        if not available:
            if self.end is not None or self.events:self.reset()
            return
        for p in packets:
            if p.valid and 0<=p.time_ms-p.received_ms<=1000:self.packet(p)
        self.end=end;self.cached=None
        while self.slots and self.slots[0]['s']<=int(end//1000)-30:self.slots.popleft()
        while self.events and self.events[0]['t']<=end-WINDOW:self.events.popleft()

    def local(self,frame,t):
        # The router applies a station filter; independently require this phone here.
        if self.mac not in (frame[:6],frame[6:12]):return
        up=frame[6:12]==self.mac; w=transport(frame)
        if not w:return
        ports={w.sport,w.dport}
        if 5353 in ports and w.proto==17:
            for _,reply,rcode,truncated,questions,answers in dns_messages(frame,w,preserve_case=True,include_additional=True):
                names={discovery_type(n) for n,_ in questions} if not reply else {discovery_type(n) for n,*_ in answers}
                for label in sorted(names-{None})[:8]:
                    kind=('Phone offered' if up else 'Reply to phone') if reply else ('Phone sought' if up else 'Question to phone')
                    self.event(t,kind,label,'Local discovery')
                if not rcode and not truncated:
                    if up and not reply:
                        candidates = (n for n,qt in questions if qt in (16,33,255))
                        event_kind = 'Spotify device lookup'
                    elif reply and not up:
                        candidates = []
                        for owner, kind, ttl, target in answers:
                            if ttl <= 0:
                                continue
                            if kind == 12 and owner.lower() == SPOTIFY_SERVICE:
                                candidates.append(target)
                            elif kind in (16, 33):
                                candidates.append(owner)
                        event_kind = 'Spotify device advertised to phone'
                    else:
                        candidates = ()
                    for instance in dict.fromkeys(spotify_instance(n) for n in candidates):
                        if instance:
                            self.event(t,event_kind,instance,'Local discovery')
            if up:
                details, own_name = mdns_announcement(frame[w.body:w.end], w.src)
                for label,value in details:
                    self.event(t,'Device detail',value,'Phone mDNS announcement',field=label,detail=label+' · volunteered, unverified')
                return own_name
        elif 53 in ports:
            for msg in dns_messages(frame,w):self.dns(w,up,msg,t,'Flint resolver')
        elif ports=={67,68} and w.proto==17:
            info=lease_facts(frame[w.body:w.end],self.mac)
            if info:self.event(t,'Network join', 'DHCP request' if up else 'DHCP reply','Local DHCP',**info)
            if up and w.sport == 68 and w.dport == 67:
                details, own_name = dhcp_announcement(frame[w.body:w.end],self.mac)
                for label,value in details:
                    self.event(t,'Device detail',value,'Phone DHCP request',field=label,detail=label+' · volunteered, unverified')
                return own_name
        elif ports=={546,547} and w.proto==17 and w.end-w.body>=4:
            self.event(t,'Network join','DHCPv6 request' if up else 'DHCPv6 reply','Local DHCP')
        elif 1900 in ports and w.proto==17:
            head=frame[w.body:min(w.end,w.body+1024)].lower()
            if up and head.startswith(b'm-search * http/1.1\r\n'):
                label='Media renderer' if b'mediarenderer' in head else 'Local media service'
                self.event(t,'Phone sought',label,'Local discovery')
            elif not up and head.startswith(b'http/1.1 200 '):self.event(t,'Reply to phone','Local media service','Local discovery')

    def snapshot(self,now):
        if self.end is None or not 0<=now-self.end<=1500:
            return {'schema':'router-evidence-v1','state':'unavailable'}
        if self.cached is not None:return self.cached
        nets=Counter();services=Counter();trackers=Counter();peers=set();profiles=set();protocols=set()
        packets=rtt_n=repeated=0;rtt_sum=0.
        for b in self.slots:
            nets.update(b['nets']);services.update(b['services']);trackers.update(b['trackers'])
            peers.update(b['peers']);profiles.update(b['profiles']);protocols.update(b['protocols'])
            packets+=b['packets'];rtt_n+=b['rtt_n'];rtt_sum+=b['rtt_sum'];repeated+=b['repeated']
        self.cached=dict(schema='router-evidence-v1',state='available',window_s=30,
            vpn=self.vpn.snapshot(now),
            networks=[dict(asn=a,name=n,packets=count) for (a,n),count in nets.most_common(12)],
            network_count=len({a for a,_ in nets if a}),endpoints=len(peers),packets=packets,
            systems=[k for k,_ in services.most_common(6)],listed=[k for k,_ in trackers.most_common(6)],
            ack_ms=round(rtt_sum/rtt_n,1) if rtt_n else None,ack_samples=rtt_n,retransmissions=repeated,
            transport_details=self.transport_details,local_disclosures_supported=True,
            http_disclosures=dict(self.http_diagnostic),
            profiles=len(profiles),fingerprints=sorted(profiles)[:64],offers=sorted(protocols),limited=any(b['limited'] for b in self.slots),
            events=list(self.events)[-128:])
        return self.cached
