"""Tentative voice-note context from aligned encrypted records, never audio.

The 4 November comparison supports outgoing 43-byte recording-like pulses and
an unpaired 41-byte activity pulse after them at reported pauses. The marked
6 November recording/discard comparison adds a 42 -> 40 variant. Both mappings
remain activity hypotheses. Neither contents nor a final discard/send is observed.
Expiry is not a stop. These are record lengths, never packet-size guesses.
"""
from collections import deque
from copy import deepcopy

SCHEMA = 'voice-note-clues-v1'
POLICY = dict(revision='voice-note-paired-variants-v3', recording_bytes=[42, 43], pause_bytes=[40, 41],
              pause_recording_delta=2,
              context_ms=15000, maximum_flows=128, maximum_events=80,
              meaning='Same-connection recording-like and pause/stop-like clues; no final-end distinction')


class VoiceNoteEvidence:
    def __init__(self):
        self.flows = {}
        self.events = deque(maxlen=POLICY['maximum_events'])
        self.pause_keys = deque(maxlen=256)
        self.seen = deque(maxlen=512)
        self.sequence = 0
        self.counts = dict(recording_pulses=0, pause_pulses=0)
        self.aligned = 0

    def reset(self):
        self.flows.clear(); self.events.clear(); self.pause_keys.clear(); self.seen.clear()
        self.aligned = 0

    def update(self, framed, reader_flows):
        aligned = {k:f for k,f in reader_flows.items() if f['recognized'] and not f['broken'] and not f.get('waiting')}
        self.aligned = len(aligned)
        for key in list(self.flows):
            if key not in aligned or self.flows[key]['reader'] is not aligned[key]:
                del self.flows[key]
        for e in framed:
            flow = e.get('flow')
            if flow not in aligned or e.get('evidence_source') != 'encrypted_record':
                continue
            recording = (e.get('kind') == 'control_record' and e.get('direction') == 'up'
                         and e.get('bytes') in POLICY['recording_bytes'])
            pause = (e.get('kind') == 'typing_candidate' and e.get('associated') is True
                     and e.get('sizes', [])[:1] in ([40], [41]))
            if not (recording or pause):
                continue
            identity = (flow, e['packet'], e.get('record_index'), e['kind'], e['start_ms'])
            if identity in self.seen:
                continue
            self.seen.append(identity)
            context = self.flows.get(flow)
            if recording and context is None:
                if len(self.flows) >= POLICY['maximum_flows']:
                    continue
                context = self.flows[flow] = dict(reader=aligned[flow], records=deque(maxlen=8),
                                                last=None, stop_ms=-1)
            if context is None:
                continue
            support = None
            if pause:
                # A late, filtered decision may arrive after a newer recording
                # pulse. Match by receipt time and never roll state backwards.
                support = next((r for r in reversed(context['records'])
                                if context['stop_ms'] < r['start_ms'] <= e['start_ms']
                                and e['start_ms']-r['start_ms'] <= POLICY['context_ms']), None)
                # Never reach past a newer variant to borrow an older pause
                # mapping. The pair must match on this connection, not a phone profile.
                if support is None or support['bytes']-e['sizes'][0] != POLICY['pause_recording_delta']:
                    continue
            self.sequence += 1
            kind = 'voice_note_recording_pulse' if recording else 'voice_note_pause_pulse'
            event = dict(id=self.sequence, kind=kind, start_ms=e['start_ms'], emitted_ms=e['emitted_ms'],
                         packet=e['packet'], record_index=e.get('record_index'), message_flow=flow,
                         bytes=e['bytes'] if recording else e['sizes'][0], evidence_source='encrypted_record',
                         experimental=True, verified_activity=False, sound_connected=False,
                         exact_start_observed=False, exact_end_observed=False,
                         operation='start_resume_or_continue' if recording else 'pause_or_stop',
                         supports_packet=support['packet'] if support else None,
                         evidence=dict(rule=POLICY['revision'], unit='encrypted record',
                            sizes=[support['bytes'], e['sizes'][0]] if support else [e['bytes']],
                            packet_ids=[support['packet'],e['packet']] if support else [e['packet']],
                            relationship='Same recording connection' if support else 'Recording-like control record'))
            self.events.append(event)
            if recording:
                self.counts['recording_pulses'] += 1
                context['records'].append(event)
            else:
                self.counts['pause_pulses'] += 1
                context['stop_ms'] = max(context['stop_ms'], e['start_ms'])
                self.pause_keys.append(dict(message_flow=flow, packet=e['packet'], start_ms=e['start_ms']))
            if context['last'] is None or event['start_ms'] >= context['last']['start_ms']:
                context['last'] = event

    def ambiguous_typing(self, event):
        """Do not broaden typing into observed 43-family voice controls.

        Older recording and pause controls also contain 40-byte records. Keep
        those ambiguous while recent voice evidence exists on the same flow.
        No identity, persistent phone profile, or inferred quiet-time stop.
        """
        if event.get('evidence_source') != 'encrypted_record' or event.get('sizes', [])[:1] != [40]:
            return False
        if event.get('flow') not in self.flows:
            return False
        earliest = self.flows[event['flow']]['records'][0]['start_ms']
        previous = max((e for e in self.events if e['message_flow'] == event['flow'] and e['start_ms'] >= earliest
                        and 0 <= event['start_ms']-e['start_ms'] <= POLICY['context_ms']),
                       key=lambda e:e['start_ms'], default=None)
        return previous is not None and previous['bytes'] in (43, 41)

    def snapshot(self, now_ms):
        recent = [f['last'] for f in self.flows.values() if f['last'] is not None
                  and 0 <= now_ms-f['last']['start_ms'] <= POLICY['context_ms']]
        state = 'unknown'; last = None
        if len(recent) == 1:
            last = recent[0]
            state = 'recording_like' if last['kind'] == 'voice_note_recording_pulse' else 'pause_like'
        elif len(recent) > 1:
            state = 'ambiguous'
        return dict(schema=SCHEMA, state=state, last=deepcopy(last),
                    events=deepcopy(list(self.events)), sequence=self.sequence, counts=dict(self.counts),
                    reclassified_typing=deepcopy(list(self.pause_keys)), aligned_connections=self.aligned,
                    policy=dict(POLICY), contents_observed=False, microphone_observed=False,
                    final_end_identified=False, sound_connected=False)
