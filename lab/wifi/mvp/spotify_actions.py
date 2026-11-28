"""Causal Spotify traffic rules, independently scoped to one phone/reader.

Screen actions are hypotheses. Playback state, individual buttons, song names
and physical swipe speed are deliberately unavailable. No musical routing.
"""
from collections import deque
from math import isfinite, log1p
from .named_connections import NamedConnections

SCHEMA = 'spotify-actions-v1'
REVISION = 'spotify-actions-v2'
POLICY = dict(group_gap_ms=400, reply_grace_ms=400, max_group_ms=1200,
              request_bytes=96, content_bytes=2048, content_busy_bytes=8192, list_bytes=1536,
              list_ratio=3, control_bytes=384, repeat_content_ms=2000,
              pulse_ms=850, release_ms=350, freshness_ms=750,
              loading_bytes=32768, full_up_bytes=65536, full_down_bytes=2097152)


def host_role(name):
    host = name.lower().rstrip('.')
    if not any(host == d or host.endswith('.'+d) for d in ('spotify.com', 'scdn.co', 'spotifycdn.com')):
        return None
    if host.endswith('.spotify.com') and (host.startswith('spclient.') or host.split('.')[0].endswith('-spclient')):
        return 'client'
    # Audio/video delivery and telemetry remain traffic/loading, not browsing.
    if host in ('i.scdn.co', 'p.scdn.co') or host.startswith(('image-', 'image.')) or host in (
            'pickasso.spotifycdn.com', 'lexicon-assets.spotifycdn.com'):
        return 'content'
    return 'service'


def scale(up, down):
    return round(100*min(1, max(log1p(up/512)/log1p(POLICY['full_up_bytes']/512),
                               log1p(down/4096)/log1p(POLICY['full_down_bytes']/4096))))


class SpotifyActions:
    def __init__(self):
        self.names = NamedConnections(self.observe_payload)
        self.checked_ms = None
        self.last_seq = -1
        self.last_packet_time = -float('inf')
        self.available = False
        self.serial = 0
        self.processing_ms = None
        self.resets = 0
        self.reset()

    def reset(self):
        self.names.flows.clear()
        self.names.quic.clear()
        self.groups = {}
        self.last_down = {}
        self.content_down = {}
        self.buckets = deque(maxlen=160)
        self.events = deque(maxlen=64)
        self.last_payload = self.last_loading = None
        self.last_browse_start = None
        self.resets += 1

    def emit(self, kind, key, group, now, relationship=None):
        now = max(now, self.processing_ms or now)
        self.serial += 1
        self.events.append(dict(id=self.serial, kind=kind, start_ms=group['start'],
            matched_ms=group['last'], emitted_ms=now, connection_id=str(key),
            outgoing_bytes=group['up'], incoming_bytes=group['down'],
            strength=scale(group['up'], group['down']), provisional=True,
            evidence=dict(rule=REVISION,unit='exchange total',domain=group.get('domain'),
                outgoing_bytes=group['up'],incoming_bytes=group['down'],
                packet_ids=list(group.get('packet_ids',[])),
                relationship=relationship or {'control_like':'Two-way Spotify client exchange',
                    'list_scroll_like':'Upload-heavy Spotify client exchange',
                    'browse_like':'Request followed by image/content download'}[kind])))

    def finish(self, key, now):
        g = self.groups.pop(key, None)
        if not g or now-g['last'] > POLICY['freshness_ms'] + POLICY['reply_grace_ms'] or now-g['validated'] > POLICY['freshness_ms']:
            return
        up, down = g['up'], g['down']
        if g['role'] == 'client':
            balanced = down >= 256 and down/16 <= up <= 4*down
            small_reply = up < 3072 and 32 <= down <= 512
            if up >= POLICY['control_bytes'] and (balanced or small_reply):
                self.emit('control_like', key, g, now)
            if up >= POLICY['list_bytes'] and 32 <= down <= up/POLICY['list_ratio']:
                self.emit('list_scroll_like', key, g, now)
        elif g['role'] == 'content' and up >= POLICY['request_bytes'] and down >= POLICY['content_bytes']:
            self.emit('browse_like', key, g, now)
            # Successive cover requests also accompanied scrolling on Home.
            if self.last_browse_start is not None and abs(g['start']-self.last_browse_start) <= POLICY['repeat_content_ms']:
                self.emit('list_scroll_like', key, g, now, 'Successive Spotify image/content requests')
            self.last_browse_start = max(g['start'], self.last_browse_start or g['start'])

    def observe_payload(self, packet, contact, size):
        role = host_role(contact.name)
        if not role or size <= 0 or contact.tcp and contact.tcp.ambiguous:
            return
        t = packet.time_ms
        key = (packet.protocol, packet.flow, contact.packet)
        stamp = int(t//20)*20
        if not self.buckets or self.buckets[-1][0] != stamp:
            self.buckets.append([stamp, 0, 0])
        self.buckets[-1][1 if packet.direction == 'up' else 2] += size
        # Qualify accumulated bytes, not individual packet lengths. This keeps
        # small TCP segments useful without letting sparse keepalives sustain it.
        fast = [b for b in self.buckets if 0 <= t-b[0] < 100]
        if sum(b[1]+b[2] for b in fast) >= 256:
            self.last_payload = t
            if packet.direction == 'down' and sum(b[2] for b in fast) >= 256:
                self.last_loading = t
        g = self.groups.get(key)
        if packet.direction == 'up':
            # A request while a content transfer is flowing can be transport
            # feedback. It cannot repeatedly start new browsing pulses.
            can_start = role == 'client' or role == 'content' and t-self.last_down.get(key, -float('inf')) >= 200
            if g and t-g['last_up'] > POLICY['group_gap_ms']:
                # Keep the old reply grace; do not prematurely classify it.
                if t-g['last_up'] >= POLICY['reply_grace_ms']:
                    self.finish(key, t)
                    g = None
            if g is None and can_start:
                g = self.groups[key] = dict(role=role, start=t, last=t, last_up=t, up=0, down=0,domain=contact.name,packet_ids=[])
            if g:
                if len(g['packet_ids'])<16:g['packet_ids'].append(packet.seq)
                g['up'] += size
                g['last_up'] = t
                # A validated upload and its prompt reply can reach the reader
                # in different batches. Give the next batch time to arrive.
                g['reply_check'] = max(t + POLICY['reply_grace_ms'], (self.processing_ms or t) + 300)
                g['validated'] = self.processing_ms or t
                g['last'] = t
        else:
            if role == 'content':
                recent = self.content_down.setdefault(key, deque(maxlen=16))
                if recent and recent[-1][0] == stamp:
                    recent[-1][1] += size
                else:
                    recent.append([stamp, size])
                if sum(n for at,n in recent if 0 <= t-at < 200) >= POLICY['content_busy_bytes']:
                    self.last_down[key] = t
            if g and t-g['last_up'] <= POLICY['reply_grace_ms']:
                if len(g['packet_ids'])<16:g['packet_ids'].append(packet.seq)
                g['down'] += size
                g['last'] = t
                g['validated'] = self.processing_ms or t

    def advance_groups(self, now, valid):
        for key, g in list(self.groups.items()):
            pending_reply = g['role'] == 'client' and g['up'] >= POLICY['list_bytes'] and g['down'] < 256
            deadline = g['reply_check'] if pending_reply else g['last_up'] + POLICY['reply_grace_ms']
            if key not in valid:
                # A normal close may follow a complete short exchange. Judge
                # only its already-verified bytes; never carry it to a new ID.
                self.finish(key, now)
            elif now >= deadline or now-g['start'] >= POLICY['max_group_ms']:
                self.finish(key, now)
        self.last_down = {k:v for k,v in self.last_down.items() if k in valid and now-v < 2000}
        self.content_down = {k:v for k,v in self.content_down.items() if k in valid and v and now-v[-1][0] < 2000}
        while self.buckets and now-self.buckets[0][0] >= 1000:
            self.buckets.popleft()
        while self.events and now-self.events[0]['emitted_ms'] > 8000:
            self.events.popleft()

    def advance_live(self, packets, now, floor, *, available):
        timely = isfinite(now) and (self.checked_ms is None or 0 <= now-self.checked_ms <= POLICY['freshness_ms'])
        previous = self.last_seq
        previous_time = self.last_packet_time
        for p in packets:
            if (not p.valid or p.seq <= previous or not isfinite(p.time_ms) or not isfinite(p.received_ms)
                    or p.time_ms < max(floor, previous_time) or not 0 <= now-p.time_ms <= 500 or not 0 <= p.time_ms-p.received_ms <= 500):
                timely = False
            previous = max(previous, p.seq)
            if isfinite(p.time_ms):previous_time = max(previous_time, p.time_ms)
        self.checked_ms, self.last_seq = now, previous
        self.last_packet_time = previous_time
        self.processing_ms = now
        self.available = bool(available and timely)
        if not self.available:
            self.reset()
            return
        self.names.update(packets, now, available=True)
        valid = {(protocol, flow, c.packet) for (protocol, flow), c in self.names.flows.items()
                 if not c.closed and host_role(c.name) and not (c.tcp and c.tcp.ambiguous)}
        self.advance_groups(now, valid)

    def snapshot(self, now):
        usable = bool(self.available and self.checked_ms is not None and isfinite(now)
                      and 0 <= now-self.checked_ms <= POLICY['freshness_ms'])
        known = usable and (any(not c.closed and host_role(c.name) for c in self.names.flows.values()) or
                            any(0 <= now-e['emitted_ms'] < POLICY['pulse_ms'] for e in self.events))
        recent = [b for b in self.buckets if 0 <= now-b[0] < 1000] if known else []
        up, down = (sum(b[i] for b in recent) for i in (1, 2))
        age = now-self.last_payload if self.last_payload is not None else float('inf')
        strength = round(scale(up, down)*max(0, min(1, (POLICY['release_ms']-age)/250))) if known and age >= 0 else 0
        latest = {kind:next((e for e in reversed(self.events) if e['kind'] == kind and
                  0 <= now-e['emitted_ms'] < POLICY['pulse_ms']), None) if known else None
                  for kind in ('list_scroll_like', 'browse_like', 'control_like')}
        loading = bool(known and self.last_loading is not None and 0 <= now-self.last_loading < POLICY['release_ms']
                       and down >= POLICY['loading_bytes'])
        state = ('scroll_like' if latest['list_scroll_like'] or latest['browse_like'] else
                 'control_like' if latest['control_like'] else 'loading' if loading else 'traffic' if strength else 'quiet') if known else 'unavailable'
        return dict(schema=SCHEMA, revision=REVISION, sample_ms=self.checked_ms, available=bool(known),
                    state=state, strength=strength if known else None, matched_ms=self.last_payload,
                    up_bytes_1s=up, down_bytes_1s=down, loading=loading, loading_ms=self.last_loading,
                    cues=latest, events=list(self.events) if known else [], resets=self.resets,
                    release_ms=POLICY['release_ms'], pulse_ms=POLICY['pulse_ms'],
                    screen_observed=False, actions_provisional=True, playback_state=None,
                    button=None, validated_across_phones=False,
                    reason='Scroll-like, browsing-like and control-like patterns can overlap navigation/background work. '
                           'No distinct Play/Pause/Next/seek or foreground screen claim.')
