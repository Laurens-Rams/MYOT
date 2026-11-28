"""Read an OpenWrt LAN through the owner's existing SSH access."""
import ipaddress
import re
import shlex
import shutil
import subprocess
import sys

from airfield.wifi_support.capture_profile import make_profile
from airfield.wifi_support.metadata import mac_bytes

# iw reports current associations. Leases supply display names only.
INVENTORY = r'''
set -e
command -v iw >/dev/null && command -v tcpdump >/dev/null && command -v ubus >/dev/null || exit 40
lan=$(ubus call network.interface.lan status | jsonfilter -e '@.l3_device')
[ -n "$lan" ] && [ -r "/sys/class/net/$lan/address" ] || exit 41
printf 'LAN %s %s\n' "$lan" "$(cat "/sys/class/net/$lan/address")"
ip addr show dev "$lan" | awk '$1=="inet" || $1=="inet6" {print "ADDR", $2}'
client=${SSH_CONNECTION%% *}
ip neigh show dev "$lan" | awk -v client="$client" '$1==client {for(i=1;i<NF;i++) if($i=="lladdr") print "SELF", $(i+1)}'
if [ -r /tmp/dhcp.leases ]; then
  awk -v client="$client" '{print "LEASE", $2, $3, $4; if ($3==client) print "SELF", $2}' /tmp/dhcp.leases
fi
for radio in $(iw dev | awk '$1=="Interface" {print $2}'); do
  [ -e "/sys/class/net/$lan/brif/$radio" ] || [ "$lan" = "$radio" ] || continue
  iw dev "$radio" info | awk '$1=="type" && $2=="AP" {found=1} END {exit !found}' || continue
  iw dev "$radio" station dump | awk '$1=="Station" {print "STA", $2}'
done
'''


def router_address(value):
    try:
        address = ipaddress.IPv4Address(value if isinstance(value, str) else '')
    except ValueError:
        address = None
    networks = ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')
    if not address or not any(address in ipaddress.ip_network(net) for net in networks):
        raise ValueError('Enter the local IPv4 address of your Wi-Fi router.')
    return str(address)


def default_router():
    if sys.platform == 'darwin':
        args = ['/sbin/route', '-n', 'get', 'default']
        pattern = r'gateway:\s*([\d.]+)'
    elif sys.platform.startswith('linux'):
        args, pattern = ['ip', '-4', 'route', 'show', 'default'], r'\bvia ([\d.]+)'
    else:
        args, pattern = ['route', 'print', '-4'], r'(?m)^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+([\d.]+)'
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=2)
        match = re.search(pattern, result.stdout)
        return router_address(match[1]) if match else ''
    except (ValueError, OSError, subprocess.SubprocessError):
        return ''


def ssh(host, script):
    binary = shutil.which('ssh')
    if not binary:
        raise ValueError('Install the OpenSSH client on this computer to use a router.')
    return [binary, '-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
            '-o', 'ConnectTimeout=3', '-o', 'ClearAllForwardings=yes', '-o', 'ForwardAgent=no', '-o', 'PermitLocalCommand=no',
            '-o', 'ServerAliveInterval=3', '-o', 'ServerAliveCountMax=2',
            'root@' + router_address(host), script]


def clean_name(value):
    return ' '.join(''.join(c for c in value if c.isprintable()).split())[:64]


def inventory(text):
    gateway = interface = ''
    addresses, networks, stations, excluded, leases = set(), set(), set(), set(), {}
    for line in text.splitlines():
        fields = line.split(maxsplit=3)
        if not fields:
            continue
        kind = fields[0]
        if kind == 'LAN' and len(fields) == 3:
            interface, gateway = fields[1], mac_bytes(fields[2]).hex(':')
        elif kind == 'ADDR' and len(fields) == 2:
            addr = ipaddress.ip_interface(fields[1])
            addresses.add(str(addr.ip)); networks.add(str(addr.network))
        elif kind in ('STA', 'SELF', 'LEASE') and len(fields) >= 2:
            try:
                mac = mac_bytes(fields[1]).hex(':')
            except ValueError:
                continue
            if kind == 'STA':
                stations.add(mac)
            elif kind == 'SELF':
                excluded.add(mac)
            elif len(fields) == 4:
                try:
                    ip = str(ipaddress.ip_address(fields[2]))
                except ValueError:
                    continue
                leases[mac] = (clean_name(fields[3]) if fields[3] != '*' else '', ip)
    if not re.fullmatch(r'[\w.:-]{1,32}', interface, re.ASCII) or not gateway or not addresses:
        raise ValueError('The router could not identify its Wi-Fi LAN. Check the router setup.')
    topo = dict(interface=interface, gateway=gateway, profile=make_profile(sorted(networks), sorted(addresses)))
    devices = []
    for mac in sorted(stations - excluded - {gateway}):
        name, address = leases.get(mac, ('', ''))
        devices.append(dict(key=mac, name=name or address or 'Wi-Fi device', detail=address if name and address else 'Wi-Fi · ' + mac[-5:]))
    return topo, devices


def inspect_router(host):
    try:
        result = subprocess.run(ssh(host, INVENTORY), stdin=subprocess.DEVNULL,
                                capture_output=True, text=True, errors='replace', timeout=7)
    except subprocess.TimeoutExpired:
        raise ValueError('The router did not answer. Check its address and SSH access.') from None
    if result.returncode:
        if result.returncode in (40, 41, 127):
            raise ValueError('This router needs OpenWrt with iw and tcpdump. You can also use a computer hotspot.')
        if 'host key' in result.stderr.lower():
            raise ValueError('Verify and trust this router’s SSH host key on this computer first.')
        if 'permission denied' in result.stderr.lower():
            raise ValueError('The router did not accept your SSH key. See the router setup guide.')
        raise ValueError('Could not reach the router over SSH. Check its address and router setup.')
    return inventory(result.stdout)


def capture(host, topo, device):
    station = mac_bytes(device).hex(':')
    gateway = mac_bytes(topo['gateway']).hex(':')
    expression = f'ether host {station} and ether host {gateway} and (ip or ip6)'
    args = ['-i', topo['interface'], '-y', 'EN10MB', '-n', '-p', '-U',
            '-s', '262144', '-w', '-', expression]
    # The SSH input is a lease. EOF, a silent helper or a broken session ends
    # this reader. The shell owns only its own tcpdump PID.
    script = """
exec 3<&0
set -- {arguments}
if tcpdump -h 2>&1 | grep -q -- '--immediate-mode'; then set -- --immediate-mode "$@"; fi
tcpdump "$@" </dev/null &
reader=$!
trap 'kill "$reader" 2>/dev/null; wait "$reader" 2>/dev/null' EXIT
trap 'exit 0' HUP INT TERM
while kill -0 "$reader" 2>/dev/null; do
  IFS= read -r -t 12 beat <&3 && [ "$beat" = live ] || exit 0
done
wait "$reader"
""".replace('{arguments}', shlex.join(args))
    return ssh(host, script)
