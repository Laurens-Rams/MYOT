import io
import ipaddress
import json
import os
from pathlib import Path
import select
import signal
import struct
import subprocess
import sys
import threading
import time
import unittest
from unittest.mock import patch

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / 'app')]
from airfield import same_wifi_network as net
from airfield.same_wifi_packets import (Selection, METHODS, LEGS, capture_command,
    format_header, profile_for, read_message)
from airfield.wifi_support.capture_profile import make_profile
from airfield.wifi_support.metadata import pcap_packets

TOPO = dict(interface='en0', mac='02:11:22:33:44:55', address='192.168.1.10',
            router='192.168.1.1', mask='255.255.255.0', network='192.168.1.0/24', ipv6=True)
PHONE, PMAC, RMAC = '192.168.1.20', '02:aa:bb:cc:dd:ee', '02:66:77:88:99:aa'
V6 = dict(available=True, router='fe80::1', router_mac=RMAC,
          phone_addresses=['fe80::20', '2606:4700:abcd::20'])
PROFILE = make_profile(['192.168.1.0/24', '2606:4700:abcd::/64'], [TOPO['address'], TOPO['router']])


def frame(src, dst, smac=PMAC, dmac=TOPO['mac']):
    a, b = ipaddress.ip_address(src), ipaddress.ip_address(dst)
    udp = struct.pack('!HHHH', 15000, 443, 12, 0)+b'test'
    if a.version == 4:
        header = struct.pack('!BBHHHBBH', 0x45, 0, 20+len(udp), 1, 0, 64, 17, 0)+a.packed+b.packed
        kind = b'\x08\x00'
    else:
        header = struct.pack('!IHBB', 6 << 28, len(udp), 17, 64)+a.packed+b.packed
        kind = b'\x86\xdd'
    return net.mac_bytes(dmac)+net.mac_bytes(smac)+kind+header+udp


class PacketTests(unittest.TestCase):
    def selection(self):
        return Selection(TOPO, PHONE, PMAC, RMAC, V6, PROFILE)

    def test_both_families_count_four_legs_but_classify_only_two(self):
        s = self.selection()
        for family, phone, remote in [('ipv4', PHONE, '1.1.1.1'), ('ipv6', V6['phone_addresses'][1], '2606:4700:4700::1111')]:
            observed = [s.offer(frame(phone, remote)),
                        s.offer(frame(phone, remote, TOPO['mac'], RMAC)),
                        s.offer(frame(remote, phone, RMAC, TOPO['mac'])),
                        s.offer(frame(remote, phone, TOPO['mac'], PMAC))]
            self.assertEqual(observed, ['phone_to_mac', None, None, 'mac_to_phone'])
            self.assertEqual(s.snapshot()['paths'][family], dict.fromkeys(LEGS, 1))

    def test_other_phones_mac_traffic_local_and_multicast_are_excluded(self):
        s = self.selection()
        for f in [frame('192.168.1.21', '1.1.1.1', '02:aa:bb:cc:dd:ef'),
                  frame(TOPO['address'], '1.1.1.1', TOPO['mac'], RMAC),
                  frame(PHONE, TOPO['router']), frame(PHONE, '224.0.0.251'),
                  frame(V6['phone_addresses'][1], '2606:4700:abcd::1'),
                  frame('1.1.1.1', '192.168.1.21', TOPO['mac'], PMAC)]:
            self.assertIsNone(s.offer(f))
        self.assertEqual(sum(sum(p.values()) for p in s.snapshot()['paths'].values()), 0)

    def test_ipv6_learning_is_only_from_selected_ethernet_sender(self):
        s = self.selection()
        s.offer(frame('2606:4700:abcd::21', '2606:4700:4700::1111', RMAC))
        self.assertNotIn('2606:4700:abcd::21', s.addresses)
        s.offer(frame('2606:4700:abcd::22', '2606:4700:4700::1111'))
        self.assertIn('2606:4700:abcd::22', s.addresses)
        s.addresses.update(f'fe80::{n}' for n in range(10))
        with self.assertRaisesRegex(ValueError, 'eight-address'):
            s.offer(frame('fe80::999', 'ff02::2'))

    def test_capture_format_and_wire_limits_reject_cooked_or_large_snapshots(self):
        c = capture_command(TOPO, PHONE, PMAC, RMAC, V6, 'test-user')
        self.assertEqual(c[c.index('-i')+1], 'en0')
        self.assertEqual(c[c.index('-y')+1], 'EN10MB')
        self.assertEqual(c[c.index('-s')+1], '262144')
        self.assertNotIn('-I', c)
        for snap, link, valid in [(262144, 1, True), (524288, 1, False), (262144, 113, False), (262144, 276, False)]:
            h = struct.pack('<IHHIIII', 0xa1b2c3d4, 2, 4, 0, 0, snap, link)
            if valid:
                self.assertEqual(format_header(h)['version'], '2.4')
                self.assertEqual(list(pcap_packets(io.BytesIO(h))), [])
            else:
                with self.assertRaises(ValueError): format_header(h)
        with self.assertRaises(ValueError): read_message(io.BytesIO(b'P'+struct.pack('!I', 9999999)))

    def test_profile_excludes_actual_global_ipv6_lan_prefix(self):
        p = profile_for(TOPO, V6, 'en0:\n inet6 2606:4700:abcd:1000::10 prefixlen 56\n')
        self.assertIn('2606:4700:abcd:1000::/56', p['local_networks'])

    def test_address_guards(self):
        for invalid in [TOPO['address'], TOPO['router'], '192.168.2.10', '192.168.1.255', 'not-ip']:
            with self.assertRaises(ValueError): net.validate_phone(invalid, TOPO)
        with self.assertRaisesRegex(RuntimeError, 'address'):
            net.require_same_network(TOPO, dict(TOPO, address='192.168.1.11'))
        net.require_same_network(TOPO, dict(TOPO, ipv6=False))


class FakeOS:
    def __init__(self):
        self.original = {'net.inet.ip.forwarding': '0', 'net.inet.ip.redirect': '1',
                         'net.inet6.ip6.forwarding': '1', 'net.inet6.ip6.redirect': '1'}
        self.values = dict(self.original)
        self.sharing = False

    def __call__(self, args):
        if args == ['/sbin/ifconfig', '-a']:
            return 'bridge100: flags=\n member: ap1\n status: active\n' if self.sharing else ''
        if args[:2] == ['/usr/sbin/sysctl', '-n']:
            return self.values[args[2]]
        if args[:2] == ['/usr/sbin/sysctl', '-w']:
            key, value = args[2].split('=')
            self.values[key] = value
            return value
        raise AssertionError(args)


class RestorationTests(unittest.TestCase):
    def stage(self, method, fail=False):
        host, frames = FakeOS(), []
        class Injector:
            def __init__(self, interface): pass
            def send(self, f):
                if fail and not frames:
                    frames.append((f, host.values.copy()))
                    raise ValueError('Partial injection failure')
                frames.append((f, host.values.copy()))
            def close(self): pass
        return net.Stage(method, TOPO, PHONE, PMAC, RMAC, V6, host, Injector, lambda _: None), host, frames

    def test_every_method_repairs_before_forwarding_is_removed(self):
        for method in METHODS:
            with self.subTest(method=method):
                stage, host, frames = self.stage(method)
                stage.start()
                receipt = stage.cleanup()
                self.assertTrue(receipt['verified'])
                self.assertFalse(receipt['remote_cache_verified'])
                self.assertEqual(host.values, host.original)
                for f, state in frames:
                    self.assertIn(f[:6], [net.mac_bytes(PMAC), net.mac_bytes(RMAC)])
                    if f[12:14] == b'\x86\xdd':
                        self.assertEqual(f[54], 136)  # never a router advertisement
                        self.assertEqual(state['net.inet6.ip6.forwarding'], '1')
                    else:
                        self.assertEqual(state['net.inet.ip.forwarding'], '1')
                count = len(frames)
                stage.tick(); stage.respond_arp('phone'); stage.respond_arp('router')
                self.assertEqual(len(frames), count)
                self.assertIs(stage.cleanup(), receipt)

    def test_partial_start_is_repaired(self):
        stage, host, frames = self.stage('arp_ndp', fail=True)
        with self.assertRaises(ValueError): stage.start()
        self.assertTrue(stage.cleanup()['verified'])
        self.assertEqual(host.values, host.original)

    def test_new_internet_sharing_is_not_overwritten(self):
        stage, host, frames = self.stage('arp_ndp')
        stage.start(); host.sharing = True
        self.assertFalse(stage.cleanup()['verified'])
        self.assertEqual(host.values['net.inet.ip.forwarding'], '1')

    def test_request_variant_keeps_same_ipv6_and_repairs_truthfully(self):
        request, _, _ = self.stage('arp_request_ndp')
        normal, _, _ = self.stage('arp_ndp')
        a, b = request.frames(), normal.frames()
        self.assertEqual(a[0][20:22], b'\x00\x01')
        self.assertEqual(b[0][20:22], b'\x00\x02')
        self.assertEqual(a[1:], b[1:])
        self.assertEqual(request.frames(repair=True), normal.frames(repair=True))


@unittest.skipUnless(sys.platform == "darwin", "macOS worker entry point")
class MacEntryTests(unittest.TestCase):
    def test_normal_entry_streams_phone_packets_and_restores_on_parent_eof(self):
        self.run_entry_case('eof')

    def test_terminal_signals_restore_settings_with_control_pipe_still_open(self):
        for ending in ('sigint', 'sigterm', 'sighup'):
            with self.subTest(ending=ending): self.run_entry_case(ending)

    def test_missing_heartbeat_restores_settings(self):
        self.run_entry_case('heartbeat')

    def test_stalled_packet_consumer_cannot_block_restoration(self):
        self.run_entry_case('stalled_output')

    def test_reader_failure_and_network_change_restore_settings(self):
        for ending in ('reader_failure', 'network_change'):
            with self.subTest(ending=ending): self.run_entry_case(ending)

    def run_entry_case(self, ending):
        script = r"""
import io, json, os, struct, sys, threading, time
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0, 'tests')
import test_mac_same_wifi as fixture
import same_wifi_worker as worker
from airfield import same_wifi_packets as packets

host = fixture.FakeOS()
active = threading.Event()
closed = threading.Event()
real_stage = fixture.net.Stage
ending = os.environ['MYOT_AUDIT_ENDING']

def wifi_topology():
    if ending == 'network_change' and active.is_set():
        return dict(fixture.TOPO, address='192.168.1.99')
    return fixture.TOPO

class Injector:
    def __init__(self, interface): pass
    def send(self, frame): pass
    def close(self): pass

def make_stage(*args):
    stage = real_stage(*args, run=host, inject_class=Injector, pause=lambda _: None)
    original_start = stage.start
    def start():
        original_start()
        active.set()
    stage.start = start
    return stage

frames = [fixture.frame(fixture.PHONE, '1.1.1.1'),
          fixture.frame('1.1.1.1', fixture.PHONE, fixture.TOPO['mac'], fixture.PMAC)]
if ending == 'stalled_output': frames *= 20000
body = b''.join(struct.pack('<IIII', 1, 0, len(f), len(f)) + f for f in frames)

class Capture:
    def __init__(self):
        self.header = io.BytesIO(worker.HEADER)
        self.body = io.BytesIO(body)
    def read(self, size):
        value = self.header.read(size)
        if value: return value
        if not active.wait(3): raise ValueError('Stage did not start')
        value = self.body.read(size)
        if value: return value
        closed.wait(.8 if ending == 'reader_failure' else 20)
        return b''

class Reader:
    def __init__(self):
        self.stdout, self.stderr = Capture(), io.BytesIO()
    def poll(self): return 0 if closed.is_set() else None
    def terminate(self): closed.set()
    def kill(self): closed.set()
    def wait(self, timeout): return 0

with patch.object(worker, 'exclusive_session', return_value=lambda: None),      patch.object(worker.net, 'topology', return_value={'signature': 'fixture'}),      patch.object(fixture.net, 'wifi_topology', side_effect=wifi_topology),      patch.object(fixture.net, 'phone_mac', return_value=fixture.PMAC),      patch.object(fixture.net, 'router_mac', return_value=fixture.RMAC),      patch.object(fixture.net, 'ipv6_info', return_value=fixture.V6),      patch.object(fixture.net, 'root_command', side_effect=host),      patch.object(fixture.net, 'Stage', side_effect=make_stage),      patch.object(worker.subprocess, 'Popen', return_value=Reader()):
    result = worker.main()
assert host.values == host.original, host.values
sys.exit(result)
"""
        root = Path(__file__).resolve().parents[1]
        with subprocess.Popen([sys.executable, '-c', script, '--ip', PHONE, '--mac', PMAC,
                               '--signature', 'fixture'], cwd=root, bufsize=0,
                              env={**os.environ, 'MYOT_AUDIT_ENDING': ending},
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as child:
            events = []
            try:
                deadline = time.monotonic() + 8
                while time.monotonic() < deadline:
                    if not select.select([child.stderr], [], [], .2)[0]:
                        continue
                    line = child.stderr.readline()
                    if not line:
                        break
                    events.append(json.loads(line))
                    if events[-1].get('event') == 'stats' and events[-1]['paths']['ipv4']['down']:
                        break
                self.assertTrue(any(e.get('event') == 'stats' and e['paths']['ipv4']['down'] for e in events), events)
                if ending in ('eof', 'stalled_output'):
                    child.stdin.close()
                elif ending in ('sigint', 'sigterm', 'sighup'):
                    child.send_signal(getattr(signal, ending.upper()))
                status = child.wait(timeout=14 if ending == 'heartbeat' else 6)
                data = child.stdout.read()
                events += [json.loads(line) for line in child.stderr.read().splitlines()]
                self.assertEqual(status, 1 if ending in ('reader_failure', 'network_change') else 0, events)
                self.assertEqual(events[-1]['event'], 'stopped')
                self.assertTrue(events[-1]['cleanup']['verified'], events)
                observed = list(pcap_packets(io.BytesIO(data)))
                if ending == 'stalled_output':
                    self.assertGreaterEqual(len(observed), 2)
                else:
                    self.assertEqual(len(observed), 2)
            finally:
                if child.poll() is None:
                    child.kill()
                    child.wait()

    def test_mac_start_failure_exits_with_control_pipe_open(self):
        script = """
import sys, time
import same_wifi_worker as worker
worker.exclusive_session = lambda: (lambda: None)
def fail():
    time.sleep(.1)
    raise ValueError('fixture Mac setup failure')
worker.net.topology = fail
sys.exit(worker.main())
"""
        with subprocess.Popen([sys.executable, '-c', script, '--ip', PHONE, '--mac', PMAC,
                               '--signature', 'fixture'], cwd=Path(__file__).resolve().parents[1],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as child:
            try:
                self.assertEqual(child.wait(timeout=5), 1)
                events = [json.loads(line) for line in child.stderr.read().splitlines()]
                self.assertEqual(events[-1]['event'], 'stopped')
                self.assertEqual(events[0]['message'], 'fixture Mac setup failure')
            finally:
                if child.poll() is None:
                    child.kill()
                    child.wait()
