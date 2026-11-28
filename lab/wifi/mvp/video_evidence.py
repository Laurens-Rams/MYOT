"""Bounded, header-only outgoing video traffic candidate; never selector input.

Promotes the consenting-phone video lab's rate measurement, not a motion model.
Requires fresh same-flow nDPI call evidence AND consistent RTP-like video timing.
No payload decoding, image recovery, capture ownership or sound mapping.
"""
from collections import deque
from itertools import islice
import struct
from .protocol_evidence import ip_bytes

SCHEMA = 'outgoing-video-traffic-v1'


def udp_datagram(frame):
    """Locate one complete UDP datagram. Reject fragments and short frames."""
    try:
        ip = ip_bytes(frame)
        if not ip:return None
        if ip[0] >> 4 == 4:
            if struct.unpack_from('!H', ip, 6)[0] & 0x3fff:return None
            proto, start = ip[9], (ip[0] & 15) * 4
            if start < 20:return None
        else:
            proto, start = ip[6], 40
            for _ in range(8):
                if proto == 44:return None
                if proto not in (0, 43, 51, 60):break
                following = ip[start]
                start += (ip[start+1] + (2 if proto == 51 else 1)) * (4 if proto == 51 else 8)
                proto = following
        if proto != 17 or start+8 > len(ip):return None
        length = struct.unpack_from('!H', ip, start+4)[0]
        if length < 8 or start+length > len(ip):return None
        return ip,start,length
    except (IndexError, struct.error):return None


def udp_payload(frame):
    datagram=udp_datagram(frame)
    if datagram is None:return None
    ip,start,length=datagram
    return ip[start+8:start+length]


def video_header(frame, payload_types=(97, 102)):
    """Return only transport size and exposed header fields."""
    return rtp_header(udp_payload(frame), payload_types)


def rtp_header(p, payload_types):
    try:
        if p is None or len(p)<12:return None
        if p[0] >> 6 != 2 or 192 <= p[1] <= 223 or p[1] & 127 not in payload_types:return None
        head = 12 + 4 * (p[0] & 15)
        if head > len(p):return None
        if p[0] & 16:
            if head+4 > len(p):return None
            head += 4 + 4 * struct.unpack_from('!H', p, head+2)[0]
            if head > len(p):return None
        return dict(pt=p[1] & 127, seq=struct.unpack_from('!H',p,2)[0],
                    stamp=struct.unpack_from('!I',p,4)[0], ssrc=struct.unpack_from('!I',p,8)[0], size=len(p))
    except (IndexError, struct.error):return None


class VideoTraffic:
    schema = SCHEMA
    source = 'outgoing_video_candidate'
    kind = 'video'
    calibration_field = 'movement_calibrated'
    header = staticmethod(video_header)
    def __init__(self, *, direction='up'):
        self.direction=direction
        self.reset()

    def packet_header(self,packet):
        return self.header(packet.evidence_frame)

    def reset(self):
        self.streams={};self.selected=None;self.last_end=None
        self.router_anchor=None;self.receipt_anchor=None;self.bad_until=0

    @classmethod
    def missing(cls, reason):
        return dict(schema=cls.schema,valid=False,mbps=None,reason=reason,source=cls.source)

    def qualifies(self, q):
        duration=(q[-1]['t']-q[0]['t'])/1e9
        if duration<1.5 or len(q)<60:return False
        fps=len({x['stamp'] for x in q})/duration
        ticks=((q[-1]['stamp']-q[0]['stamp'])&0xffffffff)/duration
        return 8<=fps<=65 and 80000<=ticks<=100000

    def update(self, packets, end_ms, call_flows, *, available=True):
        if not available:
            self.reset();return self.missing('Traffic input unavailable')
        if self.last_end is not None and not 0 < end_ms-self.last_end <= 500:
            self.reset()
        self.last_end=end_ms
        for p in packets:
            if not p.valid or not 0 <= end_ms-p.received_ms <= 1000:
                self.reset();return self.missing('Delayed or invalid packet input')
            observed=p.observed_router_ns
            if observed <= 0:continue
            # Receipt time anchors router time without needing synchronized clocks.
            if self.router_anchor is None or observed >= self.router_anchor:
                self.router_anchor=observed;self.receipt_anchor=p.received_ms
            if p.direction != self.direction or p.protocol != 'udp':continue
            h=self.packet_header(p)
            if h is None:continue
            key=(p.flow,h['ssrc'],h['pt'])
            if key not in self.streams:
                if len(self.streams)>=32:
                    self.reset();return self.missing('Too many candidate streams')
                self.streams[key]=deque()
            q=self.streams[key];ident=(h['seq'],h['stamp'])
            if any(x['ident']==ident for x in islice(reversed(q),20)):continue
            if q and (observed<q[-1]['t'] or ((h['seq']-q[-1]['seq'])&65535)!=1):
                q.clear()
                if key==self.selected:self.selected=None;self.bad_until=end_ms+1000
            if len(q)>=4096:
                self.reset();return self.missing(f'{self.kind.title()} candidate exceeded its input bound')
            q.append(dict(t=observed,receipt=p.received_ms,ident=ident,**h))
        if self.router_anchor is None:return self.missing('Waiting for packets')
        router_now=self.router_anchor+max(0,end_ms-self.receipt_anchor)*1e6
        for key in list(self.streams):
            q=self.streams[key]
            while q and q[0]['t'] < router_now-5e9:q.popleft()
            if not q:del self.streams[key]
        if end_ms < self.bad_until:return self.missing(f'{self.kind.title()} sequence gap; reacquiring')
        if not call_flows:
            self.selected=None;return self.missing('Waiting for fresh call evidence')
        candidates=[]
        for key,q in self.streams.items():
            if key[0] not in call_flows or end_ms-q[-1]['receipt']>1250:continue
            if self.qualifies(q):candidates.append(key)
        if self.selected not in candidates:
            self.selected=max(candidates,key=lambda k:sum(x['size'] for x in self.streams[k])) if candidates else None
        if self.selected is None:return self.missing(f'Waiting for consistent outgoing {self.kind} timing')
        q=self.streams[self.selected]
        value=sum(x['size'] for x in q if router_now-1e9<x['t']<=router_now)*8/1e6
        return dict(schema=self.schema,valid=True,mbps=value,reason=f'{self.kind.title()}-like call traffic',
                    source=self.source,window_ms=1000,
                    stream=f'{self.selected[0]}:{self.selected[1]}:{self.selected[2]}',
                    content_observed=False,**{self.calibration_field:False})
