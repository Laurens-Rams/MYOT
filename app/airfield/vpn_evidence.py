"""Bounded tunnel-header observations. No decryption or provider/IP guesses.

WireGuard: documented message layout, stable receiver and advancing counters.
IPsec NAT-T: stable nonzero SPI and advancing ESP counters in both directions.
This detects visible protocols, not every VPN, its provider, or tunnel contents.
"""
from collections import OrderedDict, deque
import math
import secrets


class VpnEvidence:
    def __init__(self):
        self.epoch = secrets.token_hex(8)
        self.flows = OrderedDict()
        self.events = deque(maxlen=64)
        self.sequence = 0
        self.last = -math.inf
        self.protocol = None

    def observe(self, w, body, direction, t):
        if w.proto != 17 or not math.isfinite(t):
            return
        protocol = None
        if len(body) >= 32 and body[:4] == b'\x04\0\0\0':
            protocol = 'WireGuard'
            receiver = body[4:8]
            counter = int.from_bytes(body[8:16], 'little')
            payload = len(body) - 32  # excludes empty keepalives
        elif 4500 in (w.sport, w.dport) and len(body) >= 32 and body[:4] != b'\0'*4:
            protocol = 'IPsec'
            receiver = body[:4]
            counter = int.from_bytes(body[4:8], 'big')
            payload = len(body) - 8
            if not counter:
                return
        if not protocol:
            return
        # Canonical local/remote endpoints, isolated per phone by the caller.
        key = (protocol, w.src, w.sport, w.dst, w.dport) if direction == 'up' else (protocol, w.dst, w.dport, w.src, w.sport)
        flow = self.flows.get(key)
        if not flow or not 0 <= t-flow['last'] <= 30000:
            flow = {'last':t, 'directions':{}}
            self.flows[key] = flow
        self.flows.move_to_end(key)
        if len(self.flows) > 64:
            self.flows.popitem(last=False)
        previous = flow['directions'].get(direction)
        if previous and previous['receiver'] == receiver:
            # Replays, reordered data and duplicate capture cannot renew a label
            # or play another note. Large jumps restart corroboration.
            delta = counter-previous['counter']
            if delta <= 0:
                return
            count = previous['count']+1 if delta < 65536 and t-previous['at'] <= 30000 else 1
        else:
            count = 1
        flow['last'] = t
        flow['directions'][direction] = {'receiver':receiver, 'counter':counter, 'count':count, 'at':t}
        if not all(flow['directions'].get(d, {}).get('count', 0) >= 3 and
                   0 <= t-flow['directions'][d]['at'] <= 30000 for d in ('up', 'down')):
            return
        if payload <= 0:
            return
        self.last, self.protocol = t, protocol
        # One immediate event per 60 ms burst. No delayed queue or raw payload.
        if self.events and int(self.events[-1]['t']/60) == int(t/60):
            event = self.events[-1]
            event['bytes'] = min(4_000_000, event['bytes']+payload)
        else:
            self.sequence += 1
            self.events.append({'id':self.sequence, 't':t, 'bytes':payload})

    def snapshot(self, now):
        active = math.isfinite(now) and 0 <= now-self.last <= 3000
        return {'schema':'vpn-evidence-v1', 'epoch':self.epoch, 'state':'detected' if active else 'not_observed',
                'protocol':self.protocol if active else None,
                'last_seen_ms':self.last if active else None, 'hold_ms':3000,
                'basis':'Matched tunnel headers and advancing counters in both directions' if active else None,
                'events':[dict(e) for e in self.events if active and 0 <= now-e['t'] <= 1000]}
