"""Wi-Fi frames from a single USB-trusted iPhone using Apple's RVI tools."""
import ipaddress
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys

from airfield.wifi_support.capture_profile import make_profile
from airfield.wifi_support.metadata import MAX_CAPTURE, read_exact

RVI = '/Library/Apple/usr/bin/rvictl'
PHONE = bytes.fromhex('020000000002')
GATEWAY = bytes.fromhex('020000000001')
# Ethernet, BSD null/loopback and raw IPv4/v6 link types in Apple PCAPNG.
LINK_OFFSETS = {0: 4, 1: 14, 12: 0, 101: 0, 108: 4, 228: 0, 229: 0, 65535: 0}


def devices():
    if sys.platform != 'darwin' or not Path(RVI).is_file():
        raise ValueError('iPhone over USB needs a Mac with Xcode’s device tools installed.')
    result = subprocess.run(['/usr/bin/xcrun', 'xcdevice', 'list', '--timeout', '2'],
                            capture_output=True, text=True, timeout=8)
    try:
        rows = json.loads(result.stdout)
    except ValueError:
        raise ValueError('Open Xcode once and install its device tools, then try again.') from None
    return [dict(key=r['identifier'], name=r.get('name') or 'iPhone', detail=r.get('modelName') or 'USB')
            for r in rows if not r.get('simulator') and r.get('available') is True
            and r.get('platform') == 'com.apple.platform.iphoneos' and r.get('interface') == 'usb'
            and re.fullmatch(r'[0-9a-fA-F-]{24,45}', r.get('identifier', ''))]


def topology():
    # Exclude the Mac's attached networks, including globally addressed IPv6 LANs.
    raw = subprocess.check_output(['/sbin/ifconfig', '-a'], text=True, timeout=3)
    addresses, networks = set(), set()
    for addr, mask in re.findall(r'\binet ([\d.]+) netmask (0x[\da-fA-F]+)', raw):
        iface = ipaddress.ip_interface(addr + '/' + str(ipaddress.IPv4Address(int(mask, 16))))
        addresses.add(str(iface.ip)); networks.add(str(iface.network))
    for addr, prefix in re.findall(r'\binet6 ([0-9a-fA-F:]+)(?:%\S+)? prefixlen (\d+)', raw):
        iface = ipaddress.ip_interface(addr + '/' + prefix)
        addresses.add(str(iface.ip)); networks.add(str(iface.network))
    return dict(gateway=GATEWAY.hex(':'), profile=make_profile(sorted(networks), sorted(addresses)))


def interfaces():
    result = subprocess.run([RVI, '-l'], capture_output=True, text=True, timeout=4)
    return {udid.lower(): name for udid, name in re.findall(
        r'\[\d+\] ([0-9a-fA-F-]{24,45}) with interface (rvi\d+)\b', result.stdout + result.stderr)}


def start_interface(udid):
    existing = interfaces().get(udid.lower())
    if existing:
        return existing, False
    result = subprocess.run([RVI, '-s', udid], capture_output=True, text=True, timeout=6)
    match = re.search(r'\[SUCCEEDED\]\s+with interface\s+(rvi\d+)\b', result.stdout + result.stderr)
    if not match:
        raise ValueError('Unlock the iPhone, trust this Mac and reconnect the cable.')
    return match[1], True


def stop_interface(udid):
    subprocess.run([RVI, '-x', udid], capture_output=True, timeout=5)


def capture(interface, user):
    if not re.fullmatch(r'rvi\d+', interface):
        raise ValueError('The iPhone interface is unavailable.')
    args = ['/usr/sbin/tcpdump', '-i', interface, '-P', '--immediate-mode', '-n', '-U',
            '-Q', 'if=en0', '-s', '262144', '-w', '-']
    if os.environ.get('MYOT_CAPTURE_MODE') == 'direct':
        return args
    return ['/usr/bin/sudo', '-n', args[0], '-Z', user, *args[1:]]


def options(data, endian):
    values = {}
    while len(data) >= 4:
        code, size = struct.unpack_from(endian + 'HH', data)
        if not code:
            break
        if size > len(data) - 4:
            raise ValueError('Incomplete iPhone capture option.')
        values[code] = data[4:4 + size]
        data = data[4 + ((size + 3) & ~3):]
    return values


def wifi_packets(stream, profile):
    # Apple writes one IDB per original phone interface, with per-packet direction.
    endian, interfaces = '<', []
    local = tuple(ipaddress.ip_network(n) for n in profile['local_networks'])
    while True:
        prefix = read_exact(stream, 8, eof_ok=True)
        if prefix is None:
            return
        section = prefix[:4] == b'\x0a\x0d\x0d\x0a'
        initial = read_exact(stream, 4) if section else b''
        if section:
            if initial not in (b'\x4d\x3c\x2b\x1a', b'\x1a\x2b\x3c\x4d'):
                raise ValueError('Unsupported iPhone capture format.')
            endian = '<' if initial[0] == 0x4d else '>'
            interfaces.clear()
        kind, size = struct.unpack(endian + 'II', prefix)
        if size < 12 + len(initial) or size > MAX_CAPTURE + 65536 or size % 4:
            raise ValueError('Invalid iPhone capture block.')
        rest = initial + read_exact(stream, size - 8 - len(initial))
        if struct.unpack(endian + 'I', rest[-4:])[0] != size:
            raise ValueError('Incomplete iPhone capture block.')
        data = rest[:-4]
        if kind == 1:
            if len(data) < 8:
                raise ValueError('Incomplete iPhone interface information.')
            link = struct.unpack_from(endian + 'H', data)[0]
            opts = options(data[8:], endian)
            precision = opts.get(9, b'\x06')[0]
            scale = (2 if precision & 128 else 10) ** (precision & 127)
            interfaces.append((opts.get(2, b'').rstrip(b'\0'), link, scale))
        if kind != 6 or len(data) < 20:
            continue
        index, high, low, included, original = struct.unpack_from(endian + 'IIIII', data)
        if index >= len(interfaces) or included > MAX_CAPTURE or included != original or 20 + included > len(data):
            continue
        name, link, scale = interfaces[index]
        if name != b'en0' or link not in LINK_OFFSETS:
            continue
        packet = data[20:20 + included]
        offset = LINK_OFFSETS[link]
        if link == 1 and packet[12:14] not in (b'\x08\0', b'\x86\xdd'):
            continue
        ip = packet[offset:]
        if len(ip) < 20 or ip[0] >> 4 not in (4, 6):
            continue
        ipv4 = ip[0] >> 4 == 4
        if not ipv4 and len(ip) < 40:
            continue
        if link == 65535:
            # Apple tcpdump can emit 0xffff for a raw-IP interface. Only
            # accept it when the complete datagram identifies its own length.
            if ipv4:
                total = int.from_bytes(ip[2:4], 'big')
                if not 20 <= (ip[0] & 15) * 4 <= total:
                    continue
            else:
                total = 40 + int.from_bytes(ip[4:6], 'big')
            if total != len(ip):
                continue
        opts = options(data[20 + ((included + 3) & ~3):], endian)
        flags = int.from_bytes(opts.get(2, b''), 'little' if endian == '<' else 'big') & 3
        if flags not in (1, 2):
            # Some iOS versions omit direction. Only use an unambiguous LAN endpoint.
            src, dst = (ip[12:16], ip[16:20]) if ipv4 else (ip[8:24], ip[24:40])
            src_local, dst_local = [any(ipaddress.ip_address(a) in n for n in local) for a in (src, dst)]
            if src_local == dst_local:
                continue
            flags = 2 if src_local else 1
        header = (GATEWAY + PHONE if flags == 2 else PHONE + GATEWAY) + (b'\x08\0' if ipv4 else b'\x86\xdd')
        frame = header + ip
        yield ((high << 32) + low) / scale, frame, len(frame)
