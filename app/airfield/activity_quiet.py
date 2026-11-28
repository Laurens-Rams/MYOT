"""Bounded WhatsApp Auto hold. Traffic inference only; Home is not observed."""
from collections import deque
import math

HOLD_MS = 16000


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


class WhatsAppQuiet:
    def __init__(self):
        self.stream = None
        self.end = self.floor = self.last_activity = None
        self.released = False
        self.rows = deque(maxlen=8)
        self.return_first = self.return_last = None
        self.view = None

    def specific(self, data, now):
        stamps = []
        clues = data.get('chat_clues') or {}
        if clues.get('usable'):
            events = list(clues.get('events') or [])
            voice = (clues.get('voice_note_evidence') or {}).get('last')
            if voice and voice.get('evidence_source') == 'encrypted_record':events.append(voice)
            for e in events:
                kind = e.get('kind')
                eligible = kind in ('typing_pulse','text_send','voice_note_recording_pulse','voice_note_pause_pulse')
                eligible |= kind == 'send_candidate' and e.get('character_estimate_eligible') is False and e.get('association_source') in ('observed_whatsapp_connection','observed_whatsapp_introduction')
                start, stamp = e.get('start_ms'), e.get('emitted_ms')
                if (eligible and e.get('message_flow') and number(start) and number(stamp)
                        and self.floor <= start <= stamp <= now and now-stamp <= 1500):stamps.append(stamp)
        protocol = data.get('protocol_evidence') or {}
        if protocol.get('usable') and not protocol.get('error'):
            for e in protocol.get('recent') or []:
                stamp, up, down = e.get('t'), e.get('up'), e.get('down')
                if (e.get('hint') == 'call_related' and str(e.get('protocol','')).split('.')[-1] == 'WhatsAppCall'
                        and number(stamp) and self.floor <= stamp <= now and now-stamp <= 2000
                        and number(up) and number(down) and min(up,down) >= 0 and up+down > 0):stamps.append(stamp)
        return max(stamps, default=None)

    def update(self, data, selected):
        if not isinstance(data,dict) or selected != 'whatsapp':
            self.__init__();return None
        now = data.get('now_ms')
        bins = data.get('bins') or ([data['current_bin']] if data.get('current_bin') else [])
        last = bins[-1] if bins else {}
        end = last.get('t');stream = data.get('stream_id')
        counts = (last.get('bytes') or {}).get('whatsapp')
        valid = (stream and number(now) and number(end) and 0 <= now-end <= 1000
                 and data.get('state') in ('active','held','waiting') and last.get('state') != 'unavailable'
                 and isinstance(counts,(list,tuple)) and len(counts)==2 and all(number(n) and n>=0 for n in counts)
                 and (data.get('reader_recovery') or {}).get('state') != 'recovering')
        if not valid:
            self.__init__();return None
        # Calls can arrive less often than receiver bins. A slow UI poll is not
        # an input gap when all intervening bins are retained in the snapshot.
        fresh = [b for b in bins if number(b.get('t')) and (self.end is None or b['t'] > self.end)]
        times = ([self.end] if self.end is not None else []) + [b['t'] for b in fresh]
        gap = any(b-a > 500 or b <= a for a,b in zip(times,times[1:]))
        if stream != self.stream or self.end is None or end < self.end or gap:
            self.__init__();self.stream=stream;self.floor=end-250;self.last_activity=end
        if self.end == end:return self.view
        for b in bins:
            t=b.get('t')
            if not number(t) or t<=max(self.end if self.end is not None else self.floor,self.floor):continue
            if b.get('state') == 'unavailable':
                self.rows.clear();self.floor=t;self.last_activity=end;self.released=False
                self.return_first=self.return_last=None
                continue
            pair=(b.get('bytes') or {}).get('whatsapp')
            if isinstance(pair,(list,tuple)) and len(pair)==2 and all(number(n) and n>=0 for n in pair):
                self.rows.append((t,*pair))
        self.end=end
        while self.rows and self.rows[0][0]<=end-2000:self.rows.popleft()
        specific=self.specific(data,now)
        request=max((t for t,up,_ in self.rows if up>=192),default=None)
        exchange=request if request is not None and any(down>=48 for _,_,down in self.rows) else None
        if self.released:
            strong=[r for r in self.rows if r[1]+r[2]>=512]
            sustained=(len(strong)>=2 and end-strong[-1][0]<=500 and
                       sum(r[1] for r in self.rows)>=512 and sum(r[2] for r in self.rows)>=512 and
                       sum(r[1]+r[2] for r in self.rows)>=4096)
            if sustained:
                stamp=strong[-1][0]
                if self.return_last is None or stamp-self.return_last>750:self.return_first=stamp
                self.return_last=stamp
                if stamp-self.return_first>=2000:specific=max(specific or stamp,stamp)
            else:self.return_first=self.return_last=None
            if specific is not None:self.released=False
        if not self.released:
            stamps=[self.last_activity]+[t for t in (specific,exchange) if t is not None]
            self.last_activity=max(stamps)
            if end-self.last_activity>=HOLD_MS:self.released=True
        quiet=max(0,end-self.last_activity)
        self.view=dict(schema='airfield-auto-inactivity-v1',service='whatsapp',home_observed=False,
            phase='inactive' if self.released else 'checking' if quiet>=2000 else 'active',
            delay_ms=HOLD_MS,quiet_ms=quiet,remaining_ms=max(0,HOLD_MS-quiet),
            selected='neutral' if self.released else 'whatsapp',
            reason='WhatsApp traffic faded; Auto is Neutral.' if self.released else
                   'WhatsApp quiet hold; fresh chat or call evidence renews it.')
        return self.view
