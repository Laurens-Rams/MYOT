"""Small, immutable summaries of completed observed Maps traffic bursts.

This is display evidence, independent of the activity classifier and strength.
Counts use checked packet payloads, not integrated rolling-rate snapshots.
"""
QUIET_MS = 750
MIN_DOWNLOAD = 65536


class MapsBursts:
    def __init__(self):
        self.pending = {}
        self.completed = {}
        self.serial = 0

    def finish(self, kind, now):
        group = self.pending.get(kind)
        if not group or now-group['end_ms'] < QUIET_MS:
            return
        self.pending.pop(kind)
        if kind == 'download' and group['amount'] < MIN_DOWNLOAD:
            return
        self.serial += 1
        self.completed[kind] = dict(id=self.serial, start_ms=group['start_ms'],
            end_ms=group['end_ms'], completed_ms=now,
            **{('bytes' if kind == 'download' else 'count'): group['amount']})

    def add(self, kind, now, amount):
        self.finish(kind, now)
        group = self.pending.setdefault(kind, dict(start_ms=now, end_ms=now, amount=0))
        group['start_ms'] = min(group['start_ms'], now)
        group['end_ms'] = max(group['end_ms'], now)
        group['amount'] += amount

    def advance(self, now):
        for kind in tuple(self.pending):
            self.finish(kind, now)

    def snapshot(self):
        return dict(summary_schema='maps-bursts-v1', summary_quiet_ms=QUIET_MS,
            last_download_burst=dict(self.completed['download']) if 'download' in self.completed else None,
            last_exchange_burst=dict(self.completed['exchanges']) if 'exchanges' in self.completed else None)
