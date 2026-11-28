"""Observed named media uploads, not photo/video or Send-button recognition."""
from .media_identity import MediaIdentity, media_name
from .service_identity import REVISION as IDENTITY_REVISION
from collections import deque

POLICY = dict(revision='whatsapp-media-upload-v2', minimum_upload_bytes=16384,
              minimum_large_bytes=8192, upload_ratio=3, quiet_ms=500,
              bucket_ms=100, busy_bucket_bytes=600, retained_buckets=64,
              maximum_emit_age_ms=1500, idle_ms=120000, max_flows=128, identity_policy=IDENTITY_REVISION)


class MediaUploads:
    def __init__(self):
        self.flows = {}
        self.identity = MediaIdentity()

    def reset(self):
        self.flows.clear()
        self.identity = MediaIdentity()

    @staticmethod
    def clear_burst(f):
        f.update(up=0, down=0, large=0, start=None, last_up=None, packet=None,
                 buckets=deque(maxlen=POLICY['retained_buckets']))

    def update(self, packets, end_ms, emitted_ms, claimed=()):
        # Reused paths need current connection proof, not just an old hostname.
        self.flows = {k:f for k,f in self.flows.items()
                      if end_ms-f['last'] <= POLICY['idle_ms']}
        existing = set(self.flows)
        result = []

        def finish(key, f):
            if f['last_up'] is None:
                return
            age = emitted_ms-f['last_up']
            if (key not in claimed and 0 <= age <= POLICY['maximum_emit_age_ms']
                    and f['up'] >= POLICY['minimum_upload_bytes']
                    and f['large'] >= POLICY['minimum_large_bytes']
                    and f['up'] >= POLICY['upload_ratio']*max(1, f['down'])):
                result.append(dict(kind='media_upload', start_ms=f['start'],
                    emitted_ms=emitted_ms, packet=f['packet'], message_flow=key,
                    flow=key, upload_bytes=f['up'], download_bytes=f['down'],
                    measured_from_ms=f['start'], measured_to_ms=f['last_up'],
                    upload_buckets=[list(row) for row in f['buckets']],
                    media_type_verified=False, character_estimate_eligible=False,
                    association_source='observed_whatsapp_media_connection',
                    rule_revision=POLICY['revision'],
                    reason='Outgoing burst on an observed WhatsApp media connection. '
                           'Photo, video, voice note and other file types are not distinguished.'))
            self.clear_burst(f)

        for p in packets:
            if p.protocol not in ('tcp', 'udp'):
                continue
            f = self.flows.get(p.flow)
            contact, n = self.identity.observe(p)
            if contact is None:
                self.flows.pop(p.flow, None); continue
            if f and f['identity'] is not contact:
                del self.flows[p.flow]; f = None
            if f is None:
                if len(self.flows) >= POLICY['max_flows']:
                    continue
                f = self.flows[p.flow] = dict(identity=contact, last=p.time_ms)
                self.clear_burst(f)
            f['last'] = contact.last
            # Finish the earlier burst before the next outgoing burst contributes.
            if p.direction == 'up' and f['last_up'] is not None and p.time_ms-f['last_up'] >= POLICY['quiet_ms']:
                finish(p.flow, f)
            if n:
                # Count checked bytes in short windows, independent of TCP
                # segmentation. A stream of sparse keepalives still fails.
                bucket = int(p.time_ms//POLICY['bucket_ms'])*POLICY['bucket_ms']
                if not f['buckets'] or f['buckets'][-1][0] != bucket:
                    f['buckets'].append([bucket, bucket+POLICY['bucket_ms'], 0, 0])
                row = f['buckets'][-1]
                if p.direction == 'up':
                    if f['start'] is None: f['start'] = p.time_ms
                    f['up'] += n; f['last_up'] = p.time_ms; f['packet'] = p.seq
                    before = row[2]; row[2] += n
                    f['large'] += (row[2] if row[2] >= POLICY['busy_bucket_bytes'] else 0) - (before if before >= POLICY['busy_bucket_bytes'] else 0)
                else:
                    f['down'] += n; row[3] += n
            # FIN ends this verified transfer. Waiting for the quiet timer
            # let a later ACK remove the closed identity and lose its bytes.
            if p.fin:
                finish(p.flow, f)
        self.identity.prune(end_ms)
        for key, f in self.flows.items():
            if key in claimed:
                self.clear_burst(f)
            elif key in existing and f['last_up'] is not None and end_ms-f['last_up'] >= POLICY['quiet_ms']:
                finish(key, f)
        return result
