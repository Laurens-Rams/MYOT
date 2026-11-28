"""Bounded encrypted-record metadata for chat clues; no content decryption.

Only an observed WA introduction enables record parsing. Midstream input keeps
the legacy, explicitly associated packet probe. A gap never becomes a boundary.
"""
from collections import deque
from .engine import MAX_DELAY_MS
from .transport import facts

POLICY = dict(revision='typing-record-variants-v4', reply_window_ms=300,
              small_record_bytes=[40, 41], background_reply_bytes=47,
              max_record_bytes=262144, max_flows=128, idle_ms=120000,
              reorder_ms=500, reorder_bytes=65536, reorder_packets=64)


def tcp_body(frame):
    f = facts(frame)
    if not f or 'tcp_seq' not in f:
        return None
    offset = 14; kind = int.from_bytes(frame[12:14], 'big')
    for _ in range(2):
        if kind not in (0x8100, 0x88a8): break
        kind = int.from_bytes(frame[offset+2:offset+4], 'big'); offset += 4
    if kind == 0x800:
        start = offset + (frame[offset] & 15)*4
    elif kind == 0x86dd:
        proto = frame[offset+6]; start = offset+40
        for _ in range(8):
            if proto not in (0, 43, 51, 60): break
            following = frame[start]
            start += (frame[start+1]+(2 if proto == 51 else 1))*(4 if proto == 51 else 8)
            proto = following
    else:
        return None
    start += (frame[start+12] >> 4)*4
    return frame[start:start+f['payload']]


class Direction:
    def __init__(self):
        self.next = None; self.header = bytearray(); self.left = 0
        self.size = 0; self.started = None; self.packet = None
        self.ordinal = 0
        self.waiting = []; self.wait_since = None
        self.reordered = self.duplicates = 0
        self.recent = b''; self.recent_start = 0

    def expired(self, now):
        return self.wait_since is not None and now-self.wait_since > POLICY['reorder_ms']

    def offer(self, packet, body):
        """Release only contiguous bytes; retain original packet provenance.

        Waiting is bounded in time, bytes and segments. Overlapping copies must
        agree. A duplicate never refreshes the oldest unresolved gap's timer.
        """
        if self.expired(packet.time_ms):
            raise ValueError('TCP gap exceeded reorder window; record alignment unavailable')
        seq = packet.tcp_seq + int(packet.syn)
        if self.next is None: self.next = seq
        seq += round((self.next-seq)/2**32)*2**32
        end = seq+len(body)
        overlaps = [(self.recent_start, self.recent)] + [(a,b) for a,b,_ in self.waiting]
        for a, b in overlaps:
            lo, hi = max(a,seq), min(a+len(b),end)
            if lo < hi and b[lo-a:hi-a] != body[lo-seq:hi-seq]:
                raise ValueError('Conflicting TCP retransmission; record alignment unavailable')
        if end <= self.next:
            self.duplicates += 1
            return []
        if any(a <= seq and end <= a+len(b) for a,b,_ in self.waiting):
            self.duplicates += 1
            return []
        if seq > self.next:
            if len(self.waiting) >= POLICY['reorder_packets'] or sum(len(b) for _,b,_ in self.waiting)+len(body) > POLICY['reorder_bytes']:
                raise ValueError('TCP reorder buffer bound; record alignment unavailable')
            self.waiting.append((seq,body,packet)); self.waiting.sort(key=lambda x:x[0])
            if self.wait_since is None: self.wait_since = packet.time_ms
            return []
        pieces = [(seq,body,packet)]; ready = []
        while pieces:
            a,b,p = pieces.pop(0)
            skip = self.next-a
            if skip < len(b):
                b = b[skip:]; self.next += len(b)
                self.recent = (self.recent+b)[-4096:]
                self.recent_start = self.next-len(self.recent)
                ready.append((p,b))
            while self.waiting and self.waiting[0][0] <= self.next:
                pieces.append(self.waiting.pop(0)); self.reordered += 1
        if not self.waiting: self.wait_since = None
        return ready

    def frames(self, body, packet):
        result = []; pos = 0
        while pos < len(body):
            if not self.header and not self.left:
                self.started = packet.received_ms; self.completed = packet.received_ms; self.packet = packet.seq
            if len(self.header) < 3:
                n = min(3-len(self.header), len(body)-pos)
                self.header.extend(body[pos:pos+n]); pos += n
                if len(self.header) < 3: break
                self.size = int.from_bytes(self.header, 'big')+3
                if not 3 < self.size <= POLICY['max_record_bytes']+3:
                    raise ValueError('Record length outside supported bound')
                self.left = self.size-3
            self.started = min(self.started, packet.received_ms)
            self.completed = max(self.completed, packet.received_ms)
            n = min(self.left, len(body)-pos); pos += n; self.left -= n
            if not self.left:
                self.ordinal += 1
                result.append(dict(direction=packet.direction, bytes=self.size,
                    start_ms=self.started, complete_ms=self.completed, packet=self.packet, record_index=self.ordinal))
                self.header.clear()
        return result


class TypingEvidence:
    def __init__(self):
        self.flows = {}; self.pending = deque(); self.watermark = -1
        self.records = deque(maxlen=80); self.reason = 'Waiting for connection evidence'
        self.counters = dict(records=0, aligned_flows=0, gaps=0)
        self.last_gap = None

    def reset(self):
        self.flows.clear(); self.pending.clear(); self.records.clear(); self.watermark = -1
        self.reason = 'Input reset; waiting for connection evidence'
        self.last_gap = None

    def controls(self, flow):
        # A recognized but broken stream must not fall back to packet guesses.
        return bool(self.flows.get(flow, {}).get('recognized'))

    def close(self, through, emitted_ms):
        out = []
        kept = deque()
        for c in self.pending:
            f = self.flows.get(c['flow'])
            if not f or f['broken']: continue
            if c['end_ms'] >= through or f.get('waiting'):
                kept.append(c); continue
            background = c['reply'] == POLICY['background_reply_bytes']
            out.append(dict(kind='background_pulse' if background else 'typing_candidate',
                family=None, flow=c['flow'], packet=c['packet'], start_ms=c['start_ms'],
                emitted_ms=emitted_ms, sizes=[c['bytes']]+([c['reply']] if c['reply'] is not None else []),
                evidence_marks=[dict(packet=c['packet'],bytes=c['bytes'],direction='up',unit='encrypted record',step=1)]
                    +([dict(packet=c['reply_packet'],bytes=c['reply'],direction='down',unit='encrypted record',step=2)] if c.get('reply_packet') is not None else []),
                associated=True, association_source='observed_wa_introduction',
                record_index=c['record_index'],
                evidence_source='encrypted_record', reply_window_ms=POLICY['reply_window_ms']))
        self.pending = kept
        self.watermark = max(self.watermark, through)
        return out

    def update(self, packets, end_ms, emitted_ms):
        out = []
        for p in packets:
            self.expire(p.time_ms)
            out += self.close(p.received_ms, emitted_ms)
            if p.protocol != 'tcp': continue
            for key in list(self.flows):
                if p.time_ms-self.flows[key]['last'] > POLICY['idle_ms']:
                    del self.flows[key]
            f = self.flows.get(p.flow)
            opening = (p.direction, p.tcp_seq) if p.syn and not p.ack else None
            if f is None or opening is not None and opening != f['syn']:
                if len(self.flows) >= POLICY['max_flows']:
                    self.reason = 'Connection bound; record reader unavailable'; continue
                self.pending = deque(x for x in self.pending if x['flow'] != p.flow)
                f = self.flows[p.flow] = dict(last=p.time_ms, syn=opening,
                    sides={'up':Direction(), 'down':Direction()}, intro=bytearray(),
                    recognized=False, broken=False, rejected=False, down_seen=False,
                    waiting=False, replies=deque(maxlen=32))
            f['last'] = p.time_ms
            if p.fin or p.rst:
                self.pending = deque(x for x in self.pending if x['flow'] != p.flow)
                self.flows.pop(p.flow, None); continue
            if p.syn and f['sides'][p.direction].next is None:
                f['sides'][p.direction].next = p.tcp_seq+1
            if not p.payload or f['broken'] or f['rejected']: continue
            body = tcp_body(getattr(p, 'evidence_frame', b''))
            if body is None or len(body) != p.payload: continue
            try:
                recovering = bool(f['sides'][p.direction].waiting)
                pieces = f['sides'][p.direction].offer(p, body)
                f['waiting'] = any(side.waiting for side in f['sides'].values())
                for original, part in pieces:
                    out += self.consume(f, original, part, emitted_ms, recovering)
                self.reason = 'Reading encrypted record boundaries; contents unknown'
            except ValueError as error:
                self.break_flow(p.flow, f, str(error), p.time_ms)
            if not f['broken'] and recovering:
                out += self.close(p.received_ms, emitted_ms)
        self.expire(end_ms)
        out += self.close(max(self.watermark, end_ms-MAX_DELAY_MS), emitted_ms)
        return [e for e in out if (f := self.flows.get(e['flow'])) and not f['broken'] and not f.get('waiting')]

    def consume(self, f, p, body, emitted_ms, recovering=False):
        out = []
        if not f['recognized']:
            if p.direction == 'down':
                f['down_seen'] = True; return []
            f['intro'].extend(body)
            intro = f['intro']
            if len(intro) < 4: return []
            offset = 0
            if intro[:4] == b'ED\x00\x01':
                if len(intro) < 7: return []
                routing = int.from_bytes(intro[4:7], 'big')
                if routing > 1024: raise ValueError('Routing introduction too large')
                offset = 7+routing
                if len(intro) < offset+4: return []
            if intro[offset:offset+2] != b'WA' or intro[offset+2] != 6:
                f['rejected'] = True; f['intro'].clear(); return []
            # A missed server prefix prevents safe reply filtering.
            if f['down_seen']: raise ValueError('Server stream began before observed introduction')
            body = bytes(intro[offset+4:]); intro.clear(); f['recognized'] = True
            self.counters['aligned_flows'] += 1
        records = f['sides'][p.direction].frames(body, p)
        for r in records:
            r.update(flow=p.flow, emitted_ms=emitted_ms,
                     evidence_source='encrypted_record', kind='control_record')
            self.counters['records'] += 1
            if r['bytes'] <= 256:
                self.records.append(r); out.append(dict(r))
            if p.direction == 'down':
                f['replies'].append(r)
                for c in self.pending:
                    # A reply can begin in time but finish after a reordered
                    # fragment arrives. Decide only after complete reassembly,
                    # using its observed start, never an unrelated earlier reply.
                    if c['flow'] == p.flow and c['start_ms'] <= r['start_ms'] <= c['end_ms'] and c['reply'] is None:
                        c['reply'] = r['bytes']
                        c['reply_packet'] = r['packet']
            elif r['bytes'] in POLICY['small_record_bytes']:
                if len(self.pending) >= 512: raise ValueError('Pending record bound')
                reply=next((q for q in f['replies'] if r['start_ms'] <= q['start_ms'] <= r['complete_ms']+POLICY['reply_window_ms']), None) if recovering else None
                self.pending.append(dict(flow=p.flow, packet=r['packet'], bytes=r['bytes'],
                    record_index=r['record_index'], start_ms=r['start_ms'],
                    end_ms=r['complete_ms']+POLICY['reply_window_ms'], reply=reply['bytes'] if reply else None,reply_packet=reply['packet'] if reply else None))
        return out

    def break_flow(self, key, f, reason, now):
        f['broken'] = True; f['waiting'] = False; f['intro'].clear()
        self.pending = deque(x for x in self.pending if x['flow'] != key)
        self.last_gap = dict(flow=key, at_ms=now, reason=reason,
            directions={d:dict(expected=s.next, buffered_segments=len(s.waiting),
                buffered_bytes=sum(len(b) for _,b,_ in s.waiting)) for d,s in f['sides'].items()})
        for side in f['sides'].values():
            side.waiting.clear(); side.wait_since = None; side.recent = b''
        self.counters['gaps'] += 1; self.reason = reason

    def expire(self, now):
        for key,f in self.flows.items():
            if not f['broken'] and any(s.expired(now) for s in f['sides'].values()):
                self.break_flow(key, f, 'TCP gap exceeded reorder window; record alignment unavailable', now)

    def snapshot(self):
        return dict(policy=dict(POLICY), reason=self.reason, counts=dict(self.counters),
            aligned_connections=sum(f['recognized'] and not f['broken'] and not f.get('waiting') for f in self.flows.values()),
            broken_connections=sum(f['recognized'] and f['broken'] for f in self.flows.values()),
            records=list(self.records), pending=len(self.pending), contents_observed=False,
            reordering_connections=sum(bool(f.get('waiting')) for f in self.flows.values()),
            reordered_segments=sum(s.reordered for f in self.flows.values() for s in f['sides'].values()),
            duplicate_segments=sum(s.duplicates for f in self.flows.values() for s in f['sides'].values()),
            last_gap=self.last_gap)
