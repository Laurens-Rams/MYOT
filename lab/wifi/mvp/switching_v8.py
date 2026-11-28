"""Faster positive evidence with unchanged Home/idle and background safeguards.

Short Maps TCP exchanges may finish within one bin. Follow the same named
connection through a reply, substantial outgoing follow-up and another reply.
After an idle release, strong repeated traffic can satisfy a shorter return
check, but only alongside a recently accepted independent nomination.
"""
from collections import deque
from dataclasses import dataclass, field

from .switching_v4 import Candidate as PreviousCandidate
from .switching_v7 import Engine as V7Engine, POLICY as V7_POLICY
from .inactivity import PositiveReturnHomeCheck

FAST_RETURN = dict(window_ms=1000, span_ms=500, minimum_up=1024, minimum_down=32768,
                   nomination_age_ms=1000, latest_bin_age_ms=250)
SHORT_MAPS = dict(window_ms=1000, settle_ms=500, minimum_up=1024, minimum_down=2048,
                  outgoing_followup=512, following_reply=256, maximum_flows=64)
POLICY = dict(V7_POLICY, version='app-bursts-v8',
              strong_service_return=FAST_RETURN, short_maps_exchange=SHORT_MAPS)


@dataclass
class Candidate(PreviousCandidate):
    tcp_exchanges: dict = field(default_factory=dict)

    def observe(self, packet, size, fresh_name):
        if self.basis != 'fresh connection name' or packet.protocol != 'tcp':
            return
        if packet.rst or packet.syn or not size:
            return
        state = self.tcp_exchanges.get(packet.flow)
        if fresh_name or state is None or packet.time_ms-state['start'] > SHORT_MAPS['window_ms']:
            if state is None and len(self.tcp_exchanges) >= SHORT_MAPS['maximum_flows']:
                return
            state = self.tcp_exchanges[packet.flow] = dict(start=packet.time_ms,
                up=0, down=0, followup=0, reply=0, last=packet.time_ms)
        state['last'] = packet.time_ms
        state[packet.direction] += size
        if packet.direction == 'up' and state['down']:
            state['followup'] += size
        elif packet.direction == 'down' and state['followup'] >= SHORT_MAPS['outgoing_followup']:
            state['reply'] += size

    def qualified(self, service, end):
        if super().qualified(service, end):
            return True
        if service != 'google_maps' or self.basis != 'fresh connection name':
            return False
        return (end-self.start >= SHORT_MAPS['settle_ms'] and any(
            end-x['last'] < SHORT_MAPS['window_ms'] and
            x['up'] >= SHORT_MAPS['minimum_up'] and x['down'] >= SHORT_MAPS['minimum_down'] and
            x['followup'] >= SHORT_MAPS['outgoing_followup'] and x['reply'] >= SHORT_MAPS['following_reply']
            for x in self.tcp_exchanges.values()))


class FastReturnHomeCheck(PositiveReturnHomeCheck):
    def __init__(self):
        super().__init__()
        self.strong_bins = deque()

    def update(self, t, counts, selected, *, available=True):
        previous_service = self.service
        result = super().update(t, counts, selected, available=available)
        if not available or not self.inactive or result['action'] == 'release' or previous_service != self.service:
            self.strong_bins.clear()
        else:
            up, down = counts.get(self.service, (0, 0))
            if up+down >= self.threshold():
                self.strong_bins.append((t, up, down))
            while self.strong_bins and self.strong_bins[0][0] <= t-FAST_RETURN['window_ms']:
                self.strong_bins.popleft()
        return result

    def strong_return(self, t):
        rows = self.strong_bins
        return bool(len(rows) >= 2 and rows[-1][0]-rows[0][0] >= FAST_RETURN['span_ms']
            and t-rows[-1][0] <= FAST_RETURN['latest_bin_age_ms']
            and sum(x[1] for x in rows) >= FAST_RETURN['minimum_up']
            and sum(x[2] for x in rows) >= FAST_RETURN['minimum_down'])


class Engine(V7Engine):
    candidate_type = Candidate
    home_check_type = FastReturnHomeCheck

    def observe_candidate(self, candidate, packet, new_bytes, fresh_name):
        candidate.observe(packet, new_bytes, fresh_name)

    def observe_connection(self, packet, connection):
        candidate = self.pending.get('google_maps')
        if candidate is not None and packet.protocol == 'tcp' and (
                packet.syn or packet.rst or connection.ambiguous or connection.service != 'google_maps'):
            candidate.tcp_exchanges.pop(packet.flow, None)

    def accelerated_return(self, service, check, end_ms):
        return (not self.last_conflict and
                end_ms-self.return_nominations[service] <= FAST_RETURN['nomination_age_ms'] and
                check.strong_return(end_ms))
