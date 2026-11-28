"""A per-phone feed-activity control from two separately named Instagram connections."""
from collections import deque
from dataclasses import dataclass
from math import isfinite
import re
from .named_connections import NamedConnections
from .quic_identity import IdentityMemory
from .switching_v2 import classify


def instagram_media_name(name):
    name = name.lower().rstrip('.')
    return (name == 'cdninstagram.com' or name.endswith('.cdninstagram.com') or
            re.fullmatch(r'instagram\.[a-z0-9-]+\.fna\.fbcdn\.net', name) is not None)


def feed_identity(name, outer=False):
    # Scope the additional delivery name to this cue. Generic Facebook delivery,
    # DNS answers and IP addresses do not become Instagram app-selection proof.
    if not outer and instagram_media_name(name):
        return 'instagram_feed_media', 'instagram'
    return classify(name, outer)


@dataclass
class FeedExchange:
    role: str
    start: float = -float('inf')
    outgoing: int = 0
    incoming: int = 0
    last_download: float = -float('inf')
    large_times: deque | None = None
    burst_reported: bool = False

    @classmethod
    def for_name(cls, name):
        if name == 'graph.instagram.com':
            return cls('graph')
        if name == 'gateway.instagram.com':
            return cls('gateway',large_times=deque(maxlen=256))
        if instagram_media_name(name):
            return cls('media')
        return None


class InstagramFeed:
    # Compare the two exchanges in either order. A content request is counted once.
    pair_ms = 1000
    release_ms = 320
    cadence_ms = 850

    def __init__(self):
        self.connections = NamedConnections(self.payload, identity=IdentityMemory(classifier=feed_identity))
        self.flows = {}
        self.available = False
        self.checked_ms = None
        self.last_seq = -1
        self.reset()

    def reset(self):
        self.graph_at = self.media_at = self.gateway_at = self.last_busy = -float('inf')
        self.content_at = self.paired_gateway_at = -float('inf')
        self.downloads = deque(maxlen=256)
        self.download_bytes = 0
        self.content_evidence = []
        self.unpaired = deque(maxlen=32)
        self.matches = deque(maxlen=16)
        self.last_basis = None
        self.role_evidence = {}
        self.last_evidence = None
        self.seen = {}

    def match(self, now, basis='graph_content', media_evidence=None):
        # A parallel batch of thumbnails contributes one onset.
        if not self.matches or now-self.matches[-1] >= 125:
            self.matches.append(now)
            self.last_basis=basis
            role='gateway' if basis=='gateway_content' else 'graph'
            self.last_evidence=dict(rule='instagram-feed/'+basis,unit='exchange total',
                relationship='Content download + separate Instagram exchange',
                connections=[dict(e) for e in (media_evidence if media_evidence is not None else [self.role_evidence['media']] if 'media' in self.role_evidence else [])]
                    +[dict(self.role_evidence[role])] if role in self.role_evidence else [])

    def pair_gateway(self, now):
        if self.gateway_at > self.paired_gateway_at:
            media = self.content_evidence if 0 <= now-self.content_at <= 200 else None
            self.match(now,'gateway_content',media)
            self.paired_gateway_at = self.gateway_at
            self.unpaired.clear()

    def content(self, packet, size, domain=None):
        # A continuing media transfer can corroborate a NEW gateway request.
        # It never produces or sustains a pulse by itself. Bound both the bytes
        # window and the number of fragments; TCP bytes are already deduplicated.
        t = packet.received_ms
        while self.downloads and (t-self.downloads[0][0] > 200 or len(self.downloads)==256):
            self.download_bytes -= self.downloads.popleft()[1]
        self.downloads.append((t,size,domain))
        self.download_bytes += size
        if self.download_bytes >= 8192:
            self.content_at = packet.time_ms
            domains = dict.fromkeys(row[2] for row in self.downloads)
            self.content_evidence = [dict(domain=domain,incoming_bytes=sum(row[1] for row in self.downloads if row[2]==domain)) for domain in domains]
            if 0 <= packet.time_ms-self.gateway_at <= 200:
                self.pair_gateway(packet.time_ms)

    def payload(self, packet, contact, size):
        if contact.tcp and contact.tcp.ambiguous:
            return
        key = packet.protocol, packet.flow
        bound = self.flows.get(key)
        if not bound or bound[0] is not contact:
            role = FeedExchange.for_name(contact.name)
            if not role:
                return
            bound = self.flows[key] = (contact, role)
        if self.available:
            bound[1].domain=contact.name
            self.observe(bound[1], packet, size)

    def observe(self, flow, packet, size):
        t, now = packet.received_ms, packet.time_ms
        if not packet.valid or not 0 <= now-t <= 500:
            flow.start = -float('inf')
            return
        self.seen[flow.role] = now
        if flow.role == 'gateway':
            if packet.direction == 'up' and (packet.protocol == 'tcp' or size >= 384):
                times=flow.large_times
                if times and t-times[-1][0] > 150:
                    times.clear()
                    flow.burst_reported=False
                times.append((t,size))
                while times and t-times[0][0] > 60:
                    times.popleft()
                # Same bounded request burst, independent of TCP segmentation
                # or whether QUIC carries four 1 KB or three 1.4 KB datagrams.
                if not flow.burst_reported and sum(n for _,n in times)>=4096:
                    flow.burst_reported=True
                    self.gateway_at=now
                    self.role_evidence['gateway']=dict(domain=getattr(flow,'domain',None),outgoing_bytes=sum(n for _,n in times))
                    if 0 <= now-self.media_at <= 2000 or 0 <= now-self.content_at <= 200:
                        self.pair_gateway(now)
            return
        media = flow.role == 'media'
        if packet.direction == 'up':
            if packet.protocol == 'tcp':
                # NamedConnections has removed retransmitted byte ranges. Small
                # segments may form one request, but cannot accumulate forever.
                if not 0 <= t-flow.start <= 60:
                    flow.start, flow.outgoing, flow.incoming = t, 0, 0
                flow.outgoing += size
                if media and t-flow.last_download <= 150:
                    flow.start = -float('inf')
                return
            start = (size >= 384 and t-flow.last_download > 150) if media else (192 <= size <= 320)
            if start:
                flow.start, flow.outgoing, flow.incoming = t, size, 0
            elif 0 <= t-flow.start <= 60:
                flow.outgoing += size
            return
        if media and (size >= 512 or packet.protocol == 'tcp'):
            flow.last_download = t
            self.last_busy = now
            self.content(packet,size,getattr(flow,'domain',None))
        if not 0 <= t-flow.start <= 450:
            return
        flow.incoming += size
        if media:
            if flow.outgoing < 384 or flow.incoming < 8192:
                return
            self.media_at = now
            self.role_evidence['media']=dict(domain=getattr(flow,'domain',None),outgoing_bytes=flow.outgoing,incoming_bytes=flow.incoming)
            if 0 <= now-self.graph_at <= self.pair_ms:
                self.match(now)
            elif 0 <= now-self.gateway_at <= 200:
                self.pair_gateway(now)
            else:
                self.unpaired.append(now)
        else:
            reply_ok = flow.incoming >= 192 if packet.protocol == 'tcp' else 192 <= size <= 512
            if flow.outgoing < 1200 or not reply_ok:
                return
            self.graph_at = now
            self.role_evidence['graph']=dict(domain=getattr(flow,'domain',None),outgoing_bytes=flow.outgoing,incoming_bytes=flow.incoming)
            # One graph reply can corroborate an earlier batch. Never replay one
            # onset per historical file at the instant the second clue arrives.
            if any(0 <= now-at <= self.pair_ms for at in self.unpaired):
                self.match(now)
                self.unpaired.clear()
        flow.start = -float('inf')

    def update(self, packets, end, instagram_bytes, *, available, retain_identity=False):
        if not available:
            if self.available:
                self.reset()
                for _, exchange in self.flows.values():
                    exchange.start = exchange.last_download = -float('inf')
                    if exchange.large_times is not None:
                        exchange.large_times.clear()
                        exchange.burst_reported=False
            if not retain_identity:
                self.connections.update((), end, available=False)
                self.flows.clear()
        self.available = available
        if available or retain_identity:
            self.connections.update([p for p in packets if p.valid and
                0 <= p.time_ms-p.received_ms <= 500], end, available=True)
            self.flows = {key:entry for key,entry in self.flows.items()
                          if self.connections.flows.get(key) is entry[0] and not entry[0].closed}
        return self.reading(end, instagram_bytes, available)

    def advance_live(self, packets, now, floor, *, available, retain_identity=False):
        # Read the same decoded packets once, without waiting for the graph's next
        # closed 250 ms bin. A late batch or interrupted clock cannot make a pulse.
        timely = self.checked_ms is None or 0 <= now-self.checked_ms <= 750
        previous = self.last_seq
        for p in packets:
            if (not p.valid or p.seq <= previous or not isfinite(p.time_ms) or not isfinite(p.received_ms)
                    or p.time_ms < floor or not 0 <= now-p.time_ms <= 500 or not 0 <= p.time_ms-p.received_ms <= 1000):
                timely = False
            previous = max(previous,p.seq)
        self.last_seq = previous
        self.checked_ms = now
        if not packets and available and timely and self.available:
            return
        self.update(packets if timely else (),now,(0,0),available=available and timely,
                    retain_identity=retain_identity and timely)

    def reading(self, end, instagram_bytes, available, *, now=None):
        clock = end if now is None else now
        base = dict(schema='instagram-feed-v1', revision='decoded-packets', policy='named-transports-v2',
                    release_ms=self.release_ms, sample_ms=end, state='unavailable', strength=None,
                    matched_ms=None, screen_observed=False)
        if not available or not 0 <= clock-end <= 750:
            return base
        cutoff=end-120000
        if (self.seen.get('media',-float('inf')) < cutoff or
                max(self.seen.get('graph',-float('inf')),self.seen.get('gateway',-float('inf'))) < cutoff):
            if instagram_bytes[1] >= 8192 or end-self.last_busy < 750:
                base['state'] = 'loading'
            elif instagram_bytes[0] >= 1024:
                base['state'] = 'unclear'
            return base
        strength=0
        if self.matches and 0 <= clock-self.matches[-1] < self.release_ms:
            last=self.matches[-1]
            # Preserve the strength of a quick succession of swipes without
            # leaving the output high between isolated packet groups.
            density=sum(min(1,(self.cadence_ms-(last-t))/600) for t in self.matches if last-t<self.cadence_ms)
            envelope=min(1,(self.release_ms-(clock-last))/170)
            strength=round(min(100,55*density)*envelope)
        if strength:
            state = 'scroll_like'
        elif clock-max(self.last_busy,self.media_at) < 750 or instagram_bytes[1] >= 8192:
            state = 'loading'
        elif clock-self.graph_at < 750 or instagram_bytes[0] >= 1024:
            state = 'unclear'
        else:
            state = 'quiet'
        return {**base, 'state':state, 'strength':strength,
                'matched_ms':self.matches[-1] if strength else None, 'basis':self.last_basis if strength else None,
                'evidence':self.last_evidence if strength else None}
