"""Experimental service inactivity, not phone-screen detection. No I/O or labels."""
from collections import deque
from statistics import median

SETTINGS = dict(delay_ms=8000, return_window_ms=6000, return_span_ms=2000,
                unknown_payload_floor=8192,
                services={'instagram': dict(floor=1024, ceiling=2048),
                          'google_maps': dict(floor=512, ceiling=1536)})


class HomeCheck:
    unassigned_holds_return = True  # Preserve the recorded v6 rule for replays.
    unassigned_holds_release = True
    delay_ms = SETTINGS['delay_ms']
    idle_reason = 'Home / idle? Sustained loss of substantial service traffic; tiny background exchanges ignored.'
    release_reason = 'Home / idle? Eight seconds without substantial service traffic.'
    checking_reason = 'Service traffic has dropped; checking for Home or an idle screen.'
    def __init__(self):
        self.service = None
        self.inactive = False
        self.clear_measurements()

    def clear_measurements(self):
        self.window_id = None
        self.window = [0, 0, 0]
        self.baseline = deque(maxlen=12)
        self.pulses = {}
        self.last_signal = self.last_unknown = None
        self.armed = False
        self.recovery_pending = False

    def threshold(self):
        rule = SETTINGS['services'].get(self.service, dict(floor=1024, ceiling=2048))
        reference = median(self.baseline) if self.baseline else 0
        return round(max(rule['floor'], min(rule['ceiling'], reference * .03)))

    def signal_window(self, t, up, down):
        """Historical fixed-window rule; later policies may refine renewal."""
        return bool(up+down and sum(self.window[:2]) >= self.threshold())

    def snapshot(self, phase, reason, *, quiet=0, action=None):
        return dict(schema='service-inactivity-v1', experimental=True, home_observed=False,
                    service=self.service, phase=phase, reason=reason, action=action,
                    delay_ms=self.delay_ms, quiet_ms=quiet,
                    remaining_ms=max(0, self.delay_ms-quiet),
                    meaningful_bytes_per_second=self.threshold(),
                    recent_service_bytes=sum(self.window[:2]))

    def update(self, t, counts, selected, *, available=True):
        if not available:
            established = self.armed
            self.clear_measurements()
            # Keep the fact that this service had substantial traffic, but
            # throw away its timing. Only a new uninterrupted usable interval
            # may support inactivity after recovery; a gap contributes zero.
            self.armed = established
            self.recovery_pending = established
            return self.snapshot('unavailable', 'Input gap: inactivity timing reset; missing traffic is not quiet.')
        service = self.service if self.inactive and selected in ('neutral', self.service) else selected
        if service not in SETTINGS['services']:
            self.service = None
            self.inactive = False
            self.clear_measurements()
            return self.snapshot('off', 'Quiet return is enabled only for Instagram and Maps.')
        if self.service != service:
            self.service, self.inactive = service, False
            self.clear_measurements()
        if self.recovery_pending:
            self.last_signal = t
            self.recovery_pending = False
        key = int((t-1)//1000)
        if key != self.window_id:
            total = sum(self.window[:2])
            if total >= self.threshold():
                self.baseline.append(total)
            self.window_id, self.window = key, [0, 0, 0]
        up, down = counts.get(service, (0, 0))
        self.window[0] += up
        self.window[1] += down
        self.window[2] += sum(counts.get('unclassified', (0, 0)))
        self.pulses = {k: p for k, p in self.pulses.items() if t-p[0] <= SETTINGS['return_window_ms']}
        if self.window[2] >= SETTINGS['unknown_payload_floor'] and sum(counts.get('unclassified', (0, 0))):
            self.last_unknown = t
        if self.signal_window(t, up, down):
            self.armed, self.last_signal = True, t
            first = self.pulses.get(key, (t, 0, 0))[0]
            self.pulses[key] = (first, self.window[0], self.window[1])
        unknown_busy = self.last_unknown is not None and t-self.last_unknown < SETTINGS['delay_ms']
        if unknown_busy and ((not self.inactive and self.unassigned_holds_release) or (self.inactive and self.unassigned_holds_return)):
            return self.snapshot('uncertain', 'Substantial unassigned traffic: holding the selection because service identity is uncertain.')
        if self.inactive:
            pulses = list(self.pulses.values())
            sustained = (len(pulses) >= 2 and max(p[0] for p in pulses)-min(p[0] for p in pulses) >= SETTINGS['return_span_ms']
                         and sum(p[1] for p in pulses) >= 64 and sum(p[2] for p in pulses) >= 512)
            if sustained:
                self.inactive = False
                return self.snapshot('active', 'Repeated service traffic in both directions: app selection restored.', action='resume')
            if pulses:
                return self.snapshot('return_check', 'New service burst: waiting for repeated activity before restoring the app.')
            if unknown_busy and self.unassigned_holds_release:
                return self.snapshot('uncertain', 'Unassigned traffic is active; no positive service return yet.')
            return self.snapshot('inactive', self.idle_reason, quiet=self.delay_ms)
        if not self.armed:
            return self.snapshot('learning', 'Waiting for substantial named traffic before checking inactivity.')
        quiet = max(0, t-self.last_signal)
        if quiet >= self.delay_ms:
            self.inactive = True
            self.pulses.clear()
            return self.snapshot('inactive', self.release_reason, quiet=quiet, action='release')
        if quiet >= 2000:
            return self.snapshot('checking', self.checking_reason, quiet=quiet)
        return self.snapshot('active', 'Substantial service traffic; keeping the app selected.', quiet=quiet)


class PositiveReturnHomeCheck(HomeCheck):
    """Unassigned traffic blocks an absence claim, never positive return evidence."""
    unassigned_holds_return = False
