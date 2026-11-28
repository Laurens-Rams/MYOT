"""Experimental Instagram DM-like exchanges from marked router observations.

Preserves the original 4 November size/order branch and its V2 named variation.
V4 retains per-connection associations during handovers and exposes ambiguous
chat exchanges separately. The named gateway supports a generic exchange before
a recognised typing pattern. Repeated replies share one outgoing-group cue.
No labels, IP lists, foreground claims, contents or instrument events.
Receipt time defines patterns; a conservative decoder watermark prevents
future/late reply leakage. Neither branch establishes independent accuracy.
"""
from collections import deque
from copy import deepcopy
from math import isfinite
from .engine import MAX_DELAY_MS
from ..app_evidence import service_group
from .service_identity import conflicts_with
from .quic_identity import IdentityMemory

POLICY = dict(revision='instagram-dm-clues-v4', typing_up_bytes=260,
              robustness_revision='connection-boundaries-v1',
              typing_down_bytes=[80, 240], typing_window_ms=600,
              named_typing_down_variants=[[48, 48, 240]],
              typing_gateway='test-gateway.instagram.com',
              gateway_typing_down_bytes=[48, 48, 464, 240],
              incoming_min_bytes=900, bundle_packet_min_exclusive=100,
              bundle_gap_ms=100, bundle_min_bytes=1800, order_window_ms=1000,
              association_age_ms=1000, flow_idle_ms=120000,
              maximum_flows=256, maximum_bundles=512, maximum_pending=32,
              development_only=True, independent_accuracy_established=False)


class InstagramDMEvidence:
    def __init__(self):
        self.sequence = self.resets = 0
        self.counts = dict(typing=0, send=0, receive=0, unknown=0, exchange=0)
        self.last = -1
        self.reset('Waiting for fresh Instagram DM evidence', initial=True)

    def reset(self, reason='Input gap · Instagram DM clues withheld', *, initial=False):
        self.flows = {}; self.bundles = deque(); self.pending = deque()
        self.events = deque(maxlen=60)
        self.a = self.b = None
        self.bindings = {}
        self.typing_flows = set()
        self.typing_confirmed = False
        self.identity = IdentityMemory()
        self.last_seq = -1; self.last_receipt = -1
        self.usable = False; self.reason = reason
        if not initial:
            self.resets += 1

    def emit(self, kind, start, emitted, **extra):
        self.sequence += 1; self.counts[kind] += 1
        row = dict(id=self.sequence, kind=kind, start_ms=start,
                   emitted_ms=emitted, experimental=True, verified_activity=False,
                   service_inferred=True, sound_connected=False, **extra)
        self.events.append(row)

    def finish_bundle(self, f):
        if f['bundle'] is not None:
            self.bundles.append(f['bundle']); f['bundle'] = None
            if len(self.bundles) > POLICY['maximum_bundles']:
                raise ValueError('Instagram DM burst history exceeded its bound')

    def drop_flow(self, key):
        """Discard unfinished evidence, not past events, at a connection boundary."""
        self.flows.pop(key, None)
        self.bindings = {a:b for a,b in self.bindings.items() if key not in (a,b)}
        self.typing_flows.discard(key)
        self.pending = deque(q for q in self.pending if q['flow'] != key)
        self.bundles = deque(u for u in self.bundles if u['flow'] != key)
        if self.a == key:
            self.a = None
        self.b = self.bindings.get(self.a)
        self.typing_confirmed = bool(self.typing_flows)

    def update(self, packets, end_ms, emitted_ms=None):
        emitted_ms = end_ms if emitted_ms is None else emitted_ms
        if not isfinite(end_ms) or not isfinite(emitted_ms) or end_ms <= self.last:
            self.reset('Clock reset · Instagram DM clues withheld'); self.last = end_ms; return
        self.last = end_ms
        try:
            self._update(packets, end_ms, emitted_ms)
        except (ValueError, TypeError, KeyError):
            self.reset('Input ambiguity or capacity limit · Instagram DM clues withheld')

    def _update(self, packets, end_ms, emitted_ms):
        # Health resets and parent decoder generations also call reset().
        self.events=deque((e for e in self.events if emitted_ms-e['emitted_ms']<=60000),maxlen=60)
        for p in packets:
            if (not p.valid or not isfinite(p.received_ms) or not isfinite(p.time_ms)
                    or not 0 <= p.time_ms-p.received_ms <= MAX_DELAY_MS
                    or p.time_ms >= end_ms or p.seq <= self.last_seq
                    or p.received_ms < self.last_receipt):
                raise ValueError('Invalid, late or out-of-order packet')
            self.last_seq = p.seq; self.last_receipt = p.received_ms
            if p.protocol != 'udp':
                continue
            t = p.received_ms
            # Expire before consuming a new packet; updating last first would
            # allow a reused UDP tuple to retain an old chat association.
            for key, old in list(self.flows.items()):
                if t-old['last'] > POLICY['flow_idle_ms']:
                    self.drop_flow(key)
            fields = getattr(p, 'quic_fields', ())
            if fields and fields[0]:
                _, generation = self.identity.observe(p)
                lease = self.identity.leases.get(p.flow)
                if generation or (lease and lease.ambiguous):
                    self.drop_flow(p.flow)
            if p.flow not in self.flows:
                if len(self.flows) >= POLICY['maximum_flows']:
                    raise ValueError('Connection bound')
                self.flows[p.flow] = dict(first=t, last=t, typing=[], bundle=None,
                                          named_instagram=False, named_dm_gateway=False, foreign_service=False)
            f = self.flows[p.flow]; f['last'] = t
            # An observed connection name can admit the newly observed reply
            # variant. DNS, later names and the selected app never backfill it.
            f['named_instagram'] |= any(service_group(name,possible_outer_name=outer)=='instagram_endpoints'
                                        for name,outer in p.names)
            f['foreign_service'] |= conflicts_with(p.names, 'Instagram')
            if f['foreign_service']:
                self.drop_flow(p.flow)
                f['typing'], f['bundle'] = [], None
                self.flows[p.flow] = f  # Retain the contradiction until replacement/expiry.
                continue
            if not f['named_dm_gateway']:
                f['named_dm_gateway'] = any(
                    not outer and isinstance(name, str) and name.lower().rstrip('.') == POLICY['typing_gateway']
                    for name, outer in p.names)
            if self.a is None and f['named_dm_gateway'] and not f['foreign_service']:
                # An exposed chat gateway can support a generic exchange even
                # on a phone whose typing sizes have never been calibrated.
                self.a = p.flow
            if fields and fields[0] and '1' in fields[0].split('|'):
                continue  # A QUIC handshake is not a typing/message payload group.
            f['typing'] = [q for q in f['typing'] if t-q['start'] <= POLICY['typing_window_ms']]
            if p.direction == 'up' and p.payload == POLICY['typing_up_bytes']:
                if len(f['typing']) >= 16:
                    raise ValueError('Typing candidate bound')
                variants=[POLICY['typing_down_bytes']]
                if f['named_instagram']:
                    variants=variants+POLICY['named_typing_down_variants']
                if f['named_dm_gateway']:
                    variants=variants+[POLICY['gateway_typing_down_bytes']]
                f['typing'].append(dict(start=t, packet=p.seq, replies=[],reply_packets=[],variants=variants))
            elif p.direction == 'down':
                keep = []
                for q in f['typing']:
                    q['replies'].append(p.payload)
                    q['reply_packets'].append(p.seq)
                    if q['replies'] in q['variants']:
                        if self.a != p.flow:
                            self.a = p.flow
                            self.b = self.bindings.get(p.flow)
                        self.typing_flows.add(p.flow)
                        self.typing_confirmed = True
                        self.emit('typing', q['start'], emitted_ms,
                                  packet=q['packet'], reply_packet=p.seq,
                                  response_ms=t-q['start'],reply_sizes=list(q['replies']),
                                  evidence=dict(rule=POLICY['revision'],unit='packet payload',
                                      sizes=[POLICY['typing_up_bytes'],*q['replies']],
                                      packet_ids=[q['packet'],*q['reply_packets']],
                                      marks=[dict(packet=pid,bytes=n,direction='up' if i==0 else 'down',unit='packet payload',step=i+1)
                                          for i,(pid,n) in enumerate(zip([q['packet'],*q['reply_packets']],[POLICY['typing_up_bytes'],*q['replies']]))],
                                      relationship='Request followed by characteristic replies'),
                                  association_source='observed_instagram_connection' if f['named_instagram'] else 'original_exchange_pattern')
                    elif any(q['replies'] == wanted[:len(q['replies'])] for wanted in q['variants']):
                        keep.append(q)
                f['typing'] = keep
            if p.direction == 'up' and p.payload > POLICY['bundle_packet_min_exclusive']:
                u = f['bundle']
                if u is not None and t-u['end_ms'] > POLICY['bundle_gap_ms']:
                    self.finish_bundle(f); u = None
                if u is None:
                    u = f['bundle'] = dict(flow=p.flow, start_ms=t, end_ms=t,
                        bytes=0, packets=0, first_packet=p.seq, age_ms=t-f['first'])
                u['end_ms'] = t; u['bytes'] += p.payload; u['packets'] += 1
            if (p.flow in self.typing_flows or f['named_dm_gateway']) and p.direction == 'down' and p.payload >= POLICY['incoming_min_bytes']:
                if len(self.pending) >= POLICY['maximum_pending']:
                    raise ValueError('Message candidate bound')
                self.pending.append(dict(t=t, packet=p.seq, bytes=p.payload,flow=p.flow,
                                         typing_confirmed=p.flow in self.typing_flows))
        safe_through = end_ms-MAX_DELAY_MS
        for key, f in list(self.flows.items()):
            if f['bundle'] is not None and safe_through-f['bundle']['end_ms'] > POLICY['bundle_gap_ms']:
                self.finish_bundle(f)
            if end_ms-f['last'] > POLICY['flow_idle_ms']:
                self.drop_flow(key)
        self.identity.prune(end_ms)
        # Keep enough recent bundles for every pending decision. Never silently
        # evict a still-relevant bundle or treat a capacity overflow as quiet.
        cutoff = min((q['t'] for q in self.pending), default=safe_through)-POLICY['order_window_ms']-POLICY['bundle_gap_ms']
        self.bundles = deque(u for u in self.bundles if u['end_ms'] >= cutoff)
        while self.pending and safe_through > self.pending[0]['t']+POLICY['order_window_ms']+POLICY['bundle_gap_ms']:
            q = self.pending.popleft(); t = q['t']; window = POLICY['order_window_ms']
            anchor=q['flow'];binding=self.bindings.get(anchor)
            nearby = [u for u in self.bundles if u['flow'] != anchor and u['flow'] not in self.typing_flows and u['bytes'] >= POLICY['bundle_min_bytes']
                and not self.flows.get(u['flow'],{}).get('foreign_service')
                and ((0 <= t-u['end_ms'] <= window and t-u['start_ms'] <= window)
                     or (0 < u['start_ms']-t <= window and u['end_ms'] <= t+window))]
            if binding is None:
                choices = {u['flow'] for u in nearby if u['end_ms'] <= t and u['age_ms'] >= POLICY['association_age_ms']}
                if len(choices) == 1:
                    binding = self.bindings[anchor] = next(iter(choices))
            before = [u for u in nearby if u['flow'] == binding and u['end_ms'] <= t]
            after = [u for u in nearby if u['flow'] == binding and u['start_ms'] > t]
            kind = 'send' if before and not after else 'receive' if after and not before else None
            if kind and q['typing_confirmed']:
                u = max(before,key=lambda x:x['start_ms']) if before else min(after,key=lambda x:x['start_ms'])
                # Multiple server packets can share one acknowledgement group.
                # Neither Send nor Received should replay that group as several
                # messages. Separate later groups can still produce new cues.
                if u.get('message_cued'):
                    continue
                u['message_cued'] = True
                self.emit(kind, t, emitted_ms, packet=q['packet'], incoming_bytes=q['bytes'],
                          outgoing_bytes=u['bytes'], outgoing_packet=u['first_packet'],
                          outgoing_minus_incoming_ms=u['start_ms']-t,
                          evidence=dict(rule=POLICY['revision'],unit='payload group',
                              outgoing_bytes=u['bytes'],incoming_bytes=q['bytes'],
                              relationship='Outgoing group before reply' if kind=='send' else 'Incoming group before outgoing response'))
            else:
                self.counts['unknown'] += 1
                # Preserve the positive chat-connection evidence even when the
                # second connection or direction is ambiguous. Never choose an
                # arbitrary flow, and never relabel this event as Send/Received.
                if nearby and not any(u.get('exchange_cued') for u in nearby):
                    for u in nearby:u['exchange_cued']=True
                    self.emit('exchange',t,emitted_ms,packet=q['packet'],incoming_bytes=q['bytes'],
                        candidate_connections=len({u['flow'] for u in nearby}),direction=None,
                        reason=('Chat traffic overlaps other connection activity; message direction is unclear.'
                            if q['typing_confirmed'] else
                            'Exchange on an observed Instagram chat gateway; this phone’s action pattern is unconfirmed.'))
        self.usable = True
        self.b=self.bindings.get(self.a)
        self.reason = ('Recent traffic patterns · experimental' if self.b else
                       'Waiting for a send to identify the second connection' if self.a else
                       'Waiting for a typing exchange to identify the connection')

    def snapshot(self, now_ms):
        return dict(schema=POLICY['revision'], usable=self.usable and 0 <= now_ms-self.last < 1500,
                    reason=self.reason, events=deepcopy(list(self.events)), sequence=self.sequence,
                    resets=self.resets, counts=dict(self.counts), typing_associated=self.typing_confirmed,
                    chat_connection_associated=self.a is not None,
                    message_associated=self.b is not None, policy=dict(POLICY),
                    experimental=True, independent_accuracy_established=False,
                    contents_observed=False, exact_typing_state_observed=False,
                    foreground_observed=False, sound_connected=False)
