"""Descriptive chat trigger preview; never selects an app or drives sound.

Established V2 patterns can trigger without a captured introduction, unless
connection evidence contradicts them. Such cues retain pattern-only attribution.
Photo-like also requires one recent verified media upload.
Bytes remain encrypted transport sizes, not characters, pixels or file size.
"""
from collections import deque
from copy import deepcopy

from .engine import MAX_DELAY_MS
from .typing_evidence import TypingEvidence
from .voice_note_evidence import VoiceNoteEvidence
from .instagram_dm_evidence import InstagramDMEvidence
from .instagram_reaction_evidence import InstagramReactionEvidence
from .chat_exchange_context import ChatExchangeContext, POLICY as EXCHANGE_POLICY
from .whatsapp_media_upload import MediaUploads, POLICY as MEDIA_POLICY
from .media_identity import MediaIdentity, media_name
from .service_identity import REVISION as IDENTITY_REVISION

POLICY = dict(revision='chat-clue-preview-v2', upload_window_ms=15000,
              upload_end_gap_ms=3000, minimum_upload_bytes=8192,
              upload_ratio=3, large_exchange_max_bytes=65536,
              attribution_policy='balanced-pattern-fallback-v1',
              description='Photo-like media upload + larger 65/74 send exchange; media type unverified')


class ChatClues:
    def __init__(self):
        self.flows = {}
        self.events = deque(maxlen=60)
        self.seen = deque(maxlen=256)
        self.counts = dict(text_send=0, typing_pulse=0, photo_like_send=0,
                           background=0, unconfirmed_typing=0, unconfirmed_media=0, send_candidate=0, media_upload=0,
                           identity_withheld=0, pattern_only=0)
        self.sequence = self.resets = 0
        self.generation = None
        self.last = -1
        self.usable = False
        self.reason = 'Waiting for fresh input'
        self.typing = TypingEvidence(); self.associations = {}; self.last_filter = None
        self.voice_notes = VoiceNoteEvidence()
        self.instagram_dm = InstagramDMEvidence()
        self.instagram_reaction = InstagramReactionEvidence()
        self.exchange_context = ChatExchangeContext()
        self.media_uploads = MediaUploads()
        self.media_identity = MediaIdentity()

    def reset(self, reason):
        self.flows.clear(); self.events.clear(); self.seen.clear()
        self.usable = False; self.reason = reason; self.resets += 1
        self.typing.reset(); self.associations.clear(); self.last_filter = None
        self.voice_notes.reset()
        self.instagram_dm.reset()
        self.instagram_reaction.reset()
        self.exchange_context = ChatExchangeContext()
        self.media_uploads.reset()
        self.media_identity = MediaIdentity()

    def upload_for(self, anchor):
        candidates = []
        for key, f in self.flows.items():
            rows = [r for r in f['rows'] if max(anchor-POLICY['upload_window_ms'], f['claimed']) < r[0] <= anchor]
            up = sum(r[1] for r in rows)
            down = sum(r[2] for r in rows)
            last_up = max((r[3] for r in rows if r[1]), default=-1)
            if (up >= POLICY['minimum_upload_bytes'] and up >= POLICY['upload_ratio']*max(down, 1)
                    and 0 <= anchor-last_up <= POLICY['upload_end_gap_ms']):
                candidates.append(dict(flow=key, upload_domain=f.get('domain'),upload_bytes=up, download_bytes=down,
                    measured_from_ms=rows[0][0], measured_to_ms=last_up))
        # Two simultaneous uploads cannot be assigned to a particular exchange.
        return candidates[0] if len(candidates) == 1 else None

    def withhold_identity(self, event):
        self.counts['identity_withheld'] += 1
        self.last_filter = dict(reason='Conflicting or ambiguous connection identity; raw pattern retained',
            emitted_ms=event['emitted_ms'], start_ms=event['start_ms'],
            packet=event.get('packet'), message_flow=event.get('flow'))

    def attribution(self, event, *, framed=False):
        if self.exchange_context.conflicted(event.get('flow')):
            self.withhold_identity(event)
            return None
        proof = self.exchange_context.proof(event.get('flow'), event['start_ms'])
        if not proof and framed:
            proof = event.get('association_source', 'observed_wa_introduction')
        return dict(association_source=proof or 'size_pattern_only', identity_supported=bool(proof))

    def update(self, packets, patterns, end_ms, *, available=True, emitted_ms=None, generation=0):
        emitted_ms = end_ms if emitted_ms is None else emitted_ms
        changed = self.generation is not None and self.generation != generation
        self.generation = generation
        if end_ms <= self.last or changed or not available:
            self.reset('Input gap or pattern reset · clues withheld')
            self.last = end_ms
            return []
        self.last = end_ms
        if any(not p.valid or not 0 <= p.time_ms-p.received_ms <= MAX_DELAY_MS for p in packets):
            self.reset('Invalid or delayed input · clues withheld')
            return []
        self.usable = True
        self.reason = 'Preview only · not connected to instruments'
        # Keep Instagram evidence separate from WhatsApp character/voice clues
        # and from the existing activity-sound observer's event list.
        try:
            self.instagram_dm.update(packets, end_ms, emitted_ms)
        except Exception:
            self.instagram_dm.reset('Instagram preview unavailable; other clues continue')
        try:
            self.instagram_reaction.update(packets, end_ms, emitted_ms)
        except Exception:
            self.instagram_reaction.reset('Reaction preview unavailable; other clues continue')
        framed = self.typing.update(packets, end_ms, emitted_ms)
        self.exchange_context.observe(packets,self.typing.flows,end_ms)
        framed = [e for e in framed if not self.exchange_context.conflicted(e.get('flow'))]
        # Voice interpretation shares the contradiction veto. Raw control
        # records remain independently replayable in the framing reader.
        self.voice_notes.update(framed, self.typing.flows)
        for p in packets:
            if p.syn and not p.ack or p.fin or p.rst or self.exchange_context.conflicted(p.flow):
                self.associations.pop(p.flow, None)
            elif p.flow in self.associations:
                self.associations[p.flow] = p.time_ms
        self.associations = {f:t for f,t in self.associations.items() if end_ms-t <= 120000}
        for key in list(self.flows):
            if end_ms-self.flows[key]['last'] > 30000:
                del self.flows[key]
        for p in packets:
            if p.protocol not in ('tcp', 'udp'):
                continue
            f = self.flows.get(p.flow)
            contact, n = self.media_identity.observe(p)
            if contact is None:
                self.flows.pop(p.flow, None); continue
            if f and f['identity'] is not contact:
                del self.flows[p.flow]; f = None
            if f is None:
                if len(self.flows) >= 128:
                    self.reset('Media connection bound · clues withheld'); return []
                f = self.flows[p.flow] = dict(identity=contact, last=p.time_ms,
                    rows=deque(maxlen=320), claimed=-1, domain=contact.name)
            f['last'] = contact.last
            if n:
                # 50 ms buckets bound state. Retain exact last-up time; a bucket
                # ending after an anchor is excluded rather than counted early.
                bucket = int(p.received_ms/50)*50
                if f['rows'] and f['rows'][-1][4] == bucket:
                    r = f['rows'][-1]
                    r[0] = max(r[0], p.received_ms)
                    r[1 if p.direction == 'up' else 2] += n
                    if p.direction == 'up': r[3] = p.received_ms
                else:
                    f['rows'].append([p.received_ms, n if p.direction == 'up' else 0,
                                      n if p.direction == 'down' else 0,
                                      p.received_ms if p.direction == 'up' else -1, bucket])
                while f['rows'] and p.received_ms-f['rows'][0][0] > POLICY['upload_window_ms']+2000:
                    f['rows'].popleft()
            # Completed uploads may precede the send exchange on another flow.
            # FIN can retain these measurements; reset is rejected above.
        self.media_identity.prune(end_ms)
        result = []
        for e in [*patterns, *framed]:
            if e.get('kind') == 'control_record':
                # Saved separately from trigger events, with no activity label.
                result.append(dict(e, kind='chat_control_record', experimental=True,
                                   verified_activity=False, sound_connected=False))
                continue
            if (e.get('kind') in ('typing_candidate', 'background_pulse')
                    and e.get('evidence_source') != 'encrypted_record' and self.typing.controls(e.get('flow'))):
                continue
            key = (e.get('flow'), e.get('packet'), e.get('kind'), e.get('start_ms'), e.get('record_index'))
            if key in self.seen:
                continue
            self.seen.append(key)
            sizes = e.get('sizes') or []
            extra = {}
            if e.get('family') == 'message_A':
                attribution = self.attribution(e)
                if attribution is None:
                    continue
                extra.update(attribution)
                kind = 'text_send'; extra['exchange_bytes'] = sizes[0]
                self.associations[e['flow']] = end_ms
            elif e.get('family') == 'unknown' and (candidate := self.exchange_context.match(e)):
                # Keep this hypothesis separate from the calibrated text-send
                # kind and all activity-sound consumers of that event kind.
                kind = 'send_candidate'; extra.update(candidate)
            elif e.get('kind') == 'typing_candidate':
                # Keep established pattern-associated typing when a midstream
                # capture lacks the introduction; foreign identity still vetoes.
                attribution = self.attribution(e, framed=e.get('evidence_source') == 'encrypted_record')
                if attribution is None:
                    self.counts['unconfirmed_typing'] += 1
                    continue
                if self.voice_notes.ambiguous_typing(e):
                    self.last_filter = dict(reason='Small control ambiguous with recent voice activity', emitted_ms=e['emitted_ms'])
                    continue
                if not e.get('associated'):
                    self.counts['unconfirmed_typing'] += 1
                    self.last_filter = dict(reason='Connection not yet identified', emitted_ms=e['emitted_ms'])
                    continue
                kind = 'typing_pulse'; extra['exchange_bytes'] = sizes[0]
                extra.update(evidence_source=e.get('evidence_source', 'packet_pattern'), **attribution)
            elif e.get('kind') == 'background_pulse':
                self.counts['background'] += 1
                self.last_filter = dict(reason='Background pair filtered', emitted_ms=e['emitted_ms'],
                    start_ms=e['start_ms'], packet=e['packet'], message_flow=e['flow'],
                    evidence_source=e.get('evidence_source','packet_pattern'), sizes=list(sizes),
                    rule_revision=e.get('rule_revision',self.typing.snapshot().get('policy',{}).get('revision')))
                continue
            elif (e.get('family') == 'unknown' and len(sizes) == 3 and sizes[1:] == [65, 74]
                  and 2048 < sizes[0] <= POLICY['large_exchange_max_bytes']):
                attribution = self.attribution(e)
                if attribution is None:
                    continue
                upload = self.upload_for(e['start_ms'])
                if not upload:
                    self.counts['unconfirmed_media'] += 1; continue
                kind = 'photo_like_send'
                extra.update(exchange_bytes=sizes[0], **upload, **attribution)
                self.flows[upload['flow']]['claimed'] = e['start_ms']
            else:
                continue
            self.sequence += 1; self.counts[kind] += 1
            if extra.get('identity_supported') is False:
                self.counts['pattern_only'] += 1
            row = dict(id=self.sequence, kind=kind, start_ms=e['start_ms'],
                emitted_ms=e['emitted_ms'], packet=e['packet'], message_flow=e['flow'],
                experimental=True, verified_activity=False, sound_connected=False,
                character_count=None, media_type_verified=False, evidence=dict(
                    rule=e.get('rule_revision', 'typing-record-variants-v4' if e.get('evidence_source')=='encrypted_record' else 'chat-clue-preview-v2'),
                    unit='encrypted record' if e.get('evidence_source')=='encrypted_record' else 'payload group',
                    sizes=list(sizes), association=extra.get('association_source', e.get('association_source')),
                    marks=deepcopy(e.get('evidence_marks',[])),packet_ids=[m['packet'] for m in e.get('evidence_marks',[])],
                    reply_window_ms=e.get('reply_window_ms'), reply_delays_ms=e.get('reply_delays_ms',[])), **extra)
            self.events.append(row); result.append(row)
        claimed = {e['flow'] for e in result if e.get('kind') == 'photo_like_send'}
        for e in self.media_uploads.update(packets, end_ms, emitted_ms, claimed):
            self.sequence += 1; self.counts['media_upload'] += 1
            row = dict(e, id=self.sequence, experimental=True, verified_activity=False,
                       sound_connected=False, character_count=None)
            self.events.append(row); result.append(row)
            # One upload cannot later produce a second specific media flourish.
            if e['flow'] in self.flows:
                self.flows[e['flow']]['claimed'] = e['measured_to_ms']
        return result

    def snapshot(self, now_ms):
        return dict(schema=POLICY['revision'], usable=self.usable and 0 <= now_ms-self.last < 1500,
            reason=self.reason, events=deepcopy(list(self.events)), counts=dict(self.counts), identity_policy=IDENTITY_REVISION,
            sequence=self.sequence, resets=self.resets, policy=dict(POLICY),
            contextual_exchange_policy=dict(EXCHANGE_POLICY),
            media_upload_policy=dict(MEDIA_POLICY),
            typing_evidence=dict(**self.typing.snapshot(),
                associated_connections=len(set(self.associations) | {k for k,f in self.typing.flows.items() if f['recognized'] and not f['broken']}),
                last_filter=deepcopy(self.last_filter)),
            voice_note_evidence=self.voice_notes.snapshot(now_ms),
            instagram_dm_evidence=self.instagram_dm.snapshot(now_ms),
            instagram_reaction_evidence=self.instagram_reaction.snapshot(now_ms),
            sound_connected=False, letters_observed=False, typing_state_observed=False,
            character_count_calibrated=False, photo_type_verified=False)
