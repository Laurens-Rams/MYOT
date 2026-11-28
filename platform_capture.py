"""Discover only the downstream sharing adapter. Never change network settings."""
import ipaddress
import json
import os
import re
import shutil
import subprocess
from pathlib import Path


def mac_capture_access():
    # Respect existing access only. Never chmod devices, change groups or install a daemon.
    return 'direct' if any(os.access(p,os.R_OK|os.W_OK) for p in Path('/dev').glob('bpf[0-9]*')) else 'sudo'


def executable(name):
    candidates = [os.environ.get('MYOT_' + name.upper()), shutil.which(name),
                  '/opt/homebrew/bin/' + name, '/usr/local/bin/' + name,
                  '/usr/sbin/' + name, '/sbin/' + name,
                  '/Applications/Wireshark.app/Contents/MacOS/' + name,
                  str(Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'Wireshark' / (name + '.exe'))]
    return next((str(p) for p in candidates if p and Path(p).is_file()), None)


def windows_topology(rows=None, interfaces=None):
    from airfield.wifi_support.capture_profile import make_profile
    if rows is None:
        script = '''Get-NetAdapter -IncludeHidden | Where-Object {$_.Status -eq 'Up'} | ForEach-Object {
          $a=$_; Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object {
            [PSCustomObject]@{description=$a.InterfaceDescription; guid=$a.InterfaceGuid.ToString(); mac=$a.MacAddress; ip=$_.IPAddress; prefix=$_.PrefixLength}
          }
        } | ConvertTo-Json -Compress'''
        raw = subprocess.check_output(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script], text=True, timeout=10)
        rows = json.loads(raw or '[]')
        if isinstance(rows, dict): rows = [rows]
    candidates = [r for r in rows if 'wi-fi direct' in r['description'].lower()
                  and ipaddress.ip_address(r['ip']).is_private and not r['ip'].startswith('169.254.')]
    if len(candidates) != 1:
        raise ValueError('Turn on Mobile hotspot, sharing Ethernet over Wi-Fi. The helper needs one active Wi-Fi Direct hotspot adapter.')
    r = candidates[0]
    dumpcap = executable('dumpcap')
    if not dumpcap: raise ValueError('Install Wireshark with Npcap and its command-line tools, then restart this helper.')
    if interfaces is None:
        interfaces = subprocess.check_output([dumpcap, '-D'], text=True, timeout=8)
    guid = r['guid'].strip('{}').lower()
    matching = [line for line in interfaces.splitlines() if guid in line.lower()]
    if len(matching) != 1:
        raise ValueError('Npcap cannot see the hotspot adapter. Restart the hotspot and helper. This Wi-Fi driver may not support capture.')
    interface = matching[0].split('. ', 1)[1].split(' ', 1)[0]
    gateway = r['mac'].replace('-', ':').lower()
    if not re.fullmatch(r'[0-9a-f]{2}(:[0-9a-f]{2}){5}', gateway):
        raise ValueError('The hotspot has no usable Ethernet address.')
    networks = [str(ipaddress.ip_network(f"{v['ip']}/{v['prefix']}", strict=False)) for v in rows]
    return dict(interface=interface, gateway=gateway, guest_interfaces=[f"{r['ip']}/{r['prefix']}"],
                profile=make_profile(networks, [v['ip'] for v in rows]))


def windows_command(topo):
    return [executable('dumpcap'), '-i', topo['interface'], '-y', 'EN10MB', '-P', '-p',
            '-s', '262144', '-B', '4', '-f', 'ether host ' + topo['gateway'] + ' and (ip or ip6)', '-w', '-']


def linux_topology(connections=None, addresses=None):
    """Only an active NetworkManager AP with IPv4 sharing; never a guessed NIC."""
    from airfield.wifi_support.capture_profile import make_profile
    if connections is None:
        nmcli = executable('nmcli')
        if not nmcli:
            raise ValueError('This Linux pilot needs an existing NetworkManager desktop hotspot.')
        def query(*args):
            return subprocess.check_output([nmcli, *args], text=True, timeout=5).strip()
        uuids = query('-t', '-f', 'UUID', 'connection', 'show', '--active').splitlines()
        connections = []
        for uuid in uuids:
            if not re.fullmatch(r'[0-9a-fA-F-]{36}', uuid):
                continue
            args = ('connection', 'show', 'uuid', uuid)
            if query('-g', 'connection.type', *args) != '802-11-wireless':
                continue
            connections.append(dict(mode=query('-g', '802-11-wireless.mode', *args),
                method=query('-g', 'ipv4.method', *args), interface=query('-g', 'GENERAL.DEVICES', *args)))
    candidates = [c for c in connections if c['mode'] == 'ap' and c['method'] == 'shared']
    if len(candidates) != 1:
        raise ValueError('Turn on one NetworkManager Wi-Fi hotspot sharing Ethernet. An ordinary Wi-Fi client connection cannot see the phone traffic.')
    interface = candidates[0]['interface']
    if interface == 'any' or not re.fullmatch(r'[a-zA-Z0-9_.-]{1,15}', interface):
        raise ValueError('The hotspot must expose one named network interface.')
    if addresses is None:
        ip = executable('ip')
        if not ip: raise ValueError('Install iproute2, then run setup again.')
        addresses = json.loads(subprocess.check_output([ip, '-j', 'address', 'show'], text=True, timeout=5))
    rows = [a for a in addresses if a.get('ifname') == interface]
    if len(rows) != 1 or rows[0].get('link_type') != 'ether' or 'UP' not in rows[0].get('flags', []):
        raise ValueError('The hotspot is not an active Ethernet-compatible interface. No cooked or monitor-mode fallback is used.')
    row = rows[0]
    if not any(a.get('family') == 'inet' for a in row.get('addr_info', [])):
        raise ValueError('The hotspot has no IPv4 address yet. Wait, then check again.')
    guest_interfaces = sorted(f"{a['local']}/{a['prefixlen']}" for a in row['addr_info']
                              if a.get('family') in ('inet', 'inet6'))
    gateway = row.get('address', '').lower()
    if not re.fullmatch(r'[0-9a-f]{2}(:[0-9a-f]{2}){5}', gateway):
        raise ValueError('The hotspot has no usable Ethernet address.')
    ips, networks = set(), set()
    for row in addresses:
        for a in row.get('addr_info', []):
            if a.get('family') not in ('inet', 'inet6'): continue
            ips.add(a['local'])
            networks.add(str(ipaddress.ip_network(f"{a['local']}/{a['prefixlen']}", strict=False)))
    return dict(interface=interface, gateway=gateway, guest_interfaces=guest_interfaces,
                profile=make_profile(sorted(networks), sorted(ips)))


def linux_command(topo, user):
    tcpdump = executable('tcpdump')
    if not tcpdump: raise ValueError('tcpdump is missing. Run myot setup.')
    return ['sudo', '-n', tcpdump, '-Z', user, '-i', topo['interface'],
            '-y', 'EN10MB', '--immediate-mode', '-n', '-p', '-U',
            '-s', '262144', '-B', '4096', '-w', '-',
            'ether host ' + topo['gateway'] + ' and (ip or ip6)']
