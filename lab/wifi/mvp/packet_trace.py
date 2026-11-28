"""Passive bounded transport-packet display history, independent of recognition.

No raw frame retention, capture, file writes, deduplication or app inference.
The existing stream owner offers each decoded packet once under its own lock.
"""
from collections import deque
from itertools import islice


class PacketTrace:
    limit = 30000
    history_ms = 31000

    def __init__(self):
        self.rows = deque()
        self.cursor = 0
        self.dropped_through = 0
        self.segment = 0
        self.available = None

    def availability(self, available):
        if available != self.available:
            self.segment += 1
            self.available = available

    def observe(self, packet):
        if packet.protocol not in ('tcp', 'udp') or packet.direction not in ('up', 'down'):
            return
        names = [[kind, name, bool(outer)] for kind, name, outer in
                 getattr(packet, 'observed_names', ())
                 if kind in ('DNS', 'SNI') and isinstance(name, str) and 0 < len(name) <= 253][:4]
        flags = [key.upper() for key in ('syn', 'ack', 'fin', 'rst') if getattr(packet, key, False)]
        self.cursor += 1
        event = [round(packet.time_ms, 3), packet.seq, str(packet.flow)[:128],
                 packet.direction, packet.protocol, len(packet.evidence_frame),
                 packet.payload, None, flags, [], names, '',
                 round(packet.time_ms - packet.received_ms, 3),
                 str(packet.observed_router_ns), str(packet.decoder_available_ns), 'packet', self.segment]
        if len(self.rows) == self.limit:
            self.dropped_through = self.rows.popleft()[0]
        self.rows.append((self.cursor, event))

    def prune(self, now_ms):
        while self.rows and self.rows[0][1][0] < now_ms - self.history_ms:
            self.dropped_through = self.rows.popleft()[0]

    def read(self, after=0, limit=2000):
        after = max(0, int(after)); limit = min(2000, max(1, int(limit)))
        first = self.rows[0][0] if self.rows else self.cursor + 1
        start = max(0, after - first + 1)
        # The common live poll wants a handful of rows at the tail; skipping from
        # the head costs a full history walk even when the cursor is caught up.
        count = len(self.rows)
        if start >= count:
            page = ()
        elif start + limit >= count:
            page = reversed(list(islice(reversed(self.rows), count - start)))
        else:
            page = islice(self.rows, start, start + limit)
        rows = [[cursor, [*e[:8],list(e[8]),list(e[9]),[list(n) for n in e[10]],*e[11:]]]
                for cursor,e in page]
        return dict(schema='airfield-packet-trace-v1', updates=rows,
                    cursor=rows[-1][0] if rows else self.cursor,
                    latest_cursor=self.cursor, earliest_cursor=first,
                    dropped=max(0, first - after - 1), history_ms=self.history_ms,
                    clock='decoder_availability', new_payload_available=False)
