"""Unknown payload is visible evidence, never a veto on the musical timeout."""
from .switching_v9 import Engine as V9Engine, FiveSecondHomeCheck, POLICY as V9_POLICY

POLICY = dict(V9_POLICY, version='app-bursts-v10',
              inactivity=dict(V9_POLICY['inactivity'], unknown_hold_ms=0),
              unassigned_payload_blocks_timeout=False)


class NamedTrafficHomeCheck(FiveSecondHomeCheck):
    unassigned_holds_release = False

    def update(self, t, counts, selected, *, available=True):
        result = super().update(t, counts, selected, available=available)
        result['unassigned_payload_bytes'] = sum(counts.get('unclassified', (0, 0))) if available else None
        result['unassigned_blocks_timeout'] = False
        return result


class Engine(V9Engine):
    home_check_type = NamedTrafficHomeCheck
