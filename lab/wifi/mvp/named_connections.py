"""Display-only links between a handshake and later payload on its connection."""
from collections import OrderedDict
from dataclasses import dataclass

from .engine import Connection
from .quic_identity import IdentityMemory


@dataclass
class Contact:
    name: str
    packet: int
    start: float
    last: float
    tcp: Connection | None
    up: float | None = None
    down: float | None = None
    closed: bool = False


class NamedConnections:
    """Emit packet-number references. Patch resolves only names it actually saw."""
    limit = 256
    idle_ms = 120000
    recent_ms = 4000

    def __init__(self, on_payload=None, *, identity=None):
        self.flows = OrderedDict()
        self.quic = identity if identity is not None else IdentityMemory()
        self.on_payload = on_payload

    def update(self, packets, end, *, available):
        if not available:
            self.flows.clear()
            self.quic.clear()
            return
        for packet in packets:
            self.observe(packet)
        self.quic.prune(end)
        for key, contact in list(self.flows.items()):
            if end-contact.last > (self.recent_ms if contact.closed else self.idle_ms):
                self.flows.pop(key)
                if key[0] == 'udp':
                    self.quic.leases.pop(key[1], None)

    def observe(self, p):
        key = (p.protocol, p.flow)
        contact = self.flows.get(key)
        if not contact and not p.names:
            return
        if contact and (p.time_ms-contact.last > self.idle_ms or p.syn and not p.ack):
            del self.flows[key]
            contact = None
        if p.rst:
            if contact:
                contact.closed = True
            return

        if p.protocol == 'udp':
            # A reused UDP tuple or an unrecognised connection ID cannot refresh
            # an older name. Reuse the receiver's checked QUIC v1 identity rules.
            if not p.quic_fields or not p.quic_fields[0]:
                return
            identified, generation = self.quic.observe(p)
            lease = self.quic.leases.get(p.flow)
            if contact and (generation or (lease and lease.ambiguous)):
                del self.flows[key]
                contact = None
            if not identified:
                return
        elif p.protocol != 'tcp':
            return

        if p.names:
            names = {name.lower().rstrip('.') for name, _ in p.names}
            if len(names) != 1 or any(outer for _, outer in p.names) or p.direction != 'up':
                if contact:
                    contact.closed = True
                    contact.up = contact.down = None
                return
            name = names.pop()
            if contact and name != contact.name:
                contact.closed = True
                contact.up = contact.down = None
                return
            if not contact and p.payload:
                if len(self.flows) == self.limit:
                    old, _ = self.flows.popitem(last=False)
                    if old[0] == 'udp':
                        self.quic.leases.pop(old[1], None)
                tcp = Connection(p.time_ms) if p.protocol == 'tcp' else None
                contact = self.flows[key] = Contact(name, p.seq, p.time_ms, p.time_ms, tcp)
            if contact and contact.tcp and p.payload:
                contact.tcp.new_bytes(p)  # A retransmitted ClientHello is never new activity.
            return
        if not contact or contact.closed:
            return
        size = p.payload
        if contact.tcp and size:
            size = contact.tcp.new_bytes(p)
        elif p.protocol == 'udp' and set(p.quic_fields[0].split('|')) != {'0'}:
            size = 0  # Count only matched short-header payload after the named handshake.
        if size:
            contact.last = p.time_ms
            if p.direction == 'up':
                contact.up = p.time_ms
            else:
                contact.down = p.time_ms
            self.flows.move_to_end(key)
            if self.on_payload is not None:
                self.on_payload(p, contact, size)
        if p.fin:
            contact.closed = True

    def snapshot(self, end):
        return [dict(packet=c.packet, up_ms=c.up, down_ms=c.down) for c in self.flows.values()
                if c.up is not None and c.down is not None and c.last-c.start >= 500
                and min(c.up, c.down) >= end-self.recent_ms]
