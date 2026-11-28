"""Maps traffic controls with separately marked provisional action hypotheses.

One instance per phone and reader generation. Uses the existing named-connection
proof, including TCP sequence deduplication and checked QUIC connection IDs.
It never changes app selection, capture, settings or musical routing.
"""
from collections import deque
from math import isfinite, log1p
from .named_connections import NamedConnections
from .maps_sequence import MapsSequence
from .maps_bursts import MapsBursts
from .maps_payload import MapsPayload
from .maps_voice import MapsVoice, HOSTS as VOICE_HOSTS

HOSTS = frozenset(('mobilemaps.googleapis.com', 'mobilemaps-pa-gz.googleapis.com'))
POLICY = dict(min_payload_bytes=256, strength_window_ms=100, release_ms=250,
              full_strength_bytes=65536, group_gap_ms=60, reply_window_ms=1000,
              exchange_release_ms=500, exchange_window_ms=2000, loading_bytes=65536)
LOAD_POLICY = dict(light_bytes=1024, large_bytes=262144, full_strength_bytes=2097152)
STRENGTH_POLICY = dict(fast_weight=.45, volume_weight=.55,
                       volume_knee_bytes=16384, full_volume_bytes=2097152)


def activity_strength(fast_bytes, volume_bytes, age):
    """Sensitive attack plus room for busy transfers, with no extra release lag.

    The two time windows are normalised separately, never summed as byte counts.
    This is a display/control scale, not an activity-classification threshold.
    """
    if age is None or not 0 <= age < POLICY['release_ms']:
        return 0
    fast = min(1, log1p(fast_bytes/256)/log1p(POLICY['full_strength_bytes']/256))
    volume = min(1, log1p(volume_bytes/STRENGTH_POLICY['volume_knee_bytes'])/
                 log1p(STRENGTH_POLICY['full_volume_bytes']/STRENGTH_POLICY['volume_knee_bytes']))
    envelope = min(1, (POLICY['release_ms']-age)/190)
    return max(1, round(100*envelope*(STRENGTH_POLICY['fast_weight']*fast+
                                    STRENGTH_POLICY['volume_weight']*volume)))


class MapsActivity:
    def __init__(self):
        self.names = NamedConnections(self.observe_payload)
        self.checked_ms = None
        self.last_seq = -1
        self.available = False
        self.reset()

    def reset(self):
        self.names.flows.clear()
        self.names.quic.clear()
        self.groups = {}
        self.pending = {}
        self.pairs = deque(maxlen=128)
        self.buckets = deque(maxlen=110)
        self.last_payload = None
        self.last_down = None
        self.payloads = MapsPayload(POLICY['min_payload_bytes'], POLICY['group_gap_ms'])
        self.sequence = MapsSequence()
        self.summaries = MapsBursts()
        self.voice = MapsVoice()

    def current_key(self, key, hosts):
        if key is None:
            return False
        c = self.names.flows.get(key[:2])
        return bool(c and not c.closed and c.packet == key[2] and c.name in hosts
                    and not (c.tcp and c.tcp.ambiguous))

    def flush(self, key):
        group = self.groups.pop(key, None)
        if not group:
            return
        direction, start, last, size = group
        if direction == 'up':
            self.pending[key] = (start, last, size)
        else:
            up = self.pending.pop(key, None)
            if up and 0 <= start-up[1] <= POLICY['reply_window_ms']:
                self.pairs.append((last, key, up[2], size))
                self.sequence.pair(key, last, up[2], size)
                self.summaries.add('exchanges', last, 1)

    def observe_payload(self, packet, contact, size):
        if size <= 0 or contact.name not in HOSTS | VOICE_HOSTS:
            return
        if contact.tcp and contact.tcp.ambiguous:
            return
        now = packet.time_ms
        key = (packet.protocol, packet.flow, contact.packet)
        size = self.payloads.qualify(key, now, packet.direction, size)
        if not size:
            return
        if contact.name in VOICE_HOSTS:
            if self.voice.maps and not self.current_key(self.voice.maps[0], HOSTS):
                self.voice.maps = None
            self.voice.payload(key, now, packet.direction, size)
            return
        if contact.name not in HOSTS:
            return
        self.voice.map_payload(key, now)
        self.last_payload = now
        stamp = int(now//10)*10
        if not self.buckets or self.buckets[-1][0] != stamp:
            self.buckets.append([stamp, 0, 0])
        self.buckets[-1][1 if packet.direction == 'up' else 2] += size
        if packet.direction == 'down':
            self.last_down = now
            self.summaries.add('download', now, size)
        # Packet reference is a connection-generation key, never an IP shortcut.
        voice_context = (packet.direction == 'down' and self.voice.result_ready(now)
            and self.current_key(self.voice.map_key, HOSTS))
        if self.sequence.payload(key, now, packet.direction, size, voice_context=voice_context):
            self.voice.consume_result()
        old = self.groups.get(key)
        if old and (old[0] != packet.direction or now-old[2] > POLICY['group_gap_ms']):
            self.flush(key)
            old = None
        if old:
            old[2] = now
            old[3] += size
        else:
            self.groups[key] = [packet.direction, now, now, size]

    def advance_live(self, packets, now, floor, *, available):
        timely = isfinite(now) and (self.checked_ms is None or 0 <= now-self.checked_ms <= 750)
        previous = self.last_seq
        for p in packets:
            if (not p.valid or p.seq <= previous or not isfinite(p.time_ms) or not isfinite(p.received_ms)
                    or p.time_ms < floor or not 0 <= now-p.time_ms <= 500
                    or not 0 <= p.time_ms-p.received_ms <= 500):
                timely = False
            previous = max(previous, p.seq)
        self.checked_ms, self.last_seq = now, previous
        self.available = bool(available and timely)
        if not self.available:
            self.reset()
            return
        self.names.update(packets, now, available=True)
        valid = {(protocol, flow, c.packet) for (protocol, flow), c in self.names.flows.items()
                 if not c.closed and c.name in HOSTS and not (c.tcp and c.tcp.ambiguous)}
        voice_valid = {(protocol, flow, c.packet) for (protocol, flow), c in self.names.flows.items()
                       if not c.closed and c.name in VOICE_HOSTS and not (c.tcp and c.tcp.ambiguous)}
        self.payloads.advance(now, valid | voice_valid)
        self.voice.advance(now, valid, voice_valid)
        # A reused/closed connection cannot complete an old exchange.
        self.pending = {k:v for k,v in self.pending.items() if k in valid and now-v[1] <= POLICY['reply_window_ms']}
        for key, group in list(self.groups.items()):
            if key not in valid:
                self.groups.pop(key)
            elif now-group[2] >= POLICY['group_gap_ms']:
                self.flush(key)
        self.pairs = deque((p for p in self.pairs if p[1] in valid and now-p[0] < POLICY['exchange_window_ms']), maxlen=128)
        self.sequence.advance(now, valid)
        self.summaries.advance(now)
        while self.buckets and now-self.buckets[0][0] > 1100:
            self.buckets.popleft()

    def snapshot(self, now):
        result = dict(schema='maps-activity-v1', policy='named-exchanges-v1', sample_ms=self.checked_ms,
                      payload_revision='maps-payload-v2',
                      state='unavailable', strength=None, matched_ms=None, release_ms=POLICY['release_ms'],
                      strength_policy='maps-activity-strength-v2', strength_bytes_1s=0,
                      exchanges=False, exchange_count=0, exchange_ms=None, loading=False,
                      up_bytes_1s=0, down_bytes_1s=0, screen_observed=False,
                      activity_inferred=False, units='qualifying encrypted transport payload bytes',
                      action_policy='maps-sequence-v1', action_revision='maps-sequence-v3', action_provisional=True,
                      typing_like=False, typing_ms=None, search_like=False, search_ms=None,
                      search_source=None,
                      voice_policy='maps-voice-contact-v1', voice_like=False, voice_ms=None,
                      voice_revision='maps-voice-contact-v2',
                      voice_strength=None, voice_up_bytes_1s=0, voice_release_ms=450, speech_observed=False,
                      load_policy='maps-load-volume-v1', load_band=None, load_strength=None,
                      load_ms=None, load_large_bytes=LOAD_POLICY['large_bytes'],
                      summary_schema='maps-bursts-v1', summary_quiet_ms=750,
                      last_download_burst=None, last_exchange_burst=None,
                      reason='Waiting for fresh, identified Maps traffic.')
        if (not self.available or self.checked_ms is None or not isfinite(now)
                or not 0 <= now-self.checked_ms <= 750):
            return result
        known = any(not c.closed and c.name in HOSTS and now-c.last <= self.names.idle_ms
                    and not (c.tcp and c.tcp.ambiguous) for c in self.names.flows.values())
        if not known:
            return result
        # Only the already associated voice upload contributes; its bytes are
        # not copied into the native Maps buckets or search recognition inputs.
        voice_stamp = self.voice.last if self.voice.connected else None
        matched = max((t for t in (self.last_payload,voice_stamp) if t is not None),default=None)
        age = None if matched is None else now-matched
        current = age is not None and 0 <= age < POLICY['release_ms']
        recent = [b for b in self.buckets if 0 <= now-b[0] < 1000]
        up, down = (sum(b[i] for b in recent) for i in (1, 2))
        voice_recent = sum(n for t,n in self.voice.buckets if 0 <= now-t < 1000)
        amount = (sum(b[1]+b[2] for b in self.buckets if matched is not None and 0 <= matched-b[0] < 100)+
                  sum(n for t,n in self.voice.buckets if matched is not None and 0 <= matched-t < 100))
        strength = activity_strength(amount,up+down+voice_recent,age)
        pairs = [p for p in self.pairs if 0 <= now-p[0] < POLICY['exchange_window_ms']]
        last_pair = max((p[0] for p in pairs), default=None)
        exchange = last_pair is not None and now-last_pair < POLICY['exchange_release_ms']
        down_age = None if self.last_down is None else now-self.last_down
        down_fresh = down_age is not None and 0 <= down_age < POLICY['release_ms']
        loading = bool(down_fresh and down >= POLICY['loading_bytes'])
        load_band = ('larger' if down >= LOAD_POLICY['large_bytes'] else 'light') if down_fresh and down >= LOAD_POLICY['light_bytes'] else 'quiet'
        load_amount = sum(b[2] for b in self.buckets if self.last_down is not None and 0 <= self.last_down-b[0] < 100)
        load_strength = round(min(1,log1p(load_amount/1024)/log1p(LOAD_POLICY['full_strength_bytes']/1024))*100*min(1,(250-down_age)/190)) if down_fresh else 0
        if load_band == 'quiet':
            load_strength = 0
        state = 'loading' if loading else 'exchanges' if exchange else 'traffic' if current else 'quiet'
        sequence=self.sequence.snapshot(now)
        for e in sequence.get('evidence',{}).values():
            key=e.pop('connection_key',None)
            c=self.names.flows.get(tuple(key[:2])) if key else None
            if c and c.packet==key[2]:e['domain']=c.name
        return {**result, **sequence, **self.summaries.snapshot(), **self.voice.snapshot(now), 'state':state, 'strength':strength,
                'matched_ms':matched, 'strength_bytes_1s':up+down+voice_recent,
                'exchanges':exchange, 'exchange_count':len(pairs),
                'exchange_ms':last_pair, 'loading':loading, 'up_bytes_1s':up, 'down_bytes_1s':down,
                'load_band':load_band, 'load_strength':load_strength, 'load_ms':self.last_down,
                'reason':'Provisional typing/search and voice-search contact. Loading describes bytes, not geographical novelty; silent listening also uploads. Screen actions and speech are not observed.'}
