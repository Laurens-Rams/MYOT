"""One-phone experimental forwarding, adapted from the November 28 live pilot.

No NAT, firewall rules, routes, DHCP, DNS, Wi-Fi mode changes or scans.
Forwarding flags are temporary; unicast neighbour repair precedes restoration.
"""
import copy
import ctypes
import ipaddress
import re
import struct
import subprocess
import threading
import time

TARGET = '1.1.1.1'
TARGETS = {'ipv6': '2606:4700:4700::1001'}
NETWORK_FIELDS = ('interface', 'mac', 'address', 'mask', 'network', 'router')
IPV6_METHODS = ('arp_ndp', 'ndp_only', 'arp_request_ndp')
TWOWAY_ARP_METHODS = ('arp_both', 'arp_ndp', 'arp_request_ndp')

def command(args, text=None):
    r=subprocess.run(args,input=text,text=True,capture_output=True,timeout=8)
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout).strip()[:500] or 'Command failed: '+args[0])
    return r.stdout


def active_sharing(raw):
    return any('status: active' in b and re.search(r'member: ap\d+\b',b)
        for b in re.split(r'(?m)(?=^[a-zA-Z][a-zA-Z0-9]*: flags=)',raw))


def wifi_topology(run=command):
    ports=run(['/usr/sbin/networksetup','-listallhardwareports'])
    interfaces=re.findall(r'Hardware Port: (?:Wi-Fi|AirPort)\nDevice: (en\d+)',ports)
    if len(interfaces)!=1:raise ValueError('Expected one built-in Wi-Fi interface. Nothing changed.')
    interface=interfaces[0]
    raw=run(['/sbin/ifconfig','-a'])
    blocks={b.split(':',1)[0]:b for b in re.split(r'(?m)(?=^[a-zA-Z][a-zA-Z0-9]*: flags=)',raw) if ': flags=' in b}
    if active_sharing(raw):
        raise ValueError('Internet Sharing is active. This separate test will not stop it. Leave your working session intact; run this later with ordinary Wi-Fi.')
    block=blocks.get(interface,'')
    ipv4=re.search(r'\binet (\d+\.\d+\.\d+\.\d+) netmask (0x[0-9a-f]+)',block)
    mac=re.search(r'\bether ([0-9a-f:]{17})',block)
    if not ipv4 or not mac or 'status: active' not in block:raise ValueError('Connect this Mac to your ordinary home Wi-Fi first. Nothing changed.')
    addr,mask=ipv4.groups();mask=str(ipaddress.IPv4Address(int(mask,16)))
    network=ipaddress.IPv4Network((addr,mask),strict=False)
    if not ipaddress.IPv4Address(addr).is_private or network.num_addresses>1024:
        raise ValueError('This pilot expects a small private home network.')
    route=run(['/sbin/route','-n','get',TARGET])
    device=re.search(r'^\s*interface: (\S+)',route,re.M)
    gateway=re.search(r'^\s*gateway: (\d+\.\d+\.\d+\.\d+)',route,re.M)
    if not device or device[1]!=interface or not gateway:
        raise ValueError('The test destination must already use the Mac’s Wi-Fi connection. No route or cable setting was changed.')
    router=str(ipaddress.IPv4Address(gateway[1]))
    if ipaddress.IPv4Address(router) not in network or router==addr:
        raise ValueError('Unexpected home Wi-Fi router address.')
    ipv6=any(not ipaddress.IPv6Address(a.split('%')[0]).is_link_local for a in re.findall(r'\binet6 (\S+)',block))
    return dict(interface=interface,mac=mac[1],address=addr,mask=mask,network=str(network),router=router,ipv6=ipv6)


def validate_phone(value,topo):
    phone=ipaddress.IPv4Address(value)
    net=ipaddress.IPv4Network(topo['network'])
    if phone not in net or str(phone) in (topo['address'],topo['router']) or phone in (net.network_address,net.broadcast_address):
        raise ValueError('Use the phone’s current IPv4 address on this same home Wi-Fi, not the Mac or router address.')
    return str(phone)


root_command = command
original_validate_phone = validate_phone

def network_changes(before, after):
    # IPv6 availability alone can change during SLAAC. Each IPv6 stage checks
    # its actual route/neighbours independently; the IPv4 identity must match.
    return {key: (before.get(key), after.get(key)) for key in NETWORK_FIELDS
            if before.get(key) != after.get(key)}


def require_same_network(before, after):
    changes = network_changes(before, after)
    if changes:
        detail = '; '.join(f'{key}: {old} → {new}' for key, (old, new) in changes.items())
        raise RuntimeError('The Wi-Fi network changed: '+detail+'. Wait for the connection to settle, then restart.')


def validate_phone(value, topo):
    try:
        return original_validate_phone(value, topo)
    except ValueError:
        try:
            phone = str(ipaddress.IPv4Address(value))
        except ValueError:
            raise ValueError('Enter a plain IPv4 address, such as 192.168.1.244.') from None
        if phone == topo['address']:
            why = 'That is this Mac’s address.'
        elif phone == topo['router']:
            why = 'That is the home router’s address.'
        else:
            why = 'That is not a usable phone address on the Mac’s current subnet.'
        raise ValueError(f'{why} Mac: {topo["address"]}; router: {topo["router"]}; network: {topo["network"]}. '
                         'Read the phone’s current IPv4 address on this same Wi-Fi.') from None


def mac_bytes(value):
    parts = value.split(':')
    if len(parts) != 6 or any(not re.fullmatch('[0-9a-fA-F]{1,2}', p) for p in parts):
        raise ValueError('Invalid Ethernet address')
    result = bytes(int(p, 16) for p in parts)
    if result[0] & 1 or result == bytes(6):
        raise ValueError('A unicast Ethernet address is required')
    return result


def normal_mac(value):
    return ':'.join(f'{b:02x}' for b in mac_bytes(value))


def arp_mapping(ether_source, destination, claimed_ip, claimed_mac, receiver_ip):
    """Unicast reply only. The claimed mapping can be genuine (repair) or temporary."""
    dest, src, claim = map(mac_bytes, (destination, ether_source, claimed_mac))
    body = struct.pack('!HHBBH', 1, 0x0800, 6, 4, 2)
    body += claim + ipaddress.IPv4Address(claimed_ip).packed
    body += dest + ipaddress.IPv4Address(receiver_ip).packed
    return (dest + src + b'\x08\x06' + body).ljust(60, b'\0')


def arp_request_mapping(ether_source, destination, claimed_ip, claimed_mac, receiver_ip):
    """Unicast ARP request to one known peer; no broadcast or address-conflict probe."""
    frame = bytearray(arp_mapping(ether_source, destination, claimed_ip, claimed_mac, receiver_ip))
    frame[20:22] = b'\x00\x01'
    frame[32:38] = bytes(6)  # Unknown target hardware field, known unicast Ethernet recipient.
    return bytes(frame)


def checksum(data):
    data += b'\0' if len(data) % 2 else b''
    total = sum(struct.unpack('!'+str(len(data)//2)+'H', data))
    while total >> 16:
        total = (total & 0xffff) + (total >> 16)
    return (~total) & 0xffff


def ndp_mapping(ether_source, destination, claimed_ip, claimed_mac, receiver_ip, router):
    """Spoofed unicast NA, hop-limit 255, solicited/override flags. Never an RA/RS.

    The solicited bit claims reachability, as part of this controlled spoofing
    experiment; it is not evidence that a real neighbour solicitation occurred.
    Keeping it clear can leave a neighbour in PROBE until its cache expires.
    """
    dest, src, claim = map(mac_bytes, (destination, ether_source, claimed_mac))
    source, receiver = map(ipaddress.IPv6Address, (claimed_ip, receiver_ip))
    if any(a.is_multicast or a.is_unspecified or a.is_loopback for a in (source, receiver)):
        raise ValueError('Only known unicast IPv6 neighbours may be used')
    flags = 0x60000000 | (0x80000000 if router else 0)  # S/O and optionally R; unicast only.
    body = struct.pack('!BBHI', 136, 0, 0, flags) + source.packed + b'\x02\x01' + claim
    pseudo = source.packed + receiver.packed + struct.pack('!I3xB', len(body), 58)
    body = body[:2] + struct.pack('!H', checksum(pseudo+body)) + body[4:]
    header = struct.pack('!IHBB', 6 << 28, len(body), 58, 255) + source.packed + receiver.packed
    return dest + src + b'\x86\xdd' + header + body


def neighbours(raw, interface):
    found = {}
    for line in raw.splitlines():
        parts = line.split()
        if len(parts) < 3 or parts[2] != interface:
            continue
        try:
            addr = ipaddress.IPv6Address(parts[0].split('%')[0])
            mac = normal_mac(parts[1])
            if not (addr.is_unspecified or addr.is_multicast or addr.is_loopback):
                found[str(addr)] = mac
        except ValueError:
            pass
    return found


def router_mac(topo, run=root_command):
    raw = run(['/usr/sbin/arp', '-n', topo['router']])
    match = re.search(r'\('+re.escape(topo['router'])+r'\) at ([0-9a-fA-F:]+) on '+re.escape(topo['interface'])+r'\b', raw)
    if not match:
        raise RuntimeError('Home router Ethernet address is unavailable')
    return normal_mac(match[1])


def ipv6_info(topo, selected_mac, run=root_command):
    """Read-only IPv6 discovery, limited to the chosen MAC and current next hop."""
    info = dict(available=False, reason=None, phone_addresses=[])
    try:
        route = run(['/sbin/route', '-n', 'get', '-inet6', TARGETS['ipv6']])
        interface = re.search(r'^\s*interface: (\S+)', route, re.M)
        gateway = re.search(r'^\s*gateway: (\S+)', route, re.M)
        if not interface or interface[1] != topo['interface'] or not gateway:
            raise ValueError('IPv6 uses a different interface or has no gateway')
        router = ipaddress.IPv6Address(gateway[1].split('%')[0])
        if not router.is_link_local:
            raise ValueError('This pilot requires a link-local IPv6 next hop')
        table = neighbours(run(['/usr/sbin/ndp', '-an']), topo['interface'])
        rmac = table.get(str(router))
        if not rmac or rmac in (selected_mac, topo['mac']):
            raise ValueError('The real IPv6 router neighbour is not known')
        addresses = sorted(ip for ip, mac in table.items() if mac == selected_mac)
        if len(addresses) > 8:
            raise ValueError('Too many IPv6 addresses for this bounded pilot')
        info.update(available=True, router=str(router), router_mac=rmac, phone_addresses=addresses)
    except (RuntimeError, ValueError) as exc:
        info['reason'] = str(exc)
    return info


class Injector:
    def __init__(self, interface):
        if not re.fullmatch(r'en\d+', interface):
            raise ValueError('Only the detected Wi-Fi interface is allowed')
        self.lib = ctypes.CDLL('/usr/lib/libpcap.A.dylib')
        self.lib.pcap_open_live.argtypes = [ctypes.c_char_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_char_p]
        self.lib.pcap_open_live.restype = ctypes.c_void_p
        self.lib.pcap_datalink.argtypes = [ctypes.c_void_p]
        self.lib.pcap_datalink.restype = ctypes.c_int
        self.lib.pcap_inject.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t]
        self.lib.pcap_inject.restype = ctypes.c_int
        self.lib.pcap_geterr.argtypes = [ctypes.c_void_p]
        self.lib.pcap_geterr.restype = ctypes.c_char_p
        self.lib.pcap_close.argtypes = [ctypes.c_void_p]
        err = ctypes.create_string_buffer(256)
        self.handle = self.lib.pcap_open_live(interface.encode(), 128, 0, 50, err)
        if not self.handle:
            raise RuntimeError(err.value.decode(errors='replace'))
        if self.lib.pcap_datalink(self.handle) != 1:
            self.close()
            raise RuntimeError('Ethernet injection is unavailable in normal Wi-Fi mode')

    def send(self, frame):
        # No broadcast/multicast frame can leave this helper.
        mac_bytes(':'.join(f'{b:02x}' for b in frame[:6]))
        if len(frame) > 128 or frame[12:14] not in (b'\x08\x06', b'\x86\xdd'):
            raise ValueError('Unexpected neighbour announcement')
        if frame[12:14] == b'\x86\xdd' and (frame[20] != 58 or frame[54] != 136):
            raise ValueError('Only IPv6 neighbour advertisements are permitted')
        buf = ctypes.create_string_buffer(frame)
        if self.lib.pcap_inject(self.handle, buf, len(frame)) != len(frame):
            raise RuntimeError('Neighbour announcement failed: '+self.lib.pcap_geterr(self.handle).decode(errors='replace'))

    def close(self):
        if self.handle:
            self.lib.pcap_close(self.handle)
            self.handle = None


class Flags:
    """Save/restore only forwarding flags; no routing-table or firewall edits."""
    def __init__(self, ipv6=False, run=root_command, ipv4=True):
        self.run = run
        self.wanted = [('net.inet.ip.redirect', '0'), ('net.inet.ip.forwarding', '1')] if ipv4 else []
        if ipv6:
            self.wanted += [('net.inet6.ip6.redirect', '0'), ('net.inet6.ip6.forwarding', '1')]
        self.original, self.changed = {}, []

    def prepare(self):
        for key, _ in self.wanted:
            value = self.run(['/usr/sbin/sysctl', '-n', key]).strip()
            if value not in ('0', '1'):
                raise RuntimeError('Unknown forwarding setting: '+key)
            self.original[key] = value

    def start(self):
        for key, value in self.wanted:
            if self.original[key] != value:
                self.changed.append((key, value))
                self.run(['/usr/sbin/sysctl', '-w', key+'='+value])
        self.check()

    def check(self):
        for key, value in self.wanted:
            if self.run(['/usr/sbin/sysctl', '-n', key]).strip() != value:
                raise RuntimeError('Forwarding setting changed: '+key)

    def cleanup(self):
        errors = []
        for key, ours in reversed(self.changed):
            try:
                value = self.run(['/usr/sbin/sysctl', '-n', key]).strip()
                if value == self.original[key]:
                    continue
                if value != ours or active_sharing(self.run(['/sbin/ifconfig', '-a'])):
                    raise RuntimeError('New network setting/service detected; left intact: '+key)
                self.run(['/usr/sbin/sysctl', '-w', key+'='+self.original[key]])
                if self.run(['/usr/sbin/sysctl', '-n', key]).strip() != self.original[key]:
                    raise RuntimeError('Could not restore '+key)
            except Exception as exc:
                errors.append(str(exc))
        return dict(verified=not errors, errors=errors)


class Stage:
    def __init__(self, name, topo, phone, selected_mac, gateway_mac, v6,
                 run=root_command, inject_class=Injector, pause=time.sleep):
        if name not in ('ndp_only',) + TWOWAY_ARP_METHODS:
            raise ValueError('Not an active method')
        self.name, self.topo, self.phone = name, topo, phone
        self.mac, self.gateway_mac, self.v6 = selected_mac, gateway_mac, copy.deepcopy(v6)
        self.run, self.inject_class, self.pause = run, inject_class, pause
        self.route = Flags(name in IPV6_METHODS, run, ipv4=name != 'ndp_only')
        self.injector = None
        self.announced = False
        self.sent = self.repairs = 0
        self.repaired = None
        self.send_lock = threading.RLock()
        self.active = False
        self.arp_responses = dict(phone=0, router=0)
        self.arp_control_requests_sent = 0

    def frames(self, repair=False):
        t, p, r, own = self.topo, self.mac, self.gateway_mac, self.topo['mac']
        phone_packet = arp_request_mapping if self.name == 'arp_request_ndp' and not repair else arp_mapping
        frames = [] if self.name == 'ndp_only' else [phone_packet(own, p, t['router'], r if repair else own, self.phone)]
        if self.name in TWOWAY_ARP_METHODS:
            frames += [arp_mapping(own, r, self.phone, p if repair else own, t['router'])]
        if self.name in IPV6_METHODS:
            for addr in self.v6['phone_addresses']:
                frames += [ndp_mapping(own, p, self.v6['router'], self.v6['router_mac'] if repair else own, addr, True),
                           ndp_mapping(own, self.v6['router_mac'], addr, p if repair else own, self.v6['router'], False)]
        return frames

    def start(self):
        if self.name in IPV6_METHODS and not self.v6['available']:
            raise RuntimeError('IPv6 neighbours are unavailable; skip this method')
        self.route.prepare()
        self.injector = self.inject_class(self.topo['interface'])
        self.route.start()  # Forwarding is verified before the first redirect announcement.
        if self.name == 'arp_request_ndp':
            # Truthful one-peer control: can this Mac's normal ARP request reach
            # the phone? Its reply is distinguished from the router-address claim.
            self.injector.send(arp_request_mapping(self.topo['mac'], self.mac,
                self.topo['address'], self.topo['mac'], self.phone))
            self.arp_control_requests_sent += 1
        self.active = True
        self.tick()

    def tick(self):
        with self.send_lock:
            if not self.active:
                return
            self.announced = True  # Even a partial send failure must attempt repair.
            for frame in self.frames():
                self.injector.send(frame)
                self.sent += 1

    def respond_arp(self, peer):
        with self.send_lock:
            if not self.active or self.name == 'ndp_only':
                return
            if peer == 'phone':
                frame = arp_mapping(self.topo['mac'], self.mac, self.topo['router'], self.topo['mac'], self.phone)
            elif peer == 'router' and self.name in TWOWAY_ARP_METHODS:
                frame = arp_mapping(self.topo['mac'], self.gateway_mac, self.phone, self.topo['mac'], self.topo['router'])
            else:
                return
            self.announced = True
            self.injector.send(frame)
            self.sent += 1
            self.arp_responses[peer] += 1

    def cleanup(self):
        if self.repaired is not None:
            return self.repaired
        with self.send_lock:
            self.active = False
        errors = []
        if self.announced and self.injector:
            # Forwarding stays available while genuine neighbour mappings are advertised.
            try:
                repair_frames = self.frames(repair=True)
            except Exception as exc:
                repair_frames = []
                errors.append(str(exc))
            for _ in range(4):
                for frame in repair_frames:
                    try:
                        self.injector.send(frame)
                        self.repairs += 1
                    except Exception as exc:
                        errors.append(str(exc))
                self.pause(0.5)
            self.pause(1)
        try:
            system = self.route.cleanup()
        except Exception as exc:
            system = dict(verified=False, errors=[str(exc)])
        if self.injector:
            try:
                self.injector.close()
            except Exception as exc:
                errors.append(str(exc))
        self.repaired = dict(mac_settings=system, repair_announcements_sent=self.repairs,
                             repair_errors=errors, remote_cache_verified=False,
                             reactive_arp_responses=self.arp_responses.copy(),
                             arp_control_requests_sent=self.arp_control_requests_sent,
                             advertised_phone_ipv6=self.v6.get('phone_addresses',[]) if self.name in IPV6_METHODS else [],
                             verified=system['verified'] and not errors)
        return self.repaired


def phone_mac(topo, phone, run=root_command):
    raw = run(['/usr/sbin/arp', '-n', phone])
    pattern = r'\(' + re.escape(phone) + r'\) at ([0-9a-fA-F:]+) on ' + re.escape(topo['interface']) + r'\b'
    match = re.search(pattern, raw)
    if not match:
        raise RuntimeError('Phone neighbour entry not ready. Wake the selected phone on this Wi-Fi and try again.')
    parts = match[1].split(':')
    if len(parts) != 6 or any(not re.fullmatch(r'[0-9a-fA-F]{1,2}', part) for part in parts):
        raise RuntimeError('Invalid phone neighbour address.')
    mac = ':'.join(part.lower().zfill(2) for part in parts)
    if int(parts[0], 16) & 1 or mac in ('00:00:00:00:00:00', topo['mac']):
        raise RuntimeError('Unexpected phone neighbour address.')
    try:
        router = run(['/usr/sbin/arp', '-n', topo['router']])
    except RuntimeError:
        # One known-router reachability probe populates ARP if the Mac has been idle.
        # There is no subnet scan and no route/ARP-table rewrite.
        try:
            run(['/sbin/ping', '-n', '-c', '1', '-W', '500', '-t', '1', topo['router']])
        except RuntimeError:
            pass  # A router may ignore ICMP but still answer ARP.
        router = run(['/usr/sbin/arp', '-n', topo['router']])
    router_match = re.search(r' at ([0-9a-fA-F:]+) on ', router)
    if router_match and ':'.join(p.lower().zfill(2) for p in router_match[1].split(':')) == mac:
        raise RuntimeError('The router is proxying the phone address; this test cannot attribute IPv6 safely.')
    return mac

