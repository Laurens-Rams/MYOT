"""Versioned v4: explicit other-service nominations; original v3 identity guards.

Fresh named connections or larger outgoing packets on known connections can
nominate a service. Silence alone is not evidence of a new app opening.
Continuing traffic alone does not keep nominating it. All decisions are causal;
manual reports and packet volume rankings never enter this policy.

Reuse v1's event envelope and transport deduplication without changing its file
or the existing research exports. A musical selection is not foreground truth.
"""
from collections import deque
from dataclasses import dataclass, field
from statistics import median

from .engine import (BIN_MS, CONFIRM_MS, WINDOW_MS, MAX_DELAY_MS, TARGETS,
                     Connection, Engine as OriginalEngine)
from .switching_v2 import SERVICES, CANDIDATE_MS, POLICY as V2_POLICY, classify as v3_classify, Candidate as V2Candidate
from .quic_identity import Packet, IdentityMemory as BaseIdentityMemory, IDLE_MS, REPLY_MS, HANDSHAKE_MS

POLICY = dict(V2_POLICY, version='app-bursts-v4',
              quic_identity_idle_ms=IDLE_MS, quic_zero_id_reply_ms=REPLY_MS,
              quic_handshake_link_ms=HANDSHAKE_MS, quic_address_only_labels=False,
              keep_verified_quic_identity_during_capture_loss=True,
              quiet_reactivation_ms=None, fresh_quic_exchange_settle_ms=500,
              activity_baseline_ms=30000, activity_baseline_min_bins=3,
              activity_baseline_min_packets=8, activity_rise_factor=4)


# This small explicit catalogue describes observed services, not applications
# guaranteed to be foreground. Shared login, ads, analytics and content/CDN
# hosts are deliberately absent. New services require a reviewed catalogue entry.
UNMAPPED_SERVICE_DOMAINS = {
    'slack': ('slack.com',),
    'spotify': ('spotify.com',),
    'chatgpt': ('chatgpt.com', 'chat.openai.com'),
    'mail': ('imap.gmail.com', 'app.smartmailcloud.com'),
    'browser_service': ('pornhub.com',),
}
POLICY.update(
    other_named_services='observed_only_unless_recognised_service',
    unmapped_service_domains={k:list(v) for k,v in UNMAPPED_SERVICE_DOMAINS.items()},
    generic_hostnames_clear_selection=False,
    recognised_unmapped_is_foreground_truth=False)


def unmapped_family(name):
    host = name.lower().rstrip('.')
    return next((family for family, domains in UNMAPPED_SERVICE_DOMAINS.items()
                 if any(host == d or host.endswith('.'+d) for d in domains)), None)


def classify(name, outer=False):
    group, service = v3_classify(name, outer)
    if service == 'other_service' and unmapped_family(name) is None:
        return group, None
    return group, service


class IdentityMemory(BaseIdentityMemory):
    """Keep all v3 names/conflicts, carrying only an extra nomination flag."""
    def observe(self, packet):
        supported, new = super().observe(packet)
        lease = self.leases.get(packet.flow)
        if lease is not None:
            for name, outer in packet.names:
                _, service = v3_classify(name, outer)
                if service == 'other_service':
                    allowed = unmapped_family(name) is not None
                    lease.neutral_eligible = getattr(lease, 'neutral_eligible', True) and allowed
        return supported, new


@dataclass
class Candidate(V2Candidate):
    short_payload: dict = field(default_factory=dict)

    def qualified(self, service, end):
        # A newly named QUIC service can complete its useful exchange quickly.
        # Require 1-RTT (short-header) payload in both directions, then settle;
        # Initial/Handshake traffic by itself is not this faster path.
        if self.ready():return True
        return (service in TARGETS and self.basis=='fresh connection name' and
                end-self.start>=POLICY['fresh_quic_exchange_settle_ms'] and
                all(d in self.short_payload and end-WINDOW_MS<self.short_payload[d] <= end
                    for d in ('up','down')))


class Engine(OriginalEngine):
    def __init__(self, session, phone, *, mode='saved_replay'):
        super().__init__(session, phone, mode=mode)
        self.pending = {}
        self.last_activity = {}
        self.identity = IdentityMemory()
        self.outgoing = {s:deque(maxlen=512) for s in TARGETS}

    def _clear_evidence(self):
        self.connections.clear()
        self.pending.clear()
        self.last_activity.clear()
        self.history.clear()
        self.last_conflict = ()
        for values in self.outgoing.values():values.clear()

    def tick(self, end_ms, packets=(), *, available=True, keep_quic_identity=False):
        if end_ms <= self.last_tick:
            raise ValueError('Ticks must advance; seeking starts a new replay')
        counts = {s: [0, 0] for s in (*SERVICES, 'unclassified')}
        eligible = []
        trustworthy = True
        for p in packets:
            if p.seq <= self.last_packet or not self.last_tick <= p.time_ms < end_ms:
                raise ValueError('Packet duplicated, out of order or outside this availability bin')
            self.last_packet = p.seq
            if not p.valid or not 0 <= p.time_ms-p.received_ms <= MAX_DELAY_MS:
                available = False
                trustworthy = False
            eligible.append(p)
        if not available:
            if keep_quic_identity and trustworthy:
                # A reported capture loss invalidates activity history, not the
                # positive identity bytes actually retained in intact packets.
                # There are still no counts, nominations or triggers in a gap.
                for p in eligible:self.identity.observe(p)
            else:
                self.identity.clear()
            self._clear_evidence()
            self.last_tick = end_ms
            return dict(t=end_ms, bytes=counts, selected=self.selected, state='unavailable',
                        reason='Input gap or late decoding; selection held, no delayed triggers.',
                        raw_payload=0, retransmitted=0, rejected=len(eligible), trigger=False,
                        quic_identity_retained=bool(keep_quic_identity and trustworthy),
                        observed_only_names=[], neutral_rule='recognised_service_only')

        self.identity.prune(end_ms)
        for key, conn in list(self.connections.items()):
            ttl = POLICY['udp_idle_ms'] if key[0] == 'udp' else POLICY['tcp_idle_ms']
            if end_ms-conn.last_ms > ttl:
                del self.connections[key]
        self.pending = {s: c for s, c in self.pending.items() if end_ms-c.start <= CANDIDATE_MS}
        raw_payload = retransmitted = 0
        observed_only = []
        source_times, arrival_times = {}, {}
        outgoing = {s:[] for s in TARGETS}
        for p in eligible:
            key = (p.protocol, p.flow)
            conn = self.connections.get(key)
            opening = (p.direction, p.tcp_seq) if p.syn and not p.ack else None
            quic = p.protocol == 'udp' and bool(getattr(p, 'quic_fields', ()) and p.quic_fields[0])
            identified, generation = self.identity.observe(p) if quic else (None, False)
            if conn is None or generation or opening is not None and opening != conn.syn:
                conn = self.connections[key] = Connection(p.time_ms, syn=opening)
            conn.last_ms = p.time_ms
            fresh_name = False
            for name, outer in p.names:
                group, service = v3_classify(name, outer)
                if service == 'other_service':
                    permitted = unmapped_family(name) is not None
                    conn.neutral_eligible = getattr(conn, 'neutral_eligible', True) and permitted
                    if not permitted:
                        observed_only.append(dict(t=p.time_ms, packet=p.seq, name=name,
                            group=group, service=None, associated=False, observed_only=True,
                            reason='Named destination alone does not identify another app.'))
                if outer or service and conn.service and conn.service != service:
                    conn.ambiguous, conn.service = True, None
                elif service and not conn.ambiguous:
                    fresh_name |= conn.service is None
                    conn.service = service
                self.names.append(dict(t=p.time_ms, packet=p.seq, group=group, service=service,
                                       associated=service is not None and conn.service == service,
                                       name=name, observed_only=bool(service=='other_service' and not permitted)))
            if quic and identified and not conn.ambiguous:
                # A matching connection ID restores its old association without
                # pretending that another hostname was exposed in this packet.
                # The original short-lived direct-flow association still works
                # when encrypted ID rotation cannot be followed. Stronger ID
                # proof is required to restore a forgotten/expired association.
                conn.service = identified
                if identified == 'other_service':
                    lease = self.identity.leases.get(p.flow)
                    conn.neutral_eligible = getattr(lease, 'neutral_eligible', False)
            raw_payload += p.payload
            n = conn.new_bytes(p) if p.payload and not p.rst else 0
            retransmitted += p.payload-n
            service = conn.service if not conn.ambiguous else None
            counts[service or 'unclassified'][0 if p.direction == 'up' else 1] += n
            nomination_allowed = service != 'other_service' or getattr(conn, 'neutral_eligible', False)
            if service and fresh_name and nomination_allowed and service not in self.pending:
                self.pending[service] = Candidate(p.time_ms, 'fresh connection name')
            if n:
                if p.captured_ms is not None:
                    source_times[service] = min(source_times.get(service, p.captured_ms), p.captured_ms)
                arrival_times[service] = max(arrival_times.get(service, p.received_ms), p.received_ms)
                if service:
                    if service in self.pending and nomination_allowed:
                        self.pending[service].add(end_ms, p.direction, n)
                        if quic and set(p.quic_fields[0].split('|'))=={'0'}:
                            self.pending[service].short_payload[p.direction] = end_ms
                    self.last_activity[service] = p.time_ms
                    if service in TARGETS and p.direction=='up':outgoing[service].append(n)
            if p.fin or p.rst:
                self.connections.pop(key, None)
        if len(self.connections) > 4096:
            self._clear_evidence()
            self.identity.clear()
            self.last_tick = end_ms
            return dict(t=end_ms, bytes={s: [0, 0] for s in counts}, selected=self.selected, state='unavailable',
                        reason='Connection limit; selection held.', raw_payload=0,
                        retransmitted=0, rejected=len(eligible), trigger=False)

        for service in TARGETS:
            # Existing foreground and background connections can stay open. A
            # substantial change from a steady recent outgoing pattern can
            # nominate the service even when there is no new handshake/quiet.
            previous = self.outgoing[service]
            while previous and previous[0][0] <= end_ms-POLICY['activity_baseline_ms']:previous.popleft()
            baseline = [size for _,size in previous]
            up, down = counts[service]
            enough = len(baseline)>=POLICY['activity_baseline_min_packets'] and len({t for t,_ in previous})>=POLICY['activity_baseline_min_bins']
            rise = enough and outgoing[service] and max(outgoing[service]) > POLICY['activity_rise_factor']*median(baseline)
            if service != self.selected_service and service not in self.pending and rise:
                c = self.pending[service] = Candidate(end_ms, 'a larger outgoing packet appeared on a previously named service')
                c.add(end_ms, 'up', up);c.add(end_ms, 'down', down)
            previous.extend((end_ms,n) for n in outgoing[service])
        for c in self.pending.values():
            c.prune(end_ms)
        ready = [s for s, c in self.pending.items() if c.qualified(s,end_ms)]
        mapped = [s for s in ready if s in TARGETS]
        fresh_mapped = [s for s, c in self.pending.items() if s in TARGETS and c.bins and
                        (c.qualified(s,end_ms) or end_ms-c.start < WINDOW_MS)]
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
                    raw_payload=raw_payload, retransmitted=retransmitted, rejected=0, trigger=trigger,
                    observed_only_names=observed_only, neutral_rule='recognised_service_only')
