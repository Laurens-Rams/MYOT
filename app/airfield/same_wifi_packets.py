"""Bounded local transport and one-phone Ethernet selection. No packet storage."""
import copy
from collections import deque
import ipaddress
import json
import struct
import threading
import time

from .wifi_support.metadata import MAX_CAPTURE, MAGIC, read_exact
from .wifi_support.capture_profile import make_profile
from .same_wifi_network import mac_bytes

METHODS = {
    'arp_ndp': 'IPv4 replies + IPv6',
    'arp_request_ndp': 'IPv4 requests + IPv6',
    'arp_both': 'IPv4 only',
    'ndp_only': 'IPv6 only',
}
MAX_MESSAGE = MAX_CAPTURE + 16
LEGS = ('phone_to_mac', 'mac_to_router', 'router_to_mac', 'mac_to_phone')


def format_header(header):
    if len(header) != 24 or header[:4] not in MAGIC:
        raise ValueError('Expected classic Ethernet PCAP 2.4.')
    endian, _ = MAGIC[header[:4]]
    major, minor, _, _, snap, link = struct.unpack(endian+'HHiIII', header[4:])
    if (major, minor, link) != (2, 4, 1) or not 54 <= snap <= MAX_CAPTURE:
        raise ValueError('Expected Ethernet PCAP 2.4 with bounded snapshots.')
    return dict(format='pcap', version='2.4', linktype=link, snaplen=snap)


def message(kind, payload):
    if kind not in (b'J', b'P') or len(payload) > MAX_MESSAGE:
        raise ValueError('Invalid local capture message.')
    return kind + struct.pack('!I', len(payload)) + payload


def read_message(stream):
    header = read_exact(stream, 5, eof_ok=True)
    if header is None:
        return None, None
    size = struct.unpack('!I', header[1:])[0]
    if header[:1] not in (b'J', b'P') or size > MAX_MESSAGE:
        raise ValueError('Invalid local capture message.')
    return header[:1], read_exact(stream, size)


def json_message(value):
    return message(b'J', json.dumps(value, allow_nan=False).encode())


def packet_message(stamp, frame, original):
    return message(b'P', struct.pack('!dI', stamp, original)+frame)


def ip_header(frame):
    """Only IP envelope fields; no application payload or transport assumptions."""
    if len(frame) < 34:
        return None
    if frame[12:14] == b'\x08\x00' and frame[14] >> 4 == 4:
        size = struct.unpack('!H', frame[16:18])[0]
        ihl = (frame[14] & 15)*4
        if ihl < 20 or size < ihl or len(frame) < 14+size:
            return None
        return 'ipv4', str(ipaddress.IPv4Address(frame[26:30])), str(ipaddress.IPv4Address(frame[30:34]))
    if frame[12:14] == b'\x86\xdd' and len(frame) >= 54 and frame[14] >> 4 == 6:
        size = struct.unpack('!H', frame[18:20])[0]
        if not size or len(frame) < 54+size:
            return None
        return 'ipv6', str(ipaddress.IPv6Address(frame[22:38])), str(ipaddress.IPv6Address(frame[38:54]))
    return None


def profile_for(topo, v6, raw):
    # Include every local prefix so global IPv6 LAN traffic cannot look like
    # Internet activity. IPv6 prefixes are not assumed to be /64.
    import re
    networks, addresses = {topo['network']}, {topo['address'], topo['router']}
    for line in raw.splitlines():
        v4 = re.match(r'\s*inet (\S+) netmask (0x[0-9a-f]+)', line)
        v6line = re.match(r'\s*inet6 (\S+) prefixlen (\d+)', line)
        if v4:
            addr, mask = v4.groups()
            prefix = str(ipaddress.IPv4Address(int(mask, 16)))
        elif v6line:
            addr, prefix = v6line.groups()
            addr = addr.split('%')[0]
        else:
            continue
        addresses.add(addr)
        networks.add(str(ipaddress.ip_network(f'{addr}/{prefix}', strict=False)))
    if v6.get('router'):
        addresses.add(v6['router'])
    return make_profile(sorted(networks), sorted(addresses))


class Selection:
    """Attribute only the selected phone; classify each packet on ONE leg.

    Forwarded duplicates are counted separately for diagnosis, never sent to
    PhoneStream. Counters are observations, not proof of end-to-end delivery.
    """
    def __init__(self, topo, phone, phone_mac, router_mac, v6, profile):
        self.topo, self.phone = topo, phone
        self.mac, self.own = mac_bytes(phone_mac), mac_bytes(topo['mac'])
        self.routers = {mac_bytes(router_mac)}
        if v6.get('router_mac'):
            self.routers.add(mac_bytes(v6['router_mac']))
        self.addresses = set(v6.get('phone_addresses', []))
        self.local = [ipaddress.ip_network(n) for n in profile['local_networks']]
        self.local_addresses = set(profile['local_addresses'])
        self.counts = {family: {leg: 0 for leg in LEGS} for family in ('ipv4', 'ipv6')}
        self.arp_queries = dict(phone=0, router=0)
        self.filtered = 0
        self.lock = threading.RLock()
        self.recent = deque(maxlen=6)

    def remote(self, address):
        ip = ipaddress.ip_address(address)
        return (ip.is_global and not ip.is_multicast and address not in self.local_addresses
                and not any(ip in net for net in self.local if ip.version == net.version))

    def offer(self, frame):
        with self.lock:
            parsed = ip_header(frame)
            if parsed is None:
                return None
            family, src, dst = parsed
            eth_dst, eth_src = frame[:6], frame[6:12]
            if family == 'ipv6' and eth_src == self.mac:
                addr = ipaddress.ip_address(src)
                if not (addr.is_multicast or addr.is_unspecified or addr.is_loopback) and src not in self.addresses:
                    if len(self.addresses) >= 8:
                        raise ValueError('The phone exceeded the eight-address IPv6 test limit.')
                    self.addresses.add(src)
            owns = lambda ip: ip == self.phone if family == 'ipv4' else ip in self.addresses
            leg = None
            if owns(src) and self.remote(dst):
                if eth_src == self.mac and eth_dst == self.own:
                    leg = 'phone_to_mac'
                elif eth_src == self.own and eth_dst in self.routers:
                    leg = 'mac_to_router'
            elif owns(dst) and self.remote(src):
                if eth_src in self.routers and eth_dst == self.own:
                    leg = 'router_to_mac'
                elif eth_src == self.own and eth_dst == self.mac:
                    leg = 'mac_to_phone'
            if leg:
                self.counts[family][leg] += 1
                second = int(time.monotonic())
                if not self.recent or self.recent[-1][0] != second:
                    self.recent.append((second, {f: dict.fromkeys(LEGS, 0) for f in ('ipv4', 'ipv6')}))
                self.recent[-1][1][family][leg] += 1
            else:
                self.filtered += 1
            return leg if leg in ('phone_to_mac', 'mac_to_phone') else None

    def arp_peer(self, frame):
        if (len(frame) < 42 or frame[12:14] != b'\x08\x06'
                or frame[14:22] != b'\x00\x01\x08\x00\x06\x04\x00\x01'
                or frame[6:12] != frame[22:28]):
            return None
        src, dst = str(ipaddress.IPv4Address(frame[28:32])), str(ipaddress.IPv4Address(frame[38:42]))
        peer = None
        if frame[6:12] == self.mac and src == self.phone and dst == self.topo['router']:
            peer = 'phone'
        elif frame[6:12] in self.routers and src == self.topo['router'] and dst == self.phone:
            peer = 'router'
        if peer:
            with self.lock:
                self.arp_queries[peer] += 1
        return peer

    def snapshot(self):
        with self.lock:
            recent = {family: dict.fromkeys(LEGS, 0) for family in self.counts}
            after = time.monotonic()-5
            for stamp, rows in self.recent:
                if stamp > after:
                    for family, row in rows.items():
                        for leg, value in row.items(): recent[family][leg] += value
            return dict(paths=copy.deepcopy(self.counts), arp_queries=dict(self.arp_queries),
                        recent_paths=recent, ipv6_addresses=len(self.addresses), filtered_packets=self.filtered)


def capture_command(topo, phone, selected_mac, gateway_mac, v6, user):
    # Real Ethernet only, no monitor mode/any device. Own-router frames supply
    # forwarding counters; non-selected IPs are discarded inside the helper.
    routers = {gateway_mac, v6.get('router_mac', gateway_mac)}
    for mac in (selected_mac, topo['mac'], *routers):
        mac_bytes(mac)
    peers = ' or '.join('ether host '+mac for mac in sorted(routers))
    bpf = (f'(ether host {selected_mac} and (ip or ip6 or arp)) or '
           f'(arp and host {phone}) or '
           f'(ether host {topo["mac"]} and ({peers}) and ((ip and host {phone}) or ip6))')
    return ['/usr/sbin/tcpdump', '-i', topo['interface'], '-y', 'EN10MB',
            '--immediate-mode', '-n', '-p', '-U', '-s', str(MAX_CAPTURE),
            '-B', '4096', '-Z', user, '-w', '-', bpf]
