"""Short-lived macOS Internet Sharing notice for native Wi-Fi connectivity checks.

PF sees IPs, not hostnames. The guest HTTP server must verify PROBES and
disarm this handle on an unexpected request to a shared destination address.
"""
import ipaddress
import re
import secrets
import select
import subprocess
import sys
import time

PROBES = frozenset({
    ('captive.apple.com', '/hotspot-detect.html'),
    ('connectivitycheck.gstatic.com', '/generate_204'),
})
WINDOW = 75


def _sharing_segment(interface, bindings, raw):
    if not re.fullmatch(r'bridge[0-9]+', interface) or not raw.startswith(interface + ':'):
        raise ValueError('Expected the active Internet Sharing bridge.')
    members = re.findall(r'^\s*member: (\S+)', raw, re.M)
    if (not members or not all(re.fullmatch(r'ap[0-9]+', name) for name in members)
            or not re.search(r'^\s*status: active\s*$', raw, re.M)):
        raise ValueError('Expected an active Wi-Fi sharing segment.')
    configured = set()
    for address, mask in re.findall(r'^\s*inet ([\d.]+) netmask (0x[\da-fA-F]+)', raw, re.M):
        netmask = ipaddress.IPv4Address(int(mask, 16))
        configured.add(ipaddress.ip_interface(f'{address}/{netmask}'))
    for address, prefix in re.findall(r'^\s*inet6 ([0-9a-fA-F:]+) prefixlen (\d+)', raw, re.M):
        configured.add(ipaddress.ip_interface(f'{address}/{prefix}'))
    private_v4 = [ipaddress.ip_network(cidr) for cidr in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')]
    bindings = tuple(ipaddress.ip_interface(str(address)) for address in bindings)
    if not bindings or len(bindings) > 8 or not set(bindings).issubset(configured):
        raise ValueError('Notice addresses no longer match the sharing bridge.')
    for binding in bindings:
        if binding.version == 4:
            if (not any(binding.network.subnet_of(net) for net in private_v4)
                    or not 22 <= binding.network.prefixlen <= 30):
                raise ValueError('Unexpected IPv4 sharing network.')
        elif (not 64 <= binding.network.prefixlen <= 126 or binding.ip.is_link_local
                or binding.ip.is_multicast or binding.ip.is_loopback or binding.ip.is_unspecified):
            raise ValueError('Unexpected IPv6 sharing network.')
    return (interface, *sorted(set(members))), bindings


def _probe_addresses():
    # Ask the system resolver for the two fixed names only. Do not wait for
    # DNS indefinitely on an offline hotspot or accept private DNS overrides.
    addresses = set()
    for host, _ in sorted(PROBES):
        try:
            result = subprocess.run(
                ['/usr/bin/dscacheutil', '-q', 'host', '-a', 'name', host],
                capture_output=True, text=True, timeout=2, check=True)
        except (OSError, subprocess.SubprocessError):
            continue
        for token in re.findall(r'^\s*(?:ipv6_address|ip_address):\s*([0-9a-fA-F:.]+)\s*$',
                                result.stdout, re.M):
            address = ipaddress.ip_address(token)
            if address.is_global and not address.is_multicast and not address.is_reserved:
                addresses.add(address)
    if not addresses or len(addresses) > 32:
        raise ValueError('Connectivity check destinations are unavailable.')
    return addresses


def _rules(segment, bindings, destinations, port):
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError('Expected a local guest listener port.')
    lines = []
    for binding in bindings:
        matches = sorted(d for d in destinations if d.version == binding.version)
        if not matches:
            continue
        # Only addresses resolved for an OS probe hostname are eligible.
        dest = ', '.join(str(d) for d in matches)
        family = 'inet' if binding.version == 4 else 'inet6'
        lines.append(f'rdr on {{ {", ".join(segment)} }} {family} proto tcp '
                     f'from {binding.network} to {{ {dest} }} port 80 -> {binding.ip} port {port}')
    if not lines:
        raise ValueError('No connectivity check matches the notice listener.')
    return '\n'.join(lines) + '\n'


# Only built-in system executables run elevated; the web server, Python and
# analysis stay unprivileged. All parameters are data passed as separate argv.
# This helper's lifetime is independent of the web process. Its private stdin
# closes on parent exit, and the read deadline releases the rule on a hang.
_SUPERVISOR = r'''
set -eu
anchor=$1 bridge=$2 snapshot=$3 rules=$4 seconds=$5
[ "$(/sbin/ifconfig "$bridge")" = "$snapshot" ] || exit 1
/sbin/pfctl -s info 2>/dev/null | /usr/bin/grep -Eq '^Status:[[:space:]]*Enabled' || exit 1
/sbin/pfctl -s nat 2>/dev/null | /usr/bin/grep -Eq 'rdr-anchor "com\.apple/\*"' || exit 1
printf '%s\n' "$rules" | /sbin/pfctl -a "$anchor" -n -f - >/dev/null 2>&1
cleanup() {
    trap - EXIT HUP INT TERM PIPE
    for attempt in 1 2 3; do
        if /sbin/pfctl -a "$anchor" -f /dev/null >/dev/null 2>&1 &&
           remaining=$(/sbin/pfctl -a "$anchor" -s nat 2>/dev/null) && [ -z "$remaining" ]; then
            return 0
        fi
        /bin/sleep 0.2
    done
    echo "Could not verify removal of the temporary Wi-Fi notice rule ($anchor)." >&2
    exit 1
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM PIPE
printf '%s\n' "$rules" | /sbin/pfctl -a "$anchor" -f - >/dev/null 2>&1
printf 'ready\n'
IFS= read -r -t "$seconds" _ || :
'''


class ProbeWindow:
    def __init__(self, process):
        self._process = process
        self._deadline = time.monotonic() + WINDOW

    @property
    def active(self):
        return time.monotonic() < self._deadline and self._process.poll() is None

    def close(self):
        # Closing the write end requests immediate cleanup. Never terminate the
        # supervisor while it might be cleaning up its anchor.
        self._process.stdin.close()
        try:
            self._process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            pass
        self._process.stdout.close()


def start(interface, bindings, port, *, cancelled=None):
    if sys.platform != 'darwin' or not re.fullmatch(r'bridge[0-9]+', interface):
        raise ValueError('Automatic notice requires a Mac Wi-Fi sharing bridge.')
    try:
        raw = subprocess.check_output(['/sbin/ifconfig', interface], text=True, timeout=2)
    except subprocess.SubprocessError as error:
        raise RuntimeError('The sharing bridge is unavailable.') from error
    segment, bindings = _sharing_segment(interface, bindings, raw)
    rules = _rules(segment, bindings, _probe_addresses(), port)
    anchor = 'com.apple/000-MYOTJoin-' + secrets.token_hex(10)
    if cancelled is not None and cancelled.is_set():
        raise RuntimeError('The join window was cancelled.')
    process = subprocess.Popen(
        ['/usr/bin/sudo', '-n', '/bin/bash', '--noprofile', '--norc', '-c',
         _SUPERVISOR, 'myot-guest-notice', anchor, interface, raw.rstrip('\n'), rules, str(WINDOW)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    window = ProbeWindow(process)
    try:
        ready, _, _ = select.select([process.stdout], [], [], 4)
        if not ready or process.stdout.readline(16) != b'ready\n' or (cancelled is not None and cancelled.is_set()):
            raise RuntimeError('The automatic Wi-Fi notice is unavailable.')
    except BaseException:
        window.close()
        raise
    return window
