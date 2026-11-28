"""Ethernet headers to anonymous metadata in memory; no capture launcher or writes.

Payloads are never retained by the metadata parser.
"""
import hashlib
import hmac
import ipaddress
import re
import secrets
import struct

MAX_CAPTURE = 262144
PROFILE_GUARD_MAX_AGE = 30
MAGIC = {b'\xd4\xc3\xb2\xa1': ('<', 1e6), b'\xa1\xb2\xc3\xd4': ('>', 1e6),
         b'\x4d\x3c\xb2\xa1': ('<', 1e9), b'\xa1\xb2\x3c\x4d': ('>', 1e9)}
_KERNEL_DROP_REPORT = re.compile(
    rb'\s*(?:[^:\r\n]+:\s*)?'
    rb'(?:\d+ packets? captured,\s*\d+ packets? received by filter,\s*)?'
    rb'(\d+) packets? dropped by kernel'
    rb'(?:,\s*\d+ drops? by metadata filter)?'
    rb'(?:,\s*\d+ packets? dropped by interface)?\s*')


def capture_drop_report(line):
    """Read an explicit tcpdump loss report, never infer loss from progress.

    SIGINFO/SIGUSR1 uses one prefixed, comma-separated line; final shutdown
    uses separate lines. tcpdump also uses the singular form for one packet.
    Its ``-v`` / ``Got N`` progress output contains no kernel-loss evidence.
    """
    match = _KERNEL_DROP_REPORT.fullmatch(line)
    return int(match.group(1)) if match else None

def mac_bytes(value):
    if not isinstance(value, str) or not re.fullmatch(r'(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}', value):
        raise ValueError('Supply the gateway interface MAC as six colon-separated bytes.')
    result = bytes.fromhex(value.replace(':', ''))
    if result == bytes(6) or result[0] & 1:
        raise ValueError('The gateway needs a unicast interface address.')
    return result


def read_exact(stream, size, eof_ok=False):
    pieces = bytearray()
    while len(pieces) < size:
        data = stream.read(size - len(pieces))
        if not data:
            if not pieces and eof_ok:
                return None
            raise ValueError('Capture ended inside a header or packet; the final data is incomplete.')
        pieces.extend(data)
    return bytes(pieces)


def pcap_packets(stream, *, header=None):
    if header is None:
        header = read_exact(stream, 24)
    if header[:4] not in MAGIC:
        raise ValueError('Use classic Ethernet PCAP from tcpdump; this is not a supported capture stream.')
    endian, scale = MAGIC[header[:4]]
    major, minor, _, _, snaplen, linktype = struct.unpack(endian + 'HHiIII', header[4:])
    if (major, minor) != (2, 4) or linktype != 1 or not 0 < snaplen <= MAX_CAPTURE:
        raise ValueError('Capture must be Ethernet PCAP 2.4 with bounded snapshots, not Linux cooked/any capture.')
    while True:
        row = read_exact(stream, 16, eof_ok=True)
        if row is None:
            return
        sec, fraction, included, original = struct.unpack(endian + 'IIII', row)
        if included > snaplen or included > original or included > MAX_CAPTURE or fraction >= scale:
            raise ValueError('Invalid capture lengths or timestamp.')
        yield sec + fraction / scale, read_exact(stream, included), original


class MetadataParser:
    def __init__(self, gateway_mac, secret=None, capture_profile=None):
        self.gateway = mac_bytes(gateway_mac)
        self.secret = secret or secrets.token_bytes(32)
        self.quality = dict(capture_drops=0, capture_drop_status='unknown', transport_drops=0, unsupported_packets=0,
                            truncated_packets=0, clock_faults=0)
        self.capture_profile = None
        self.local_addresses, self.local_networks = frozenset(), ()
        if capture_profile is not None:
            from .capture_profile import validate_profile, public_descriptor
            private = validate_profile(capture_profile)
            self.capture_profile = public_descriptor(private)
            self.local_addresses = frozenset(ipaddress.ip_address(item) for item in private['local_addresses'])
            self.local_networks = tuple(ipaddress.ip_network(item) for item in private['local_networks'])
            self.quality.update(kept_internet_packets=0, filtered_local_packets=0,
                                filtered_noninternet_packets=0, profile_faults=0)

    def keep_remote(self, packed):
        """Classify the non-phone IP before any endpoint/flow hashing.

        Local topology wins over global address classification, including a
        Mac's globally routable IPv6 prefix. Expected exclusions are not loss.
        """
        if self.capture_profile is None:
            return True
        remote = ipaddress.ip_address(packed)
        if remote in self.local_addresses or any(remote in network for network in self.local_networks):
            self.quality['filtered_local_packets'] += 1
            return False
        if (not remote.is_global or remote.is_multicast or remote.is_reserved or remote.is_link_local or
                remote.is_loopback or remote.is_unspecified or getattr(remote, 'is_site_local', False)):
            self.quality['filtered_noninternet_packets'] += 1
            return False
        self.quality['kept_internet_packets'] += 1
        return True

    def token(self, prefix, value):
        return prefix + hmac.new(self.secret, value, hashlib.sha256).hexdigest()[:24]

    def parse(self, frame, observed_at, original_length=None):
        try:
            return self._parse(frame, observed_at, original_length)
        except (IndexError, struct.error):
            self.quality['truncated_packets'] += 1
            return None

    def _parse(self, frame, observed_at, original_length):
        if len(frame) < 14:
            raise IndexError()
        dst, src = frame[:6], frame[6:12]
        if dst == self.gateway and src != self.gateway:
            station, direction = src, 'up'
        elif src == self.gateway and dst != self.gateway:
            station, direction = dst, 'down'
        else:
            self.quality['unsupported_packets'] += 1
            return None
        if station[0] & 1 or station == bytes(6):
            self.quality['unsupported_packets'] += 1
            return None
        ether_type = struct.unpack('!H', frame[12:14])[0]
        offset = 14
        for _ in range(2):
            if ether_type not in (0x8100, 0x88a8):
                break
            ether_type = struct.unpack('!H', frame[offset + 2:offset + 4])[0]
            offset += 4
        if ether_type == 0x0800:
            if len(frame) < offset + 20:
                raise IndexError()
            first = frame[offset]
            ihl = (first & 15) * 4
            length = struct.unpack('!H', frame[offset + 2:offset + 4])[0]
            if first >> 4 != 4 or ihl < 20 or length < ihl:
                self.quality['unsupported_packets'] += 1
                return None
            if len(frame) < offset + ihl:
                raise IndexError()
            protocol_number = frame[offset + 9]
            src_ip, dst_ip = frame[offset + 12:offset + 16], frame[offset + 16:offset + 20]
            fragmented = bool(struct.unpack('!H', frame[offset + 6:offset + 8])[0] & 0x3fff)
            transport = offset + ihl
        elif ether_type == 0x86dd:
            if len(frame) < offset + 40:
                raise IndexError()
            payload_length = struct.unpack('!H', frame[offset + 4:offset + 6])[0]
            if frame[offset] >> 4 != 6 or payload_length == 0:
                self.quality['unsupported_packets'] += 1
                return None  # Jumbo payloads need a separate validated path.
            length = 40 + payload_length
            src_ip, dst_ip = frame[offset + 8:offset + 24], frame[offset + 24:offset + 40]
            protocol_number, transport, fragmented = frame[offset + 6], offset + 40, False
            for _ in range(8):
                if protocol_number not in (0, 43, 44, 51, 60):
                    break
                following = frame[transport]
                extlen = 8 if protocol_number == 44 else (frame[transport + 1] + (2 if protocol_number == 51 else 1)) * (4 if protocol_number == 51 else 8)
                if transport + extlen > offset + length or len(frame) < transport + extlen:
                    raise IndexError()
                fragmented |= protocol_number == 44
                protocol_number, transport = following, transport + extlen
            if protocol_number in (0, 43, 44, 51, 60):
                self.quality['unsupported_packets'] += 1
                return None
        else:
            self.quality['unsupported_packets'] += 1
            return None
        if original_length is not None and offset + length > original_length:
            raise IndexError()
        proto = {6: 'tcp', 17: 'udp', 1: 'icmp', 58: 'icmpv6'}.get(protocol_number, 'other')
        ports = b''
        if protocol_number in (6, 17) and not fragmented:
            if transport + 4 > offset + length or len(frame) < transport + 4:
                raise IndexError()
            ports = frame[transport:transport + 4]
        if not self.keep_remote(dst_ip if direction == 'up' else src_ip):
            return None
        # Canonicalise both directions without retaining endpoint addresses.
        endpoints = (src_ip + ports[:2], dst_ip + ports[2:])
        flow = bytes([protocol_number]) + b'|'.join(sorted(endpoints))
        return {'phone_id': self.token('phone-', station), 'observed_at': observed_at,
                'direction': direction, 'length': length, 'protocol': proto,
                'flow_id': self.token('flow-', flow)}
