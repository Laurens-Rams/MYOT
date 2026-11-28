"""V11: sustained Instagram replacement and bounded quiet-service grace.

Router evidence only. Selection is provisional, never foreground-screen truth.
The recorded development comparisons and limits live in the stability experiment.
"""
from collections import deque
from dataclasses import dataclass, field

from .switching_v10 import Engine as PreviousEngine, NamedTrafficHomeCheck, POLICY as PREVIOUS_POLICY
from .switching_v8 import Candidate as PreviousCandidate

STABILITY = dict(replace_span_ms=2000, replace_window_ms=4000,
                 replace_bin_bytes=512, latest_evidence_ms=500,
                 instagram_grace_ms=8000, rolling_ms=1000,
                 strong_total=4096, strong_up=512,
                 weak_total=512, weak_up=256, weak_down=64,
                 weak_span_ms=2000, weak_window_ms=6000)
POLICY = dict(PREVIOUS_POLICY, version='app-bursts-v11', stability=STABILITY,
              inactivity=dict(PREVIOUS_POLICY['inactivity'], instagram_delay_ms=8000))


@dataclass
class Candidate(PreviousCandidate):
    owner: object = None
    stable_bins: dict = field(default_factory=dict)

    def add(self, end, direction, size):
        super().add(end, direction, size)
        self.stable_bins.setdefault(end, [0, 0])[direction == 'down'] += size

    def prune(self, end):
        super().prune(end)
        self.stable_bins = {t:v for t,v in self.stable_bins.items()
                            if t > end-STABILITY['replace_window_ms']}

    def qualified(self, service, end):
        if not super().qualified(service, end):
            return False
        # Instagram's background exchanges are the reproduced takeover case.
        # Do not impose a media-like duration on short Maps/chat openings.
        if service != 'instagram' or self.owner.selected in (None, 'instagram'):
            return True
        rows = [(t, v) for t, v in self.stable_bins.items()
                if sum(v) >= STABILITY['replace_bin_bytes']]
        return bool(len(rows) >= 3 and rows[-1][0]-rows[0][0] >= STABILITY['replace_span_ms']
                    and end-rows[-1][0] <= STABILITY['latest_evidence_ms']
                    and sum(v[0] for _,v in rows) >= 512
                    and sum(v[1] for _,v in rows) >= 512)


class HomeCheck(NamedTrafficHomeCheck):
    @property
    def delay_ms(self):
        return STABILITY['instagram_grace_ms'] if self.service == 'instagram' else 5000

    release_reason = 'Service traffic has faded; selecting Neutral provisionally.'

    def update(self, t, counts, selected, *, available=True):
        starting = available and selected == 'instagram' and self.service != selected
        result = super().update(t, counts, selected, available=available)
        if starting and not self.armed:
            # An accepted service selection already had positive evidence.
            # Its final small bin must not leave inactivity in learning forever.
            self.armed, self.last_signal = True, t
            result.update(phase='active', reason='Instagram selected; waiting for further service evidence.')
        return result

    def clear_measurements(self):
        super().clear_measurements()
        self.rolling = deque()
        self.weak = deque()

    def threshold(self):
        if self.service == 'instagram' and not self.inactive:
            return STABILITY['strong_total']
        return super().threshold()

    def snapshot(self, *args, **kwargs):
        result = super().snapshot(*args, **kwargs)
        if self.service == 'instagram' and not self.inactive:
            result['renewal_rule'] = 'substantial_exchange_or_repeated_smaller_bidirectional_exchanges'
            result['rolling_window_ms'] = STABILITY['rolling_ms']
        return result

    def signal_window(self, t, up, down):
        if self.service != 'instagram' or self.inactive:
            return bool(up+down and sum(self.window[:2]) >= self.threshold())
        if up+down:
            self.rolling.append((t, up, down))
        while self.rolling and self.rolling[0][0] <= t-STABILITY['rolling_ms']:
            self.rolling.popleft()
        while self.weak and self.weak[0] <= t-STABILITY['weak_window_ms']:
            self.weak.popleft()
        u, d = (sum(x[k] for x in self.rolling) for k in (1, 2))
        if not up+down:
            return False
        if u+d >= STABILITY['strong_total'] and u >= STABILITY['strong_up']:
            self.weak.clear()
            return True
        if u+d >= STABILITY['weak_total'] and u >= STABILITY['weak_up'] and d >= STABILITY['weak_down']:
            if not self.weak or t-self.weak[-1] >= 1000:
                self.weak.append(t)
            return bool(self.weak and t-self.weak[0] >= STABILITY['weak_span_ms'])
        return False


class Engine(PreviousEngine):
    home_check_type = HomeCheck

    def candidate_type(self, *args):
        return Candidate(*args, owner=self)

    def tick(self, end_ms, packets=(), **kwargs):
        row = super().tick(end_ms, packets, **kwargs)
        candidate = self.pending.get('instagram')
        if (row['state'] != 'unavailable' and candidate is not None
                and self.selected not in (None, 'instagram')
                and PreviousCandidate.qualified(candidate, 'instagram', end_ms)
                and not candidate.qualified('instagram', end_ms)):
            row['selection_check'] = dict(service='instagram', experimental=True,
                reason='Brief Instagram traffic: waiting for sustained activity before switching.',
                minimum_span_ms=STABILITY['replace_span_ms'])
            if not self.last_conflict:
                row['reason'] = row['selection_check']['reason']
        return row
