"""Fine display bins from actual decoder-availability payload events.

No resampling of the selector's 250 ms sums; no effect on selection or sound.
"""
from collections import defaultdict, deque
import math
from .engine import Connection, POLICY


class TrafficDetail:
    resolution_ms = 1

    def __init__(self):
        self.rows = deque(maxlen=10000)
        self.preview_base = None
        self.preview_through = None
        self.preview_count = 0
        self.preview_rows = {}
        self.preview_tcp = {}

    def update(self, row):
        end = row['t']
        bins = {}
        if row['state'] != 'unavailable':
            for stamp,direction,size in row.get('payload_events',[]):
                t = (math.floor(stamp/self.resolution_ms)+1)*self.resolution_ms
                if not end-250 < t <= end: continue
                pair = bins.setdefault(t,[0,0]); pair[0 if direction=='up' else 1] += size
        self.rows.extend([t,*pair] for t,pair in sorted(bins.items()))
        while self.rows and self.rows[0][0] <= end-10000: self.rows.popleft()

    def preview(self, pending, end, now, connections, *, available):
        """Draw already decoded payload after the last committed bin. Never update the engine."""
        if not available or not 0 <= now-end <= 750:
            self.preview_base = self.preview_through = None
            self.preview_rows.clear();self.preview_tcp.clear()
            return
        if self.preview_base != end or self.preview_count > len(pending):
            self.preview_rows.clear();self.preview_tcp.clear()
            self.preview_base=end;self.preview_count=0
        while self.preview_count < len(pending):
            packet=pending[self.preview_count]
            if packet.time_ms>now:break
            if (not packet.valid or not end <= packet.time_ms <= now
                    or not 0 <= packet.time_ms-packet.received_ms <= 1000):
                self.preview_through=None
                return
            self.preview_count+=1
            size=packet.payload if not packet.rst else 0
            if packet.protocol=='tcp':
                key=('tcp',packet.flow)
                if key not in self.preview_tcp:
                    committed=connections.get(key)
                    # new_bytes replaces sequence ranges, so the lists themselves
                    # are safe to share; both mutable dictionaries are detached.
                    self.preview_tcp[key]=(Connection(committed.last_ms,syn=committed.syn,
                        ranges=defaultdict(list,committed.ranges),high_seq=dict(committed.high_seq)) if committed else None)
                conn=self.preview_tcp[key]
                opening=(packet.direction,packet.tcp_seq) if packet.syn and not packet.ack else None
                if conn is None or packet.time_ms-conn.last_ms>POLICY['tcp_idle_ms'] or opening and opening!=conn.syn:
                    conn=self.preview_tcp[key]=Connection(packet.time_ms,syn=opening)
                conn.last_ms=packet.time_ms
                if size:size=conn.new_bytes(packet)
                if packet.fin or packet.rst:self.preview_tcp[key]=None
            if size:
                t=math.floor(packet.time_ms)+1
                pair=self.preview_rows.setdefault(t,[0,0]);pair[packet.direction=='down']+=size
        self.preview_through=math.floor(now)

    def snapshot(self, after_ms=None):
        return dict(resolution_ms=self.resolution_ms, clock='decoder_availability',
                    rows=[list(r) for r in self.rows if after_ms is None or r[0]>after_ms],
                    live_tail=(dict(start_ms=self.preview_base,through_ms=self.preview_through,
                                    rows=[[t,*v] for t,v in self.preview_rows.items() if t<=self.preview_through])
                               if self.preview_through is not None else None),
                    history_ms=10000, units='unique transport payload bytes',
                    note='1 ms display bins; decoder delivery may group packets. Not over-the-air timing.')
