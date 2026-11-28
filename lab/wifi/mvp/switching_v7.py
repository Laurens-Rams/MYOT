"""Keep v6 inactivity checks, without vetoing positive returns with unknown traffic."""
from .switching_v6 import Engine as V6Engine, POLICY as V6_POLICY
from .inactivity import PositiveReturnHomeCheck

POLICY = dict(V6_POLICY, version='app-bursts-v7', unassigned_payload_blocks_positive_return=False)


class Engine(V6Engine):
    home_check_type = PositiveReturnHomeCheck

    def tick(self, end_ms, packets=(), **kwargs):
        row = super().tick(end_ms, packets, **kwargs)
        # Explanatory state for the free-switching comparison, never label input.
        row['switch_diagnostics'] = dict(
            named_payload={s:sum(n) for s,n in row['bytes'].items() if s!='unclassified' and sum(n)},
            unassigned_payload=sum(row['bytes']['unclassified']),
            pending_services=list(self.pending),
            guarded_returns=[dict(service=s, nominated=s in self.return_nominations,
                qualifying_windows=len(c.pulses),
                span_ms=max((p[0] for p in c.pulses.values()),default=0)-min((p[0] for p in c.pulses.values()),default=0))
                for s,c in self.idle_guards.items()])
        return row
