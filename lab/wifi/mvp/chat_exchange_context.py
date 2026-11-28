"""Device-independent, descriptive send-like exchanges on identified WA flows.

The byte ratio and reply order are a hypothesis, not a validated action model.
This path emits a separate candidate kind and cannot supply character estimates.
Names or a previously parsed introduction must precede the candidate. Selected
app, phone model, DNS guesses, labels and future names are never inputs.
"""
from ..app_evidence import service_group
from .service_identity import conflicts_with

POLICY = dict(revision='contextual-chat-exchange-v1', min_outgoing=128,
              max_outgoing=2048, min_reply=32, max_reply=128,
              outgoing_reply_ratio=2, max_reply_ratio=4, reply_window_ms=600,
              idle_ms=120000, max_flows=512, independent_accuracy_established=False)


class ChatExchangeContext:
    def __init__(self):
        self.flows = {}

    def observe(self, packets, framed_flows, end_ms):
        self.flows = {key:f for key,f in self.flows.items() if end_ms-f['last'] <= POLICY['idle_ms']}
        for p in packets:
            if p.protocol != 'tcp':
                continue
            opening = (p.direction,p.tcp_seq) if p.syn and not p.ack else None
            f = self.flows.get(p.flow)
            if f is None or opening is not None and opening != f['syn']:
                if p.flow not in self.flows and len(self.flows) >= POLICY['max_flows']:
                    continue
                f = self.flows[p.flow] = dict(syn=opening,last=p.time_ms,proof=None,at=None,conflict=False)
            f['last'] = p.time_ms
            if p.fin or p.rst:
                self.flows.pop(p.flow,None)
                continue
            f['conflict'] |= conflicts_with(p.names, 'WhatsApp')
            for name,outer in p.names:
                group = service_group(name,possible_outer_name=outer)
                if outer or group in ('instagram_endpoints','maps_endpoints','youtube_endpoints'):
                    f['conflict'] = True
                elif group == 'whatsapp_endpoints' and not f['proof']:
                    f['proof'],f['at'] = 'observed_whatsapp_connection',p.time_ms
        for key,record in framed_flows.items():
            f = self.flows.get(key)
            if f and record['recognized'] and not record.get('broken') and not f['proof']:
                # The parser has just completed this batch. Use availability
                # time conservatively, not a retrospectively guessed intro time.
                f['proof'],f['at'] = 'observed_whatsapp_introduction',end_ms

    def proof(self, flow, start_ms):
        f = self.flows.get(flow)
        if not f or f['conflict'] or f['at'] is None or f['at'] > start_ms:
            return None
        return f['proof']

    def conflicted(self, flow):
        return bool(self.flows.get(flow, {}).get('conflict'))

    def match(self, event):
        proof = self.proof(event.get('flow'), event['start_ms'])
        if not proof:
            return None
        sizes = event.get('sizes',[])
        delays = event.get('reply_delays_ms',[])
        if len(sizes)!=3 or len(delays)!=2:
            return None
        up,a,b = sizes
        if not (POLICY['min_outgoing']<=up<=POLICY['max_outgoing'] and
                all(POLICY['min_reply']<=n<=POLICY['max_reply'] for n in (a,b)) and
                up>=POLICY['outgoing_reply_ratio']*(a+b) and
                max(a,b)<=POLICY['max_reply_ratio']*min(a,b) and
                0<=delays[0]<=delays[1]<=POLICY['reply_window_ms']):
            return None
        return dict(exchange_bytes=up,reply_bytes=[a,b],reply_delays_ms=list(delays),
            association_source=proof,rule_revision=POLICY['revision'],
            independent_accuracy_established=False,character_estimate_eligible=False,
            reason='Outgoing group followed by two smaller replies on an identified WhatsApp connection. '
                   'A message send is possible; other chat exchanges remain possible.')
