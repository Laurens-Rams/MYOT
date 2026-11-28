"""Small causal service/traffic latch, shared by file replay and a future reader.

The selected context is a musical decision, never foreground-app truth. Inputs
must already be scoped to one consenting phone/session and checked for health.
No labels, fit, device access, network calls or settings writes live here.
"""
from collections import defaultdict, deque
from dataclasses import dataclass, field

from ..app_evidence import service_group

BIN_MS = 250
CONFIRM_MS = 500
WINDOW_MS = 1000
MAX_DELAY_MS = 1000
SERVICES = ('instagram', 'google_maps', 'whatsapp', 'youtube')
TARGETS = SERVICES[:3]
GROUP_SERVICE = dict(instagram_endpoints='instagram', maps_endpoints='google_maps',
                     whatsapp_endpoints='whatsapp', youtube_endpoints='youtube')
POLICY = dict(version='app-bursts-v1', bin_ms=BIN_MS, confirm_ms=CONFIRM_MS,
              candidate_window_ms=WINDOW_MS, max_delay_ms=MAX_DELAY_MS,
              tcp_idle_ms=120000, udp_idle_ms=15000,
              known_unmapped=['youtube'], quiet_clears_selection=False,
              unclassified_clears_selection=False, foreground_truth=False)


@dataclass
class Packet:
    seq: int
    time_ms: float                 # checked decoder availability, not capture time
    received_ms: float
    captured_ms: float | None
    flow: str
    protocol: str
    direction: str
    payload: int
    tcp_seq: int = 0
    syn: bool = False
    ack: bool = False
    fin: bool = False
    rst: bool = False
    names: tuple = ()              # (name, possible_outer_name), available now
    valid: bool = True


@dataclass
class Connection:
    last_ms: float
    service: str | None = None
    ambiguous: bool = False
    syn: tuple | None = None
    ranges: dict = field(default_factory=lambda: defaultdict(list))
    high_seq: dict = field(default_factory=dict)

    def new_bytes(self, packet):
        """Exclude duplicate TCP sequence ranges; UDP payload remains encrypted."""
        if packet.protocol != 'tcp':
            return packet.payload
        direction = packet.direction
        start = packet.tcp_seq + int(packet.syn)
        high = self.high_seq.get(direction, start)
        start += round((high - start) / 2**32) * 2**32
        end = start + packet.payload
        self.high_seq[direction] = max(high, end)
        old = self.ranges[direction]
        # The usual TCP download extends the last sorted, disjoint interval.
        # Avoid re-summing/sorting/copying the entire range list for every
        # packet in each independent evidence reader. Reordering still uses
        # the general merge below, with exactly the same uncertainty bound.
        if old and start >= old[-1][0] and packet.payload >= 0:
            a, b = old[-1]
            if end <= b:
                return 0
            if start <= b:
                # Keep copy-on-write: the display preview shares old lists.
                self.ranges[direction] = old[:-1] + [(a, end)]
                return end - b
            if len(old) >= 512:
                self.ambiguous = True
                self.service = None
                return 0
            self.ranges[direction] = old + [(start, end)]
            return packet.payload
        new = packet.payload - sum(max(0, min(end, b) - max(start, a)) for a, b in old)
        merged = []
        for a, b in sorted(old + [(start, end)]):
            if merged and a <= merged[-1][1]:
                merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
            else:
                merged.append((a, b))
        if len(merged) > 512:
            # Bounded memory: retain uncertainty instead of forgetting old
            # sequence ranges and calling retransmissions fresh traffic.
            self.ambiguous = True
            self.service = None
            return 0
        self.ranges[direction] = merged
        return max(0, new)


class Engine:
    def __init__(self, session, phone, *, mode='saved_replay'):
        if mode not in ('saved_replay', 'live'):
            raise ValueError('Unknown event source')
        self.mode = mode
        self.session, self.phone = session, phone
        self.connections = {}
        self.selected = None
        self.selected_service = None
        self.history = deque()
        self.last_tick = 0
        self.last_packet = -1
        self.event_sequence = 0
        self.events = []
        self.names = []
        self.last_conflict = ()

    def emit(self, kind, time_ms, **extra):
        self.event_sequence += 1
        event = dict(id=f'{self.session}:{self.event_sequence}', session=self.session,
                     phone=self.phone, mode=self.mode, sequence=self.event_sequence,
                     time_ms=time_ms, kind=kind, selected=self.selected, **extra)
        self.events.append(event)
        return event

    def tick(self, end_ms, packets=(), *, available=True):
        if end_ms <= self.last_tick:
            raise ValueError('Ticks must advance; seeking creates a new replay, not duplicate events')
        counts = {s: [0, 0] for s in (*SERVICES, 'unclassified')}
        raw_payload = retransmitted = rejected = 0
        eligible = []
        for packet in packets:
            if packet.seq <= self.last_packet or not self.last_tick <= packet.time_ms < end_ms:
                raise ValueError('Packet duplicated, out of order or outside this availability bin')
            self.last_packet = packet.seq
            if not packet.valid or packet.time_ms - packet.received_ms > MAX_DELAY_MS:
                available = False
                rejected += 1
            eligible.append(packet)
        if not available:
            self.connections.clear()
            self.history.clear()
            self.last_conflict = ()
            self.last_tick = end_ms
            return dict(t=end_ms, bytes=counts, selected=self.selected, state='unavailable',
                        reason='Input gap or late decoding; selection held, no delayed triggers.',
                        raw_payload=0, retransmitted=0, rejected=len(eligible), trigger=False)

        for key, conn in list(self.connections.items()):
            ttl = POLICY['udp_idle_ms'] if key[0] == 'udp' else POLICY['tcp_idle_ms']
            if end_ms - conn.last_ms > ttl:
                del self.connections[key]
        source_times = {}
        arrival_times = {}
        for p in eligible:
            key = (p.protocol, p.flow)
            conn = self.connections.get(key)
            opening = (p.direction, p.tcp_seq) if p.syn and not p.ack else None
            if conn is None or opening is not None and opening != conn.syn:
                conn = self.connections[key] = Connection(p.time_ms, syn=opening)
            conn.last_ms = p.time_ms
            for name, outer in p.names:
                group = service_group(name, possible_outer_name=outer)
                service = GROUP_SERVICE.get(group)
                # A positive conflicting name or ECH outer name invalidates
                # the association. A new TCP generation can establish it again.
                if outer or service and conn.service and conn.service != service:
                    conn.ambiguous, conn.service = True, None
                elif service and not conn.ambiguous:
                    conn.service = service
                self.names.append(dict(t=p.time_ms, packet=p.seq, group=group,
                                       service=service, associated=conn.service == service and service is not None))
            raw_payload += p.payload
            n = conn.new_bytes(p) if p.payload and not p.rst else 0
            retransmitted += p.payload - n
            service = conn.service if not conn.ambiguous else None
            counts[service or 'unclassified'][0 if p.direction == 'up' else 1] += n
            if n:
                if p.captured_ms is not None:
                    source_times[service] = min(source_times.get(service, p.captured_ms), p.captured_ms)
                arrival_times[service] = max(arrival_times.get(service, p.received_ms), p.received_ms)
            if p.fin or p.rst:
                self.connections.pop(key, None)
        # Prevent a malicious/unbounded connection source from accumulating RAM.
        if len(self.connections) > 4096:
            self.connections.clear()
            self.history.clear()
            self.last_tick = end_ms
            return dict(t=end_ms, bytes=counts, selected=self.selected, state='unavailable',
                        reason='Connection limit; selection held.', raw_payload=raw_payload,
                        retransmitted=retransmitted, rejected=rejected, trigger=False)
        self.history.append((end_ms, counts))
        while self.history and self.history[0][0] <= end_ms - WINDOW_MS:
            self.history.popleft()
        active = [s for s in SERVICES if any(sum(row[s]) for _, row in self.history)]
        reason = 'Quiet or unclassified traffic; keeping the previous selection.'
        changed = False
        candidates = []
        for s in active:
            times = [t for t, row in self.history if sum(row[s])]
            up = sum(row[s][0] for _, row in self.history)
            down = sum(row[s][1] for _, row in self.history)
            if times[-1] - times[0] >= CONFIRM_MS and up and down:
                candidates.append(s)
        if len(active) > 1:
            reason = 'Multiple recognised services are active; keeping the previous selection.'
            conflict = tuple(active)
            if conflict != self.last_conflict:
                self.emit('hold', end_ms, services=active, reason=reason)
            self.last_conflict = conflict
        else:
            self.last_conflict = ()
            if len(candidates) == 1:
                s = candidates[0]
                if s != self.selected_service:
                    previous = self.selected
                    self.selected_service = s
                    self.selected = s if s in TARGETS else 'neutral'
                    changed = True
                    reason = 'Specific connection traffic in both directions, renewed over at least 0.5 seconds.'
                    self.emit('switch', end_ms, previous=previous, service=s, reason=reason)
            elif active:
                reason = 'Specific service traffic seen; waiting for renewed traffic before switching.'
        trigger = False
        for s in SERVICES:
            up, down = counts[s]
            if not up + down:
                continue
            selected = s == self.selected_service
            trigger |= selected
            self.emit('burst', end_ms, service=s, up=up, down=down, trigger=selected,
                      source_ms=source_times.get(s), arrival_ms=arrival_times[s],
                      emission_ms=end_ms, reason='New transport payload on a recognised connection.')
        state = 'active' if trigger else ('held' if self.selected is not None else 'waiting')
        if trigger and not changed and len(active) <= 1:
            reason = 'Traffic on the selected service; keeping its instrument.'
        self.last_tick = end_ms
        return dict(t=end_ms, bytes=counts, selected=self.selected, state=state, reason=reason,
                    raw_payload=raw_payload, retransmitted=retransmitted, rejected=rejected, trigger=trigger)
