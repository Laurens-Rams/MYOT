"""Bounded, past-only QUIC v1 identity memory for a single phone/session.

Never propagate an app label by IP address. An exposed handshake names this
UDP tuple; its server connection ID must be observed in the initial exchange.
Later uplink packets must carry that ID. Zero-ID replies require a recently
confirmed uplink on the same tuple. Unknown/rotated IDs stay unassigned.
"""
from dataclasses import dataclass, field
import re

from .engine import Packet as BasePacket
from .switching_v2 import classify

FIELDS = ('frame.number', 'tls.handshake.extensions_server_name',
          'tls.handshake.extension.type', 'tls.ech.client_hello_type', 'dns.qry.name',
          'quic.header_form', 'quic.version', 'quic.long.packet_type', 'quic.dcid', 'quic.scid')
IDLE_MS = 120000
HANDSHAKE_MS = 3000
REPLY_MS = 2000


@dataclass
class Packet(BasePacket):
    quic_fields: tuple = ()


@dataclass
class Lease:
    initial: frozenset
    started: float
    last_seen: float
    client_ids: set = field(default_factory=set)
    server_ids: set = field(default_factory=set)
    service: str | None = None
    named_at: float | None = None
    last_uplink: float | None = None
    ambiguous: bool = False


def ids(value):
    found = set(value.split('|'))-{''}
    if any(not re.fullmatch(r'[0-9a-fA-F]{2,40}', v) or len(v)%2 for v in found):
        raise ValueError('Malformed QUIC connection ID')
    return {v.lower() for v in found}


class IdentityMemory:
    def __init__(self, classifier=classify):
        self.leases = {}
        self.classifier = classifier

    def clear(self):
        self.leases.clear()

    def prune(self, now):
        self.leases = {k: v for k, v in self.leases.items() if now-v.last_seen <= IDLE_MS}

    def observe(self, p):
        """Return (supported service, new generation) from evidence available now."""
        fields = getattr(p, 'quic_fields', ())
        if p.protocol != 'udp' or not fields or not fields[0]:
            return None, False
        key = p.flow
        if len(fields) != 5:
            self.leases.pop(key, None)
            return None, True
        header, version, kind, destination, source = fields
        try:
            dcid, scid = ids(destination), ids(source)
        except ValueError:
            self.leases.pop(key, None)
            return None, True
        forms = set(header.split('|'))
        if not forms <= {'0','1'} or (version and set(version.split('|')) != {'0x00000001'}):
            self.leases.pop(key, None)
            return None, True
        initial = p.direction == 'up' and '1' in forms and '0' in kind.split('|')
        lease = self.leases.get(key)
        if lease and p.time_ms-lease.last_seen > IDLE_MS:
            self.leases.pop(key, None);lease = None
        retry_link = bool(lease and dcid and dcid <= lease.server_ids and
                          p.time_ms-lease.started <= HANDSHAKE_MS)
        new = bool(initial and (lease is None or not dcid <= lease.initial and not retry_link))
        if new:
            # A new Initial explicitly ends any earlier association on this tuple.
            if key not in self.leases and len(self.leases) >= 4096:
                self.clear()
                return None, True
            lease = self.leases[key] = Lease(frozenset(dcid), p.time_ms, p.time_ms, client_ids=scid)
        elif initial and retry_link:
            lease.initial = lease.initial | frozenset(dcid)
        if lease is None:
            return None, False
        if any(outer for _, outer in p.names):
            lease.ambiguous, lease.service = True, None
        for name, outer in p.names:
            _, service = self.classifier(name, outer)
            if service and lease.service and service != lease.service:
                lease.ambiguous, lease.service = True, None
            elif service and not lease.ambiguous and p.direction == 'up' and initial:
                lease.service, lease.named_at = service, p.time_ms
        if lease.ambiguous or lease.service is None:
            return None, new
        # Coalesced packets must not introduce different identities.
        if len(dcid) > 1 or len(scid) > 1:
            lease.ambiguous, lease.service = True, None
            return None, new
        if p.direction == 'down' and '1' in forms:
            addressed = bool(dcid and dcid <= lease.client_ids) or not dcid and not lease.client_ids
            if addressed and lease.named_at is not None and 0 <= p.time_ms-lease.named_at <= HANDSHAKE_MS:
                lease.server_ids.update(scid)
        if len(lease.server_ids) > 8:
            lease.ambiguous, lease.service = True, None
            return None, new
        if p.direction == 'up':
            expected = lease.initial | lease.server_ids if '1' in forms else lease.server_ids
            supported = bool(dcid and dcid <= expected)
            if supported:
                lease.last_uplink = p.time_ms
        else:
            supported = bool(dcid and dcid <= lease.client_ids)
            if not dcid and not lease.client_ids:
                supported = lease.last_uplink is not None and 0 <= p.time_ms-lease.last_uplink <= REPLY_MS
        if supported:
            lease.last_seen = p.time_ms
        if len(self.leases) > 4096:
            self.clear()
            return None, True
        return (lease.service if supported else None), new
