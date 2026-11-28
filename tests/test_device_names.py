"""Offline name discovery, cache and picker-reopen regressions."""
import copy
from pathlib import Path
import sys
import threading
import time
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import same_wifi_network as net

TOPO = dict(signature='home-network', network='192.168.1.0/29', interface='en0',
            address='192.168.1.2', router='192.168.1.1', mac='02:00:00:00:00:02', router6='')
PEERS = {'192.168.1.3': '02:00:00:00:00:03', '192.168.1.4': '02:00:00:00:00:04'}


class NamesTests(unittest.TestCase):
    def test_original_bonjour_lookup_parses_ptr_and_has_timeout(self):
        line = '12:00:00 Add 2 15 3.1.168.192.in-addr.arpa. PTR IN Laurens-iPhone.local.\n'
        with patch.object(net.sys, 'platform', 'darwin'), patch.object(net.subprocess, 'run',
                return_value=SimpleNamespace(stdout=line)) as run:
            self.assertEqual(net.device_name(TOPO, '192.168.1.3'), 'Laurens-iPhone.local')
            self.assertEqual(run.call_args.args[0],
                ['/usr/bin/dns-sd', '-i', 'en0', '-t', '2', '-fmc', '-Q', '3.1.168.192.in-addr.arpa', 'PTR'])
            self.assertEqual(run.call_args.kwargs['timeout'], 3)
        with patch.object(net.sys, 'platform', 'darwin'), patch.object(net.subprocess, 'run',
                side_effect=net.subprocess.TimeoutExpired('dns-sd', 3)):
            self.assertEqual(net.device_name(TOPO, '192.168.1.3'), '')

    def test_every_discovered_device_is_looked_up_with_names_first(self):
        scanner = net.Discovery()
        scanner.signature = TOPO['signature']
        scanner.until = time.monotonic() + 18
        def lookup(topo, address):
            return 'Laurens-iPhone.local' if address.endswith('.3') else ''
        with patch.object(net, 'topology', return_value=TOPO), patch.object(net, 'neighbours', return_value=PEERS),              patch.object(net, 'probe_ipv6_neighbours'), patch.object(net, 'probe', return_value=True),              patch.object(net, 'device_name', side_effect=lookup) as name:
            scanner.scan(TOPO, scanner.stopping)
        self.assertEqual(name.call_count, 2)
        rows = {row['address']: row for row in scanner.devices}
        self.assertEqual(rows['192.168.1.3']['name'], 'Laurens iPhone')
        self.assertTrue(rows['192.168.1.4']['name'].startswith('Unnamed device'))
        self.assertIn('192.168.1.3', rows['192.168.1.3']['detail'])
        self.assertEqual(rows['192.168.1.3']['key'], PEERS['192.168.1.3'])

    def test_lookup_batch_limit_does_not_skip_later_phones_or_reuse_changed_identity(self):
        scanner = net.Discovery()
        scanner.signature = TOPO['signature']
        rows = [dict(address=f'192.168.1.{n}', key=f'02:00:00:00:00:{n:02x}', name='')
                for n in range(3, 18)]
        with patch.object(net, 'device_name', return_value='Named phone.local') as lookup:
            scanner.resolve_names(TOPO, rows, scanner.stopping)
            self.assertEqual(lookup.call_count, 12)
            scanner.resolve_names(TOPO, rows, scanner.stopping)
            self.assertEqual(lookup.call_count, 15)
            scanner.resolve_names(TOPO, rows, scanner.stopping)
            self.assertEqual(lookup.call_count, 15)
            rows[0]['key'] = '02:00:00:00:01:03'
            scanner.resolve_names(TOPO, rows, scanner.stopping)
            self.assertEqual(lookup.call_count, 16)
        self.assertTrue(all(row['name'] == 'Named phone.local' for row in rows))

    def test_closing_during_lookup_discards_old_results_and_reopens(self):
        scanner = net.Discovery()
        entered, release = threading.Event(), threading.Event()
        def lookup(*_):
            entered.set()
            release.wait(2)
            return 'New phone.local'
        with patch.object(net, 'topology', return_value=TOPO), patch.object(net, 'neighbours', return_value=PEERS),              patch.object(net, 'probe_ipv6_neighbours'), patch.object(net, 'probe', return_value=True),              patch.object(net, 'device_name', side_effect=lookup):
            scanner.watch()
            self.assertTrue(entered.wait(1))
            scanner.close()
            release.set()
            scanner.thread.join(2)
            self.assertEqual(scanner.devices, [])
            scanner.watch()
            scanner.thread.join(2)
            self.assertFalse(scanner.thread.is_alive())
            self.assertEqual(len(scanner.devices), 2)
            self.assertTrue(all(row['name'] == 'New phone' for row in scanner.devices))


class PtrResponseTests(unittest.TestCase):
    reverse = '226.1.168.192.in-addr.arpa'

    def row(self, answer, kind='PTR IN', operation='Add', address=None):
        return f"15:12:00.123 {operation} 2 15 {address or self.reverse}. {kind} {answer}\n"

    def test_negative_dns_responses_never_become_device_names(self):
        for answer in ('No Such Record', 'Error code -65554', 'Query Timed Out', '', '(No Such Record)', 'No Such Record.'):
            with self.subTest(answer=answer):
                self.assertEqual(net.ptr_name(self.row(answer), self.reverse), '')
        self.assertEqual(net.ptr_name(self.row('iPhone.local.', operation='Rmv'), self.reverse), '')
        self.assertEqual(net.ptr_name(self.row('Other.local.', address='245.1.168.192.in-addr.arpa'), self.reverse), '')

    def test_real_ptr_fields_named_numeric_and_ttl_formats(self):
        for kind in ('PTR IN', '12 1', 'PTR IN 120'):
            self.assertEqual(net.ptr_name(self.row('Laurens-iPhone.local.', kind=kind), self.reverse),
                             'Laurens-iPhone.local')
        self.assertEqual(net.ptr_name(self.row(r'Laurens\032iPhone.local.'), self.reverse), 'Laurens iPhone.local')

    def test_missing_multicast_name_falls_back_to_network_resolver(self):
        with patch.object(net.sys, 'platform', 'darwin'), patch.object(net.subprocess, 'run', side_effect=[
                SimpleNamespace(stdout=self.row('No Such Record')),
                SimpleNamespace(stdout=self.row('Laurens-iPhone.local.'))]) as run:
            self.assertEqual(net.device_name(TOPO, '192.168.1.226'), 'Laurens-iPhone.local')
            self.assertEqual(run.call_count, 2)
            args = run.call_args.args[0]
            self.assertIn('-fmc', run.call_args_list[0].args[0])
            self.assertNotIn('-fmc', args)
            self.assertEqual(args[args.index('-i') + 1], 'en0')
            self.assertEqual(args[args.index('-t') + 1], '2')
            self.assertEqual(args[-2:], [self.reverse, 'PTR'])

    def test_response_received_before_process_timeout_is_kept(self):
        output = self.row('Laurens-iPhone.local.').encode()
        with patch.object(net.sys, 'platform', 'darwin'), patch.object(net.subprocess, 'run',
                side_effect=net.subprocess.TimeoutExpired('dns-sd', 3, output=output)) as run:
            self.assertEqual(net.device_name(TOPO, '192.168.1.226'), 'Laurens-iPhone.local')
            self.assertEqual(run.call_count, 1)


class DisplayNameTests(unittest.TestCase):
    def test_domain_suffixes_and_device_spelling_are_cleaned(self):
        examples = {
            'Ipad.mynet': 'iPad',
            'iphone.home.arpa': 'iPhone',
            'Laurens-iPhone.local': 'Laurens iPhone',
            'Sarahs_iPad.lan': 'Sarahs iPad',
            'Alex-MacBook-Pro.mynet': 'Alex MacBook Pro',
            'Nia’s iPhone.local': 'Nia’s iPhone',
            'Pixel-8.home': 'Pixel 8',
            '': '',
        }
        for original, expected in examples.items():
            with self.subTest(original=original):
                self.assertEqual(net.display_device_name(original), expected)

    def test_device_advertised_name_wins_before_generic_router_name(self):
        reverse = '226.1.168.192.in-addr.arpa'
        output = f'15:12:00 Add 2 15 {reverse}. PTR IN Laurens-iPhone.local.\n'
        with patch.object(net.sys, 'platform', 'darwin'), patch.object(net.subprocess, 'run',
                return_value=SimpleNamespace(stdout=output)) as run:
            self.assertEqual(net.device_name(TOPO, '192.168.1.226'), 'Laurens-iPhone.local')
            self.assertIn('-fmc', run.call_args.args[0])
            self.assertEqual(run.call_count, 1)
