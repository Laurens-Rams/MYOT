"""Google voice-search contact following Maps traffic, not speech detection.

The 9 November marked iPhone check used vs.google.com during both silent
listening and speaking. This endpoint may be shared by other Google apps.
Inputs have already passed identity, deduplication and short-burst qualification.
"""
from collections import deque
from math import log1p

HOSTS = frozenset(('vs.google.com',))
POLICY = dict(context_ms=20000, release_ms=450, episode_gap_ms=2000,
              result_ms=5000, result_min_bytes=512, full_strength_bytes=8192)


class MapsVoice:
    def __init__(self):
        self.maps = None
        self.key = self.map_key = self.last = self.start = None
        self.consumed = False
        self.upload_bytes = 0
        self.connected = False
        self.buckets = deque(maxlen=110)

    def map_payload(self, key, now):
        self.maps = (key, now)

    def payload(self, key, now, direction, size):
        if direction != 'up' or size <= 0:
            return
        new = self.key != key or self.last is None or now-self.last > POLICY['episode_gap_ms']
        if new:
            if self.maps is None or not 0 <= now-self.maps[1] <= POLICY['context_ms']:
                return
            self.key, self.map_key = key, self.maps[0]
            self.start = now
            self.consumed = False
            self.upload_bytes = 0
            self.buckets.clear()
        self.last = now
        self.connected = True
        self.upload_bytes += size
        stamp = int(now//10)*10
        if self.buckets and self.buckets[-1][0] == stamp:
            self.buckets[-1][1] += size
        else:
            self.buckets.append([stamp, size])

    def advance(self, now, map_keys, voice_keys):
        if self.maps and (self.maps[0] not in map_keys or not 0 <= now-self.maps[1] <= POLICY['context_ms']):
            self.maps = None
        self.connected = self.key in voice_keys
        # A normally completed voice connection can close before Maps fetches
        # its result. Retain the past upload briefly; never label new bytes on
        # a reused connection with its old name.
        if self.key is not None and (self.map_key not in map_keys or not 0 <= now-self.last <= POLICY['result_ms']):
            self.key = self.map_key = self.last = self.start = None
            self.buckets.clear()
            self.upload_bytes = 0
        while self.buckets and now-self.buckets[0][0] > 1100:
            self.buckets.popleft()

    def result_ready(self, now):
        return (not self.consumed and self.last is not None and self.upload_bytes >= POLICY['result_min_bytes']
                and self.last-self.start >= 100 and 0 <= now-self.last <= POLICY['result_ms'])

    def consume_result(self):
        self.consumed = True

    def snapshot(self, now):
        fresh = self.connected and self.last is not None and 0 <= now-self.last < POLICY['release_ms']
        amount = sum(n for t,n in self.buckets if 0 <= now-t < 1000)
        strength = round(min(1, log1p(amount/256)/log1p(POLICY['full_strength_bytes']/256))*100) if fresh else 0
        return dict(voice_policy='maps-voice-contact-v1', voice_like=bool(fresh),
                    voice_revision='maps-voice-contact-v2',
                    voice_ms=self.last, voice_strength=strength, voice_up_bytes_1s=amount,
                    voice_release_ms=POLICY['release_ms'], speech_observed=False)
