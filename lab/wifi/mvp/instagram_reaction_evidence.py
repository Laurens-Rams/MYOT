"""Experimental social exchange, frozen from the 16 November Like examples.

This is not a verified Like/Unlike detector. Kept separate from the DM reader;
Airfield may opt into a reaction accent. No labels, content or screen state.
"""
from collections import deque
from copy import deepcopy
from math import isfinite
from .engine import MAX_DELAY_MS
from .quic_identity import IdentityMemory

POLICY = dict(revision='like-exchange-candidate-20261116-v1',
    gateway='gateway.instagram.com', api='i.instagram.com',
    minimum_flow_age_ms=1000, group_gap_ms=100, group_packet_min_bytes=100,
    gateway_group_bytes=[2600, 2900], api_group_bytes=[1900, 2300],
    gateway_to_api_ms=[0, 1200], api_reply_ms=[0, 1000], minimum_reply_bytes=900,
    flow_idle_ms=120000, maximum_flows=256, maximum_groups=512,
    maximum_replies=512, independent_accuracy_established=False)


def within(value, bounds):
    return bounds[0] <= value <= bounds[1]


class InstagramReactionEvidence:
    def __init__(self):
        self.sequence = self.resets = 0
        self.last = -1
        self.reset('Waiting for named Instagram connections', initial=True)

    def reset(self, reason='Input gap · reaction accent withheld', *, initial=False):
        self.flows = {}
        self.groups, self.replies = deque(), deque()
        self.events = deque(maxlen=60)
        self.identity = IdentityMemory()
        self.last_seq = self.last_receipt = -1
        self.usable = False
        self.reason = reason
        if not initial:
            self.resets += 1

    def drop(self, flow):
        self.flows.pop(flow, None)
        self.groups = deque(g for g in self.groups if g['flow'] != flow)
        self.replies = deque(r for r in self.replies if r['flow'] != flow)

    def close(self, f):
        if f['group'] is not None:
            self.groups.append(f['group'])
            f['group'] = None
        if len(self.groups) > POLICY['maximum_groups']:
            raise ValueError('Group capacity')

    def update(self, packets, end_ms, emitted_ms=None):
        emitted_ms = end_ms if emitted_ms is None else emitted_ms
        if not isfinite(end_ms) or not isfinite(emitted_ms) or end_ms <= self.last:
            self.reset('Clock reset · reaction accent withheld')
            self.last = end_ms
            return
        self.last = end_ms
        try:
            self._update(packets, end_ms, emitted_ms)
        except (ValueError, TypeError, KeyError):
            self.reset('Ambiguous or unavailable input · reaction accent withheld')

    def _update(self, packets, end_ms, emitted_ms):
        self.events = deque((e for e in self.events if emitted_ms-e['emitted_ms'] <= 60000), maxlen=60)
        for p in packets:
            if (not p.valid or not isfinite(p.time_ms) or not isfinite(p.received_ms)
                    or not 0 <= p.time_ms-p.received_ms <= MAX_DELAY_MS
                    or p.time_ms >= end_ms or p.seq <= self.last_seq
                    or p.received_ms < self.last_receipt):
                raise ValueError('Invalid, late or reordered input')
            self.last_seq, self.last_receipt = p.seq, p.received_ms
            if p.protocol != 'udp':
                continue
            t = p.received_ms
            for key, f in list(self.flows.items()):
                if t-f['last'] > POLICY['flow_idle_ms']:
                    self.drop(key)
            fields = getattr(p, 'quic_fields', ())
            if fields and fields[0]:
                _, generation = self.identity.observe(p)
                lease = self.identity.leases.get(p.flow)
                if generation or (lease and lease.ambiguous):
                    self.drop(p.flow)
            if p.flow not in self.flows:
                if len(self.flows) >= POLICY['maximum_flows']:
                    raise ValueError('Connection capacity')
                self.flows[p.flow] = dict(first=t, last=t, name=None, blocked=False, group=None)
            f = self.flows[p.flow]
            f['last'] = t
            for name, outer in p.names:
                name = str(name).lower().rstrip('.')
                if outer or name not in (POLICY['gateway'], POLICY['api']) or f['name'] not in (None, name):
                    f['blocked'] = True
                else:
                    f['name'] = name
            if f['blocked']:
                self.drop(p.flow)
                f['group'] = None
                self.flows[p.flow] = f  # Contradiction survives until replacement/expiry.
                continue
            # Handshake traffic establishes a name, never an action group/reply.
            if fields and '1' in fields[0].split('|'):
                continue
            if p.direction == 'up' and p.payload > POLICY['group_packet_min_bytes']:
                if f['group'] and t-f['group']['end_ms'] > POLICY['group_gap_ms']:
                    self.close(f)
                if f['group'] is None:
                    f['group'] = dict(flow=p.flow, name=f['name'], start_ms=t, end_ms=t,
                        age_ms=t-f['first'], bytes=0, first_packet=p.seq)
                f['group']['end_ms'] = t
                f['group']['bytes'] += p.payload
            if f['name'] == POLICY['api'] and p.direction == 'down' and p.payload >= POLICY['minimum_reply_bytes']:
                self.replies.append(dict(flow=p.flow, t=t, bytes=p.payload, packet=p.seq))
                if len(self.replies) > POLICY['maximum_replies']:
                    raise ValueError('Reply capacity')
        # A later decoder packet may still extend a group: close only behind
        # the same conservative receipt-time watermark as the existing readers.
        safe = end_ms-MAX_DELAY_MS
        for key, f in list(self.flows.items()):
            if f['group'] and safe-f['group']['end_ms'] > POLICY['group_gap_ms']:
                self.close(f)
            if end_ms-f['last'] > POLICY['flow_idle_ms']:
                self.drop(key)
        self.identity.prune(end_ms)
        gateways = [g for g in self.groups if g['name'] == POLICY['gateway']
            and g['age_ms'] >= POLICY['minimum_flow_age_ms']
            and within(g['bytes'], POLICY['gateway_group_bytes'])]
        for api in self.groups:
            if (api.get('cued') or api['name'] != POLICY['api']
                    or api['age_ms'] < POLICY['minimum_flow_age_ms']
                    or not within(api['bytes'], POLICY['api_group_bytes'])
                    or safe-api['end_ms'] <= POLICY['group_gap_ms']):
                continue
            before = [g for g in gateways if within(api['start_ms']-g['end_ms'], POLICY['gateway_to_api_ms'])]
            replies = [r for r in self.replies if r['flow'] == api['flow']
                and within(r['t']-api['end_ms'], POLICY['api_reply_ms'])]
            if len(before) != 1 or not replies:
                continue
            gateway, reply = before[0], replies[0]
            api['cued'] = True
            self.sequence += 1
            self.events.append(dict(id=self.sequence, kind='reaction_candidate',
                start_ms=gateway['start_ms'], emitted_ms=emitted_ms,
                gateway_bytes=gateway['bytes'], api_bytes=api['bytes'], reply_bytes=reply['bytes'],
                gateway_packet=gateway['first_packet'], api_packet=api['first_packet'], packet=reply['packet'],
                experimental=True, verified_activity=False))
        # Retain the preceding group until every possible following API reply
        # has either arrived or expired. Memory is also bounded above.
        self.groups = deque(g for g in self.groups if safe-g['end_ms'] <= 3500)
        self.replies = deque(r for r in self.replies if safe-r['t'] <= 2500)
        self.usable = True
        self.reason = 'Experimental social exchange · Like is not verified'

    def snapshot(self, now_ms):
        return dict(schema=POLICY['revision'], usable=self.usable and 0 <= now_ms-self.last < 1500,
            reason=self.reason, sequence=self.sequence, resets=self.resets,
            events=deepcopy(list(self.events)), policy=dict(POLICY),
            experimental=True, independent_accuracy_established=False, exact_action_observed=False)
