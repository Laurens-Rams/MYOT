"""Versioned musical selection policy, independent of the pinned v1 replay.

Fresh named connections or renewed activity after quiet can nominate a service.
Continuing traffic alone does not keep nominating it. All decisions are causal;
manual reports and packet volume rankings never enter this policy.

Reuse v1's event envelope and transport deduplication without changing its file
or the existing research exports. A musical selection is not foreground truth.
"""
from dataclasses import dataclass, field
import ipaddress

from ..app_evidence import service_group
from .engine import (BIN_MS, CONFIRM_MS, WINDOW_MS, MAX_DELAY_MS, TARGETS,
                     GROUP_SERVICE, Connection, Engine as OriginalEngine, Packet)

SERVICES = (*TARGETS, 'youtube', 'other_service')
QUIET_MS = 2000
CANDIDATE_MS = 10000
# These names describe shared delivery, telemetry or system infrastructure.
# The list is deliberately an exclusion, not a claim to identify every app.
INFRASTRUCTURE = (
    'app-measurement.com', 'google-analytics.com', 'googleadservices.com',
    'googlesyndication.com', 'googletagmanager.com', 'doubleclick.net',
    'aaplimg.com', 'apple-cloudkit.com', 'cloudfront.net', 'cloudflare.com',
    'akamai.net', 'akamaihd.net', 'akamaized.net', 'edgesuite.net', 'edgekey.net',
    'fastly.net', 'pki.goog', 'digicert.com', 'letsencrypt.org',
)
POLICY = dict(version='app-bursts-v2', bin_ms=BIN_MS, confirm_ms=CONFIRM_MS,
              candidate_window_ms=WINDOW_MS, candidate_expiry_ms=CANDIDATE_MS,
              quiet_reactivation_ms=QUIET_MS, max_delay_ms=MAX_DELAY_MS,
              overlapping_candidate_grace_ms=WINDOW_MS,
              tcp_idle_ms=120000, udp_idle_ms=15000,
              known_unmapped=['youtube'], other_named_services='neutral',
              shared_infrastructure='unclassified', infrastructure_exclusions=list(INFRASTRUCTURE),
              quiet_clears_selection=False, unclassified_clears_selection=False,
              continuing_traffic_veto=False, largest_service_wins=False,
              foreground_truth=False)


def classify(name, outer=False):
    """Only packet-local connection names; DNS alone is not a flow label."""
    try:
        group = service_group(name, possible_outer_name=outer)
    except ValueError:
        return 'invalid_name', None
    if group in GROUP_SERVICE:
        return group, GROUP_SERVICE[group]
    if group != 'other_service':
        return group, None
    host = name.lower().rstrip('.')
    if '.' not in host or host.endswith(('.local', '.arpa', '.localhost')):
        return 'local_or_address', None
    try:
        ipaddress.ip_address(host)
        return 'local_or_address', None
    except ValueError:
        pass
    if any(host == d or host.endswith('.'+d) for d in INFRASTRUCTURE):
        return 'shared_infrastructure', None
    return group, 'other_service'


@dataclass
class Candidate:
    start: float
    basis: str
    bins: dict = field(default_factory=dict)

    def add(self, end, direction, size):
        self.bins.setdefault(end, [0, 0])[0 if direction == 'up' else 1] += size

    def prune(self, end):
        self.bins = {t: v for t, v in self.bins.items() if t > end-WINDOW_MS}

    def ready(self):
        times = list(self.bins)
        return bool(times and times[-1]-times[0] >= CONFIRM_MS and
                    sum(v[0] for v in self.bins.values()) and
                    sum(v[1] for v in self.bins.values()))


class Engine(OriginalEngine):
    def __init__(self, session, phone, *, mode='saved_replay'):
        super().__init__(session, phone, mode=mode)
        self.pending = {}
        self.last_activity = {}

    def _clear_evidence(self):
        self.connections.clear()
        self.pending.clear()
        self.last_activity.clear()
        self.history.clear()
        self.last_conflict = ()

    def tick(self, end_ms, packets=(), *, available=True):
        if end_ms <= self.last_tick:
            raise ValueError('Ticks must advance; seeking starts a new replay')
        counts = {s: [0, 0] for s in (*SERVICES, 'unclassified')}
        eligible = []
        for p in packets:
            if p.seq <= self.last_packet or not self.last_tick <= p.time_ms < end_ms:
                raise ValueError('Packet duplicated, out of order or outside this availability bin')
            self.last_packet = p.seq
            if not p.valid or not 0 <= p.time_ms-p.received_ms <= MAX_DELAY_MS:
                available = False
            eligible.append(p)
        if not available:
            self._clear_evidence()
            self.last_tick = end_ms
            return dict(t=end_ms, bytes=counts, selected=self.selected, state='unavailable',
                        reason='Input gap or late decoding; selection held, no delayed triggers.',
                        raw_payload=0, retransmitted=0, rejected=len(eligible), trigger=False)

        for key, conn in list(self.connections.items()):
            ttl = POLICY['udp_idle_ms'] if key[0] == 'udp' else POLICY['tcp_idle_ms']
            if end_ms-conn.last_ms > ttl:
                del self.connections[key]
        self.pending = {s: c for s, c in self.pending.items() if end_ms-c.start <= CANDIDATE_MS}
        raw_payload = retransmitted = 0
        source_times, arrival_times = {}, {}
        for p in eligible:
            key = (p.protocol, p.flow)
            conn = self.connections.get(key)
            opening = (p.direction, p.tcp_seq) if p.syn and not p.ack else None
            if conn is None or opening is not None and opening != conn.syn:
                conn = self.connections[key] = Connection(p.time_ms, syn=opening)
            conn.last_ms = p.time_ms
            fresh_name = False
            for name, outer in p.names:
                group, service = classify(name, outer)
                if outer or service and conn.service and conn.service != service:
                    conn.ambiguous, conn.service = True, None
                elif service and not conn.ambiguous:
                    fresh_name |= conn.service is None
                    conn.service = service
                self.names.append(dict(t=p.time_ms, packet=p.seq, group=group, service=service,
                                       associated=service is not None and conn.service == service))
            raw_payload += p.payload
            n = conn.new_bytes(p) if p.payload and not p.rst else 0
            retransmitted += p.payload-n
            service = conn.service if not conn.ambiguous else None
            counts[service or 'unclassified'][0 if p.direction == 'up' else 1] += n
            if service and fresh_name and service not in self.pending:
                self.pending[service] = Candidate(p.time_ms, 'fresh connection name')
            if n:
                if p.captured_ms is not None:
                    source_times[service] = min(source_times.get(service, p.captured_ms), p.captured_ms)
                arrival_times[service] = max(arrival_times.get(service, p.received_ms), p.received_ms)
                if service:
                    previous = self.last_activity.get(service)
                    if service not in self.pending and previous is not None and p.time_ms-previous >= QUIET_MS:
                        self.pending[service] = Candidate(p.time_ms, 'known connection active after quiet')
                    if service in self.pending:
                        self.pending[service].add(end_ms, p.direction, n)
                    self.last_activity[service] = p.time_ms
            if p.fin or p.rst:
                self.connections.pop(key, None)
        if len(self.connections) > 4096:
            self._clear_evidence()
            self.last_tick = end_ms
            return dict(t=end_ms, bytes={s: [0, 0] for s in counts}, selected=self.selected, state='unavailable',
                        reason='Connection limit; selection held.', raw_payload=0,
                        retransmitted=0, rejected=len(eligible), trigger=False)

        for c in self.pending.values():
            c.prune(end_ms)
        ready = [s for s, c in self.pending.items() if c.ready()]
        mapped = [s for s in ready if s in TARGETS]
        fresh_mapped = [s for s, c in self.pending.items() if s in TARGETS and c.bins and
                        (c.ready() or end_ms-c.start < WINDOW_MS)]
        # Specific app-service evidence takes precedence over generic named
        # destinations (which can be embedded resources of that same app).
        choices = mapped or [s for s in ready if s not in TARGETS]
        reason = 'Quiet or unassigned traffic; keeping the previous selection.'
        changed = False
        if mapped and len(fresh_mapped) > 1:
            reason = 'Several services have fresh activity; keeping the previous selection.'
            conflict = tuple(sorted(fresh_mapped))
            if conflict != self.last_conflict:
                self.emit('hold', end_ms, services=fresh_mapped, reason=reason)
            self.last_conflict = conflict
        elif choices and not mapped and fresh_mapped:
            # Do not erase a slightly later target nomination just because an
            # embedded/other destination happened to qualify one bin earlier.
            self.last_conflict = ()
            reason = 'Fresh specific service activity is still being checked before selecting Neutral.'
        elif choices:
            self.last_conflict = ()
            # Multiple unmapped candidates all have the same musical outcome.
            s = choices[0]
            candidate = self.pending[s]
            selected = s if s in TARGETS else 'neutral'
            reason = ('Fresh activity on a specific service; continuing background traffic does not veto it.'
                      if s in TARGETS else 'Renewed traffic on another named service; selecting Neutral.')
            previous = self.selected
            self.selected, self.selected_service = selected, s
            changed = previous != selected
            if changed:
                self.emit('switch', end_ms, previous=previous, service=s,
                          basis=candidate.basis, candidate_started_ms=candidate.start, reason=reason)
            # Old nominations cannot bounce the selection back on the next bin.
            self.pending.clear()
        else:
            self.last_conflict = ()
            if any(c.bins for c in self.pending.values()):
                reason = 'New service activity seen; waiting for renewed traffic in both directions.'

        trigger = False
        for s in SERVICES:
            up, down = counts[s]
            if not up+down:
                continue
            selected = s in TARGETS and s == self.selected_service
            trigger |= selected
            self.emit('burst', end_ms, service=s, up=up, down=down, trigger=selected,
                      source_ms=source_times.get(s), arrival_ms=arrival_times[s], emission_ms=end_ms,
                      reason='New transport payload on an associated connection.')
        state = 'active' if trigger else ('held' if self.selected is not None else 'waiting')
        if trigger and not changed and not self.last_conflict:
            reason = 'Traffic on the selected service; keeping its instrument.'
        self.last_tick = end_ms
        return dict(t=end_ms, bytes=counts, selected=self.selected, state=state, reason=reason,
                    raw_payload=raw_payload, retransmitted=retransmitted, rejected=0, trigger=trigger)
