"""Bounded PCAP handoff. Intake never acquires the analysis or UI lock.

Overflow and expiry are explicit discontinuities. Queue time uses monotonic
time, while the original router timestamp travels unchanged to the decoder.
This is memory-only and owns no router, capture process, or persistent archive.
"""
from collections import deque
import threading
import time


class CaptureIntake:
    def __init__(self, *, max_bytes=16*1024*1024, max_packets=16384,
                 max_age=.75, clock=time.monotonic):
        self.clock = clock
        self.max_bytes, self.max_packets, self.max_age = max_bytes, max_packets, max_age
        self.condition = threading.Condition()
        self.rows = deque()
        self.bytes = self.received = self.received_bytes = self.delivered = 0
        self.processed = 0
        self.overflow = self.expired = self.epoch = 0
        self.peak_bytes = self.peak_packets = 0
        self.max_wait = self.max_lock_wait = self.max_service = 0.
        self.closed = False
        self.error = None

    def offer(self, stamp, frame, length):
        now = self.clock()
        with self.condition:
            if self.closed:
                return
            self.received += 1
            self.received_bytes += len(frame)
            lost = 0
            while self.rows and (self.bytes + len(frame) > self.max_bytes or len(self.rows) >= self.max_packets):
                self.bytes -= len(self.rows.popleft()[1])
                lost += 1
            if len(frame) > self.max_bytes:
                lost += 1
            else:
                self.rows.append((stamp, frame, length, now))
                self.bytes += len(frame)
            if lost:
                self.overflow += lost
                self.epoch += 1
            self.peak_bytes = max(self.peak_bytes, self.bytes)
            self.peak_packets = max(self.peak_packets, len(self.rows))
            self.condition.notify()

    def take(self, count=64, timeout=.1):
        with self.condition:
            if not self.rows and not self.closed:
                self.condition.wait(timeout)
            now = self.clock()
            lost = 0
            while self.rows and now-self.rows[0][3] > self.max_age:
                self.bytes -= len(self.rows.popleft()[1])
                lost += 1
            if lost:
                self.expired += lost
                self.epoch += 1
            rows = [self.rows.popleft() for _ in range(min(count, len(self.rows)))]
            self.bytes -= sum(len(row[1]) for row in rows)
            self.delivered += len(rows)
            if rows:
                self.max_wait = max(self.max_wait, now-rows[0][3])
            return rows, self.epoch

    def serviced(self, lock_wait, duration, count=0):
        with self.condition:
            self.processed += count
            self.max_lock_wait = max(self.max_lock_wait, lock_wait)
            self.max_service = max(self.max_service, duration)

    def reject_expired(self):
        """A dequeued frame can also expire while analysis waits for its lock."""
        with self.condition:
            self.expired += 1
            self.epoch += 1

    def close(self, error=None):
        with self.condition:
            self.closed = True
            self.error = error
            self.condition.notify_all()

    def snapshot(self):
        with self.condition:
            return dict(received_packets=self.received, received_bytes=self.received_bytes,
                delivered_packets=self.delivered, queued_packets=len(self.rows), queued_bytes=self.bytes,
                processed_packets=self.processed, in_flight_packets=self.delivered-self.processed,
                peak_packets=self.peak_packets, peak_bytes=self.peak_bytes,
                overflow_packets=self.overflow, expired_packets=self.expired, discontinuities=self.epoch,
                oldest_age_ms=round(1000*(self.clock()-self.rows[0][3]),3) if self.rows else 0,
                max_queue_wait_ms=round(1000*self.max_wait,3),
                max_analysis_lock_wait_ms=round(1000*self.max_lock_wait,3),
                max_analysis_batch_ms=round(1000*self.max_service,3),
                byte_limit=self.max_bytes, packet_limit=self.max_packets,
                age_limit_ms=1000*self.max_age, closed=self.closed, error=self.error)
