"""Short-lived effective tempo; stored defaults and receiver evidence stay intact."""
import json
import math
import time
from threading import RLock


class MusicClock:
    def __init__(self, path=None, clock=time.monotonic, wall=time.time):
        self.path, self.clock, self.wall = path, clock, wall
        self.owner, self.value, self.until = None, None, 0
        self.lock = RLock()

    def update(self, data):
        with self.lock:
            return self._update(data)

    def _update(self, data):
        if not isinstance(data, dict) or set(data) != {'owner', 'clock'}:
            raise ValueError('Invalid music clock.')
        owner, value = data['owner'], data['clock']
        if not isinstance(owner, str) or not 1 <= len(owner) <= 128:
            raise ValueError('A music owner is required.')
        if value is None:
            if owner == self.owner:
                self.value, self.until = None, 0
            return {'active': self.read() is not None}
        if (not isinstance(value, dict) or set(value) != {'bpm', 'origin', 'source'}
                or value['source'] not in ('music', 'tempo')
                or any(type(value[k]) not in (int, float) or not math.isfinite(value[k]) for k in ('bpm', 'origin'))
                or not 20 <= value['bpm'] <= 200 or abs(value['origin']) >= 1e15):
            raise ValueError('Invalid effective tempo.')
        self.owner, self.value, self.until = owner, dict(value), self.clock()+2
        if self.path:
            tmp = self.path.with_suffix('.tmp')
            tmp.write_text(json.dumps({**value, 'at': self.wall()}))
            tmp.replace(self.path)
        return {'active': True}

    def read(self):
        with self.lock:
            return dict(self.value) if self.value is not None and self.clock() < self.until else None
