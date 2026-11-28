"""Bounded, passive connection provenance and per-packet attribution.

The table describes known connections, never all packets on a tuple. Only the
NamedConnections validated payload callback supplies an attribution proof.
Independent cursors allow decoding to lag behind the packet display safely.
"""
from collections import deque
from copy import deepcopy
from itertools import islice
import math


def spotify_host(name):
    return any(name == host or name.endswith('.' + host) for host in ('spotify.com', 'scdn.co'))


class ConnectionEvidence:
    limit = 30000
    history_ms = 31000

    def __init__(self):
        self.rows = deque()
        self.cursor = 0
        self.contacts = {}
        self.processed_through_packet = None
        self.checked_ms = None
        self.available = False
        self.processing_ms = None
        self.spotify = deque(maxlen=8192)

    @staticmethod
    def key(protocol, contact):
        return f'{protocol}-{contact.packet}'  # scoped by the reader's stream_id

    def emit(self, event):
        self.cursor += 1
        self.rows.append((self.cursor, event))
        while len(self.rows) > self.limit:
            self.rows.popleft()

    def contact(self, protocol, flow, contact):
        cid = self.key(protocol, contact)
        value = dict(connection_id=cid, flow=flow, protocol=protocol, hostname=contact.name,
                     name_source='SNI', outer=False, handshake_packet=contact.packet,
                     handshake_ms=contact.start, last_verified_ms=contact.last,
                     expires_ms=contact.last + 120000, valid=True,
                     verification='tcp_sequence' if protocol == 'tcp' else 'quic_v1_connection_id')
        if cid not in self.contacts:
            self.emit(dict(kind='connection', time_ms=contact.start, **value))
        self.contacts[cid] = value
        return cid

    def payload(self, packet, contact, size):
        cid = self.contact(packet.protocol, packet.flow, contact)
        event = dict(kind='payload', time_ms=packet.time_ms,
                     validated_ms=self.processing_ms if self.processing_ms is not None else packet.time_ms, packet=packet.seq,
                     connection_id=cid, direction=packet.direction, accepted_bytes=size,
                     basis='tcp_new_sequence_bytes' if packet.protocol == 'tcp' else 'quic_matched_datagram_payload')
        self.emit(event)
        if spotify_host(contact.name):
            self.spotify.append(event)

    def update(self, reader, packets, end, *, available):
        self.available = available
        self.checked_ms = end
        if packets:
            self.processed_through_packet = max(self.processed_through_packet or 0,
                                                max(p.seq for p in packets))
        active = set()
        if available:
            for (protocol, flow), contact in reader.flows.items():
                if not contact.closed:
                    active.add(self.contact(protocol, flow, contact))
        for cid in set(self.contacts) - active:
            self.emit(dict(kind='invalidated', time_ms=end, connection_id=cid,
                           reason='connection_ended_or_expired' if available else 'input_gap'))
            del self.contacts[cid]
        if not available:
            self.spotify.clear()
        while self.rows and self.rows[0][1]['time_ms'] < end - self.history_ms:
            self.rows.popleft()
        while self.spotify and self.spotify[0]['time_ms'] < end - 4000:
            self.spotify.popleft()

    def read(self, after=0, *, now=None):
        after = max(0, int(after))
        first = self.rows[0][0] if self.rows else self.cursor + 1
        rows = list(islice(self.rows, max(0, after-first+1), max(0, after-first+1)+2000))
        return deepcopy(dict(schema='connection-evidence-v1', updates=rows,
                             earliest_cursor=first, latest_cursor=self.cursor,
                             dropped=max(0, first-after-1), active=list(self.contacts.values()),
                             checked_ms=self.checked_ms, processed_through_packet=self.processed_through_packet,
                             available=bool(self.available and (now is None or self.checked_ms is not None and 0 <= now-self.checked_ms < 1000)),
                             table_is_not_packet_attribution=True))

    def activity(self, now):
        usable = bool(self.available and self.checked_ms is not None and 0 <= now-self.checked_ms < 1000)
        recent = [p for p in self.spotify if 0 <= now-p['time_ms'] <= 1000] if usable else []
        outgoing = [p for p in recent if p['direction'] == 'up']
        up = sum(p['accepted_bytes'] for p in outgoing)
        down = sum(p['accepted_bytes'] for p in recent if p['direction'] == 'down')
        groups = {}
        for p in outgoing:
            group = groups.setdefault(int(p['time_ms']/60), dict(id=p['packet'], time_ms=p['time_ms'], validated_ms=p['validated_ms'], up=0, down=0))
            group['id'] = p['packet']
            group['validated_ms'] = max(group['validated_ms'], p['validated_ms'])
            group['up'] += p['accepted_bytes']
        # This is a musical network scale, not a calibrated swipe classifier.
        strength = min(1., math.log1p(up/128) / math.log1p(32768/128)) if up else 0.
        return dict(schema='spotify-traffic-v1', usable=usable, checked_ms=self.checked_ms,
                    last_packet=recent[-1]['packet'] if recent else None,
                    last_payload_ms=recent[-1]['time_ms'] if recent else None,
                    last_outgoing_ms=outgoing[-1]['time_ms'] if outgoing else None,
                    up_bytes=up, down_bytes=down, outgoing_packets=len(outgoing),
                    events=list(groups.values()),
                    strength=round(strength, 4), state='exchange' if up and down else 'outgoing' if up else 'incoming' if down else 'quiet',
                    action=None, screen_observed=False, window_ms=1000,
                    meaning='Verified Spotify transport traffic; scrolling and playback state are not classified.')
