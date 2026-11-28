"""Bounded experimental exchange-size evidence; never selects a service.

V2 groups adjacent outgoing fragments before replies, bounds text-sized
exchanges, and separates paired background-like writes from typing candidates.
Rules are frozen before the next test. Markers/letters are never inputs.
"""
from collections import deque
from copy import deepcopy
import hashlib
import json
import math
from pathlib import Path

from .engine import Connection, MAX_DELAY_MS

MODEL_PATH = Path(__file__).with_name('message_prototype.json')
MODEL = json.loads(MODEL_PATH.read_text())
MODEL_SHA256 = hashlib.sha256(MODEL_PATH.read_bytes()).hexdigest()
RULE_PATH = Path(__file__).with_name('message_rules_v2.json')
RULES = json.loads(RULE_PATH.read_text())
RULE_SHA256 = hashlib.sha256(RULE_PATH.read_bytes()).hexdigest()
LABELS = {'message_A': 'WhatsApp-like text send', 'message_B': 'iMessage-like send'}


class MessagePatterns:
    def __init__(self):
        self.flows = {}
        self.pending = deque()
        self.events = deque(maxlen=80)
        self.counts = dict(message_A=0, message_B=0, typing_candidate=0,
                           background_pulse=0, raw_small_writes=0)
        self.scanned = self.sequence = self.resets = 0
        self.last = self.watermark = -1
        self.usable = False
        self.reason = 'Waiting for fresh input'

    def reset(self, reason):
        self.flows.clear(); self.pending.clear()
        self.watermark = -1
        self.usable = False; self.reason = reason; self.resets += 1

    def emit(self, event, result):
        self.sequence += 1
        event = dict(event, id=self.sequence, experimental=True,
                     verified_activity=False, detector_input=False,
                     rule_revision=RULES['revision'])
        self.events.append(event); result.append(event)

    def close_windows(self, through, emitted_ms, result):
        # Different window lengths: do not let a send delay a small-write check.
        ready = sorted((c for c in self.pending if c['end_ms'] < through),
                       key=lambda c:(c['end_ms'],c['packet']))
        self.pending = deque(c for c in self.pending if c['end_ms'] >= through)
        for c in ready:
            f = self.flows.get(c['flow'])
            if f and f.get('burst') is c:
                f['burst'] = None
            if c['kind'] == 'small':
                background = c['replies'][:1] == [RULES['background_first_reply_bytes']]
                kind = 'background_pulse' if background else 'typing_candidate'
                self.counts[kind] += 1
                self.emit(dict(kind=kind,family=None,flow=c['flow'],packet=c['packet'],
                    start_ms=c['start_ms'],window_end_ms=c['end_ms'],emitted_ms=emitted_ms,
                    sizes=[41,*c['replies'][:1]],reply_delays_ms=c['reply_delays_ms'][:1],
                    evidence_marks=self.evidence_marks(c,1),
                    associated=c['associated'],
                    label='Background-like 41 → 47 exchange' if background else
                          'Possible typing · unpaired small write' if c['associated'] else
                          'Unpaired small write · app unconfirmed'),result)
                continue
            sizes = [c['anchor_bytes'], *(c['replies']+[0, 0])[:2]]
            # Preserve the original Apple template; WA uses the whole group.
            apple = max(abs(math.log((a+1)/(b+1))) for a,b in
                        zip(sizes,MODEL['prototypes']['message_B'])) <= MODEL['max_log_distance']
            whatsapp = (RULES['text_exchange_min_bytes'] <= sizes[0] <= RULES['text_exchange_max_bytes']
                        and sizes[1:] == RULES['whatsapp_reply_bytes'])
            kind = 'message_A' if whatsapp else 'message_B' if apple else 'unknown'
            self.scanned += 1
            row = dict(kind='candidate',family=kind,flow=c['flow'],packet=c['packet'],
                start_ms=c['start_ms'],window_end_ms=c['end_ms'],emitted_ms=emitted_ms,
                sizes=sizes,outgoing_segments=c['segments'],reply_delays_ms=c['reply_delays_ms'][:2],
                evidence_marks=self.evidence_marks(c,2),
                label=LABELS.get(kind,'No text-sized exchange match'),rule_revision=RULES['revision'])
            if kind != 'unknown':
                self.counts[kind] += 1
                if kind == 'message_A' and f:
                    f['wa_pattern'] = True
                self.emit(row,result)
            else:
                result.append(dict(row,experimental=True,verified_activity=False))
        self.watermark = max(self.watermark,through)

    @staticmethod
    def evidence_marks(c, replies):
        return [dict(packet=c['packet'],bytes=c['anchor_bytes'],direction='up',
                     unit='payload group' if c['segments']>1 else 'new payload',step=1)] + [
            dict(packet=packet,bytes=size,direction='down',unit='new payload',step=i+2)
            for i,(packet,size) in enumerate(zip(c['reply_packets'][:replies],c['replies'][:replies]))]

    def update(self, packets, end_ms, *, available=True, emitted_ms=None):
        result = []
        emitted_ms = end_ms if emitted_ms is None else emitted_ms
        if end_ms <= self.last:
            self.reset('Clock restarted'); self.last = end_ms; return result
        self.last = end_ms
        if not available:
            self.reset('Input gap · pending patterns withheld'); return result
        self.usable = True; self.reason = 'V2 exchange rules · no live learning'
        for p in packets:
            if not p.valid or not 0 <= p.time_ms-p.received_ms <= MAX_DELAY_MS or p.received_ms < self.watermark:
                self.reset('Late or invalid input · pending patterns withheld'); return result
            self.close_windows(p.received_ms,emitted_ms,result)
            if p.protocol != 'tcp': continue
            for key in list(self.flows):
                if p.time_ms-self.flows[key]['connection'].last_ms > 120000:
                    del self.flows[key]
                    self.pending = deque(c for c in self.pending if c['flow'] != key)
            f = self.flows.get(p.flow)
            opening = (p.direction,p.tcp_seq) if p.syn and not p.ack else None
            if f is None or opening is not None and opening != f['connection'].syn:
                if len(self.flows) >= 512:
                    self.reset('Connection bound reached'); return result
                self.pending = deque(c for c in self.pending if c['flow'] != p.flow)
                f = self.flows[p.flow] = dict(connection=Connection(p.time_ms,syn=opening),wa_pattern=False,burst=None)
            conn = f['connection']; conn.last_ms = p.time_ms
            n = conn.new_bytes(p) if p.payload and not p.rst else 0
            if conn.ambiguous:
                self.pending = deque(c for c in self.pending if c['flow'] != p.flow)
                f['burst'] = None
                continue
            if n:
                if p.direction == 'down':
                    f['burst'] = None
                    for c in self.pending:
                        if c['flow'] == p.flow and p.received_ms <= c['end_ms'] and len(c['replies']) < 2:
                            c['replies'].append(n)
                            c['reply_packets'].append(p.seq)
                            c['reply_delays_ms'].append(p.received_ms-c['start_ms'])
                else:
                    burst = f.get('burst')
                    if burst and 0 <= p.received_ms-burst['last_up_ms'] <= RULES['outgoing_group_gap_ms']:
                        burst['anchor_bytes'] += n; burst['segments'] += 1
                        burst['last_up_ms'] = p.received_ms
                        burst['end_ms'] = p.received_ms+RULES['reply_window_ms']
                    elif n >= RULES['text_exchange_min_bytes'] or n == RULES['small_write_bytes']:
                        if len(self.pending) >= 4096:
                            self.reset('Candidate bound reached'); return result
                        small = n == RULES['small_write_bytes']
                        c = dict(kind='small' if small else 'send',flow=p.flow,packet=p.seq,
                            start_ms=p.received_ms,anchor_bytes=n,replies=[],reply_packets=[],reply_delays_ms=[],
                            end_ms=p.received_ms+(RULES['background_reply_window_ms'] if small else RULES['reply_window_ms']),
                            last_up_ms=p.received_ms,segments=1,associated=f['wa_pattern'])
                        self.pending.append(c)
                        f['burst'] = None if small else c
                        if small: self.counts['raw_small_writes'] += 1
                    else:
                        f['burst'] = None
            if p.fin or p.rst:
                self.pending = deque(c for c in self.pending if c['flow'] != p.flow)
                self.flows.pop(p.flow,None)
        # Decoder allowance is necessary before closing on silence.
        self.close_windows(max(self.watermark,end_ms-MAX_DELAY_MS),emitted_ms,result)
        return result

    def snapshot(self, now_ms):
        return dict(schema=RULES['revision'],model_sha256=MODEL_SHA256,rule_sha256=RULE_SHA256,
            usable=self.usable and 0 <= now_ms-self.last < 1500,reason=self.reason,
            counts=dict(self.counts),scanned=self.scanned,resets=self.resets,
            events=deepcopy(list(self.events)),reply_window_ms=RULES['reply_window_ms'],
            background_reply_window_ms=RULES['background_reply_window_ms'],
            text_exchange_max_bytes=RULES['text_exchange_max_bytes'],
            typing_state_observed=False,sound_connected=False,training=False,
            timing='Receipt clock; reply checks plus decoder/handoff wait. Not phone taps or keystrokes.')
