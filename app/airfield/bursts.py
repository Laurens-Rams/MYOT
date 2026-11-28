"""Bounded sonification stream derived from the receiver's accepted packets.

Only timing, temporary phone identity, direction and new transport payload are exposed.
Inference, calibration and packet contents are not part of this stream.
"""
from collections import deque


class BurstBuffer:
    def __init__(self, epoch, limit=30000):
        self.epoch = epoch
        self.rows = deque(maxlen=limit)
        self.sequence = 0

    def add(self, row, received):
        self.sequence += 1
        self.rows.append([self.sequence, round((row['observed_at']-self.epoch)*1000, 3),
                          row['phone_id'], row['direction'], row['length'],
                          round((received-self.epoch)*1000, 3)])

    def read(self, after, limit=6000):
        rows = []
        for row in reversed(self.rows):
            if row[0] <= after:
                break
            rows.append(row)
            if len(rows) == limit:
                break
        rows.reverse()
        if limit < 0:
            rows = rows[-limit:]
        skipped = max(0, rows[0][0]-after-1) if rows else 0
        return rows, skipped
