"""Bounded, freshness-checked handoff into one phone's decoder pipe."""
from collections import deque
import threading
import time


class DecoderInput:
    def __init__(self, *, max_packets=16384, max_bytes=16*1024*1024,
                 max_age_ms=750, clock=time.monotonic_ns):
        self.max_packets=max_packets;self.max_bytes=max_bytes;self.max_age_ms=max_age_ms
        self.clock=clock;self.rows=deque();self.condition=threading.Condition()
        self.bytes=0;self.accepted=0;self.overflow=0;self.expired=0
        self.peak_packets=0;self.peak_bytes=0;self.max_wait_ms=0

    def offer(self, item):
        size=len(item[1])+16
        with self.condition:
            if len(self.rows)>=self.max_packets or self.bytes+size>self.max_bytes:
                self.overflow+=1
                raise ValueError('Phone decoder input exceeded its packet or byte bound')
            self.rows.append(item);self.bytes+=size;self.accepted+=1
            self.peak_packets=max(self.peak_packets,len(self.rows))
            self.peak_bytes=max(self.peak_bytes,self.bytes)
            self.condition.notify()

    def batch(self, stop, *, max_packets=128, max_bytes=65536):
        # Take only what is already available; batching adds no flush timer.
        with self.condition:
            self.condition.wait_for(lambda:self.rows or stop.is_set(),timeout=.1)
            if stop.is_set() or not self.rows:return []
            age=max(0,(self.clock()-self.rows[0][3])/1e6)
            self.max_wait_ms=max(self.max_wait_ms,age)
            if age>self.max_age_ms:
                self.expired+=sum((self.clock()-row[3])/1e6>self.max_age_ms for row in self.rows)
                raise ValueError('Phone decoder input exceeded its freshness limit')
            batch=[];size=0
            while self.rows and len(batch)<max_packets:
                next_size=len(self.rows[0][1])+16
                if batch and size+next_size>max_bytes:break
                batch.append(self.rows.popleft());size+=next_size
            self.bytes-=size
            return batch

    def qsize(self):
        with self.condition:return len(self.rows)

    def empty(self):return self.qsize()==0

    def snapshot(self):
        with self.condition:
            age=max(0,(self.clock()-self.rows[0][3])/1e6) if self.rows else 0
            return dict(queued_packets=len(self.rows),queued_bytes=self.bytes,
                oldest_age_ms=round(age,3),accepted_packets=self.accepted,
                overflow_packets=self.overflow,expired_packets=self.expired,
                peak_packets=self.peak_packets,peak_bytes=self.peak_bytes,
                max_wait_ms=round(self.max_wait_ms,3),max_packets=self.max_packets,
                max_bytes=self.max_bytes,max_age_ms=self.max_age_ms)
