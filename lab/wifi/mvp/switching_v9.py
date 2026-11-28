"""Five-second musical Neutral timeout; not a claim about the phone screen."""
from .switching_v8 import Engine as V8Engine, FastReturnHomeCheck, POLICY as V8_POLICY

POLICY = dict(V8_POLICY, version='app-bursts-v9',
              inactivity=dict(V8_POLICY['inactivity'], delay_ms=5000, unknown_hold_ms=8000))


class FiveSecondHomeCheck(FastReturnHomeCheck):
    delay_ms = 5000
    idle_reason = 'Neutral after service-traffic timeout; tiny background exchanges ignored.'
    release_reason = 'Neutral: five seconds without substantial service traffic.'
    checking_reason = 'Service traffic has dropped; checking for Neutral.'


class Engine(V8Engine):
    home_check_type = FiveSecondHomeCheck
