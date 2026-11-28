"""Offline tests. No PF, sudo, network resolution, or hotspot required."""
import io
import ipaddress
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import guest_probe_mac as mac

BRIDGE = """bridge100: flags=8863
 inet 192.168.2.1 netmask 0xffffff00 broadcast 192.168.2.255
 inet6 fd00:1::1 prefixlen 64
 member: ap3 flags=3
 status: active
"""
BINDINGS = [ipaddress.ip_interface('192.168.2.1/24'), ipaddress.ip_interface('fd00:1::1/64')]


class ProbeChecks(unittest.TestCase):
    def test_rules_cover_shared_interface_and_explicit_ips_on_http_only(self):
        segment, bindings = mac._sharing_segment('bridge100', BINDINGS, BRIDGE)
        rules = mac._rules(segment, bindings, {
            ipaddress.ip_address('1.2.3.4'), ipaddress.ip_address('2001:4860::11')
        }, 62123)
        self.assertEqual(rules.splitlines(), [
            'rdr on { bridge100, ap3 } inet proto tcp from 192.168.2.0/24 to { 1.2.3.4 } port 80 -> 192.168.2.1 port 62123',
            'rdr on { bridge100, ap3 } inet6 proto tcp from fd00:1::/64 to { 2001:4860::11 } port 80 -> fd00:1::1 port 62123'
        ])
        for port in (80, 443, 0, 65536, '61329'):
            with self.assertRaises(ValueError):
                mac._rules(segment, bindings, {ipaddress.ip_address('1.2.3.4')}, port)

    def test_uplink_wrong_subnet_and_inactive_bridge_are_rejected(self):
        for case in [BRIDGE.replace('ap3', 'en0'), BRIDGE.replace('active', 'inactive'),
                     BRIDGE.replace('192.168.2.1', '192.168.3.1'),
                     BRIDGE.replace('0xffffff00', '0xff000000')]:
            with self.assertRaises(ValueError):
                mac._sharing_segment('bridge100', BINDINGS, case)
        with self.assertRaises(ValueError):
            mac._sharing_segment('bridge100', [ipaddress.ip_interface('fe80::1/64')], BRIDGE)

    def test_only_fixed_resolver_names_and_public_addresses(self):
        dns = Mock(stdout='ip_address: 1.2.3.4\nip_address: 192.168.1.2\n'
                          'ipv6_address: ff00::1\nipv6_address: fd00::1\n')
        with patch.object(subprocess, 'run', return_value=dns) as run:
            self.assertEqual(mac._probe_addresses(), {ipaddress.ip_address('1.2.3.4')})
        self.assertEqual({call.args[0][-1] for call in run.call_args_list}, {h for h, _ in mac.PROBES})
        self.assertTrue(all(call.kwargs['timeout'] <= 2 for call in run.call_args_list))
        with patch.object(subprocess, 'run', side_effect=subprocess.TimeoutExpired('resolver', 2)):
            with self.assertRaises(ValueError):
                mac._probe_addresses()

    @unittest.skipUnless(Path('/bin/bash').is_file(), 'Requires a Unix bash shell')
    def test_supervisor_cleanup_on_success_failure_parent_exit_and_timeout(self):
        # Exercise the lifecycle script under the installed shell. Replace all
        # OS inspection and mutation commands with inert shell functions.
        calls = r'''
fake_ifconfig() { echo 'expected snapshot'; }
fake_pfctl() {
  echo "PF $*" >&2
  case "$*" in
    "-s info") echo 'Status: Enabled' ;;
    "-s nat") echo 'rdr-anchor "com.apple/*"' ;;
    *" -n -f -") cat >/dev/null ;;
    *" -f -") cat >/dev/null; return "$load_status" ;;
  esac
  return 0
}
'''
        for fails, timeout in ((False, False), (True, False), (False, True)):
            fixture = 'load_status=' + ('1' if fails else '0') + '\n' + calls + mac._SUPERVISOR
            fixture = fixture.replace('/sbin/pfctl', 'fake_pfctl').replace('/sbin/ifconfig', 'fake_ifconfig')
            # The script normally suppresses pfctl diagnostics. Write the fake
            # command trace to fd 3 so that we can inspect cleanup ordering.
            fixture = 'exec 3>&2\n' + fixture.replace('echo "PF $*" >&2', 'echo "PF $*" >&3')
            child = subprocess.Popen(['/bin/bash', '-c', fixture, 'test', 'com.apple/test',
                                      'bridge100', 'expected snapshot', 'inert rules', '1'],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            try:
                if timeout:
                    child.wait(timeout=3)
                out, trace = child.communicate(timeout=3)
                self.assertIn('PF -a com.apple/test -f /dev/null', trace)
                self.assertIn('PF -a com.apple/test -s nat', trace)
                self.assertEqual('ready\n' in out, not fails)
                self.assertEqual(child.returncode == 0, not fails)
            finally:
                if child.poll() is None:
                    child.kill()
                    child.communicate()

    def test_unprivileged_start_closes_on_failure_and_gives_active_handle_on_success(self):
        for ready in [b'', b'ready\n']:
            proc = Mock(stdout=io.BytesIO(ready), stdin=io.BytesIO())
            proc.poll.return_value = None
            with patch.object(sys, 'platform', 'darwin'), patch.object(subprocess, 'check_output', return_value=BRIDGE), \
                 patch.object(mac, '_probe_addresses', return_value={ipaddress.ip_address('1.2.3.4')}), \
                 patch.object(subprocess, 'Popen', return_value=proc) as popen, patch.object(mac.select, 'select', return_value=([1], [], [])):
                if ready:
                    window = mac.start('bridge100', BINDINGS, 61555)
                    self.assertTrue(window.active)
                    window.close()
                else:
                    with self.assertRaises(RuntimeError):
                        mac.start('bridge100', BINDINGS, 61555)
            self.assertTrue(proc.stdin.closed)
            self.assertEqual(popen.call_args.args[0][:3], ['/usr/bin/sudo', '-n', '/bin/bash'])
            self.assertNotIn(sys.executable, popen.call_args.args[0])


if __name__ == '__main__':
    unittest.main()
