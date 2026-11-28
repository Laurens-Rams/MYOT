"""Bounded, memory-only name and TCP control observations for the display.

Consumes copies offered by the existing decoder owner. No capture, files,
network, classification, sound, flow deduplication or payload retention here.
"""
from collections import deque


class PacketAnnotations:
    limit = 512
    history_ms = 31000

    def __init__(self, origin_ns):
        self.origin_ns = origin_ns
        self.rows = deque()
        self.cursor = 0
        self.dropped_through = 0
        self.trimmed_names = 0

    def observe(self, packet):
        flags = [key.upper() for key in ('syn', 'fin', 'rst') if getattr(packet, key, False)]
        names = []
        for source, name, outer in getattr(packet, 'observed_names', ()):
            if source not in ('DNS', 'SNI') or not isinstance(name, str) or not name:
                continue
            if len(names) >= 4 or len(name) > 253:
                self.trimmed_names += 1
                continue
            names.append([source, name, bool(outer)])
        if not flags and not names:
            return
        self.cursor += 1
        if len(self.rows) == self.limit:
            self.dropped_through = self.rows.popleft()[0]
        self.rows.append([self.cursor, round(packet.time_ms, 3), packet.seq,
                          packet.direction, packet.protocol, flags, names,
                          str(packet.observed_router_ns),
                          str(packet.decoder_available_ns),
                          round(packet.time_ms - packet.received_ms, 3)])

    def prune(self, now_ms):
        while self.rows and self.rows[0][1] < now_ms - self.history_ms:
            self.rows.popleft()

    def snapshot(self):
        # Detached containers: a reader cannot mutate the producer's history.
        return dict(schema='airfield-network-events-v1', state='available',
                    clock='decoder_availability', history_ms=self.history_ms,
                    cursor=self.cursor, dropped_through=self.dropped_through,
                    trimmed_names=self.trimmed_names,
                    rows=[[r[0],r[1],r[2],r[3],r[4],list(r[5]),[list(n) for n in r[6]],*r[7:]]
                          for r in self.rows])
