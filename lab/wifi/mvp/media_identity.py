"""Shared named-payload gate for both WhatsApp media interpretations."""
from .named_connections import NamedConnections


def media_name(name, outer=False):
    n = str(name).lower().rstrip('.')
    return not outer and n.startswith('media-') and n.endswith('.cdn.whatsapp.net')


class MediaIdentity:
    def __init__(self):
        self.names = NamedConnections(self.payload)
        self.size = 0

    def payload(self, packet, contact, size):
        self.size = size

    def observe(self, packet):
        self.size = 0
        key = (packet.protocol, packet.flow)
        if packet.protocol == 'udp' and not getattr(packet, 'quic_fields', ()):
            self.names.flows.pop(key, None)
            self.names.quic.leases.pop(packet.flow, None)
            return None, 0
        self.names.observe(packet)
        contact = self.names.flows.get(key)
        if (not contact or not media_name(contact.name) or packet.rst or
                (contact.closed and not packet.fin) or (contact.tcp and contact.tcp.ambiguous)):
            return None, 0
        # Identity-bearing handshakes yield no application payload callback.
        return contact, self.size

    def prune(self, now):
        self.names.update([], now, available=True)
