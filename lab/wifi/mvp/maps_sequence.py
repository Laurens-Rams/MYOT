"""Provisional Maps action hypotheses, separate from the immediate traffic meter.

These parameters were explored on two development traces from one iPhone.
Menu taps and an abandoned query followed by map loading remain confusers.
Inputs are checked, per-phone connection generations, never guide marks.
"""
from collections import deque

POLICY = dict(pairs=4, window_ms=2000, minimum_span_ms=250,
              balance_ratio=3, outgoing_spread=2.5, small_reply_total=32768,
              typing_release_ms=500, context_ms=15000,
              continuation_ms=2000,
              loading_bytes=65536, download_ratio=4, search_release_ms=250)


class MapsSequence:
    def __init__(self, policy=None):
        self.policy = {**POLICY, **(policy or {})}
        self.trails, self.traffic, self.context = {}, {}, {}
        self.typing_profiles = {}
        self.typing = self.search = None
        self.search_source = None
        self.explanations = {}

    def volume(self, key, now):
        rows = [b for b in self.traffic.get(key, ()) if 0 <= now-b[0] < 1000]
        return tuple(sum(b[i] for b in rows) for i in (1, 2))

    def heavy(self, key, now):
        up, down = self.volume(key, now)
        return down >= self.policy['loading_bytes'] and down >= self.policy['download_ratio']*max(up, 256)

    def payload(self, key, now, direction, size, *, voice_context=False):
        rows = self.traffic.setdefault(key, deque(maxlen=110))
        stamp = int(now//10)*10
        if not rows or rows[-1][0] != stamp:
            rows.append([stamp, 0, 0])
        rows[-1][1 if direction == 'up' else 2] += size
        # Retained download volume describes the recent window, not a new
        # result. Uploads must not start or prolong Search-like on that history.
        if direction != 'down' or not self.heavy(key, now):
            return
        continuing = self.search and self.search[0] == key and 0 <= now-self.search[1] < self.policy['search_release_ms']
        preceding = key in self.context and 0 <= now-self.context[key] <= self.policy['context_ms']
        if continuing or preceding or voice_context:
            if not continuing:
                self.search_source = 'typing' if preceding else 'voice'
                up,down=self.volume(key,now)
                self.explanations['maps_search']=dict(rule='maps-sequence-v3',unit='exchange total',
                    outgoing_bytes=up,incoming_bytes=down,connection_key=list(key),
                    relationship='Typing pattern → download-heavy response' if preceding else 'Voice upload → Maps response')
            self.search = (key, now)
            # One candidate query supports one loading episode. A later pan
            # cannot repeatedly reuse it after the download has gone quiet.
            self.context.pop(key, None)
            self.trails.pop(key, None)
            self.typing_profiles.pop(key, None)
            if self.typing and self.typing[0] == key:
                self.typing = None
            return True
        return False

    def pair(self, key, now, up, down):
        p = self.policy
        if self.heavy(key, now):
            # Exchanges observed inside a bulk transfer are not typing
            # candidates. Do not reconsider them after the byte window expires.
            self.trails.pop(key, None)
            self.typing_profiles.pop(key, None)
            return
        if self.search and self.search[0] == key and now-self.search[1] < p['search_release_ms']:
            return
        trail = self.trails.setdefault(key, deque(maxlen=p['pairs']))
        trail.append((now, up, down))
        rows = [r for r in trail if 0 <= now-r[0] <= p['window_ms']]
        profile = self.typing_profiles.get(key)
        continuation = (profile is not None and 0 <= now-profile[0] <= p['continuation_ms']
            and profile[1]/p['outgoing_spread'] <= up <= profile[1]*p['outgoing_spread']
            and 1/p['balance_ratio'] <= down/up <= p['balance_ratio']
            and down <= p['small_reply_total']/p['pairs'])
        ups = [r[1] for r in rows]
        initial = (len(rows) >= p['pairs'] and now-rows[0][0] >= p['minimum_span_ms']
            and max(ups)/min(ups) <= p['outgoing_spread']
            and sum(r[2] for r in rows) <= p['small_reply_total']
            and all(1/p['balance_ratio'] <= r[2]/r[1] <= p['balance_ratio'] for r in rows))
        if not (initial or continuation):
            return
        self.typing_profiles[key] = (now, sum(ups)/len(ups) if initial else profile[1])
        self.typing = (key, now)
        self.explanations['maps_typing']=dict(rule='maps-sequence-v3',unit='exchange total',
            pairs=[[r[1],r[2]] for r in rows] if initial else [[up,down]],
            connection_key=list(key),relationship='Four similar, balanced exchanges' if initial else 'Exchange repeats the established typing pattern')
        self.context[key] = now

    def advance(self, now, valid):
        self.trails = {k:v for k,v in self.trails.items() if k in valid}
        self.traffic = {k:v for k,v in self.traffic.items() if k in valid}
        self.context = {k:t for k,t in self.context.items()
                        if k in valid and 0 <= now-t <= self.policy['context_ms']}
        self.typing_profiles = {k:p for k,p in self.typing_profiles.items()
                               if k in valid and 0 <= now-p[0] <= self.policy['continuation_ms']}
        for rows in self.traffic.values():
            while rows and now-rows[0][0] >= 1000:
                rows.popleft()
        for name in ('typing', 'search'):
            event = getattr(self, name)
            if event and (event[0] not in valid or now < event[1]):
                setattr(self, name, None)

    def snapshot(self, now):
        typing = bool(self.typing and 0 <= now-self.typing[1] < self.policy['typing_release_ms'])
        search = bool(self.search and 0 <= now-self.search[1] < self.policy['search_release_ms'])
        # Keep the existing consumer contract while publishing the rule
        # revision separately: an already-open sound page must keep its cues.
        return dict(action_policy='maps-sequence-v1', action_revision='maps-sequence-v3', action_provisional=True,
                    typing_like=typing and not search, typing_ms=self.typing[1] if self.typing else None,
                    search_like=search, search_ms=self.search[1] if self.search else None,
                    search_source=self.search_source,
                    activity_inferred=typing or search,
                    evidence={k:dict(v) for k,v in self.explanations.items()
                        if (k=='maps_typing' and typing and not search) or (k=='maps_search' and search)})
