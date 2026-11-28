"""Selected-device sessions, with an in-memory router and Apple capture blocks."""
import io
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import receiver
import iphone_wifi
import router_wifi
from run import EditionRuntime
from test_receiver import Stream

HOST = '192.168.2.1'
GW = '02:00:00:00:10:01'
FIRST = '02:00:00:00:10:02'
SECOND = '02:00:00:00:10:03'
ROSTER = f"""LAN br-lan {GW}
ADDR 192.168.2.1/24
ADDR 2001:db8:a::1/64
STA {FIRST}
LEASE {FIRST} 192.168.2.2 First-phone
STA {SECOND}
LEASE {SECOND} 192.168.2.3 Second-phone
STA 02:00:00:00:10:04
SELF 02:00:00:00:10:04
LEASE 02:00:00:00:10:05 192.168.2.5 Old-phone
"""
UDID = '00008020-000000000000ABCD'


def ip_packet(up=True):
    endpoints = bytes([192, 168, 2, 3, 1, 1, 1, 1]) if up else bytes([1, 1, 1, 1, 192, 168, 2, 3])
    return bytes.fromhex('4500001c0000000040110000') + endpoints + struct.pack('!HHHH', 12345, 443, 8, 0)


def mac_bytes(value):
    return bytes.fromhex(value.replace(':', ''))


def pcapng():
    def pad(payload):
        return payload + bytes(-len(payload) % 4)
    def opt(code, payload):
        return struct.pack('<HH', code, len(payload)) + pad(payload)
    def block(code, data):
        size = len(data) + 12
        return struct.pack('<II', code, size) + data + struct.pack('<I', size)
    def iface(name, link):
        return block(1, struct.pack('<HHI', link, 0, 262144) + opt(2, name) + bytes(4))
    def packet(iface_id, data, direction):
        options = opt(2, struct.pack('<I', direction)) if direction else b''
        return block(6, struct.pack('<IIIII', iface_id, 0, 5000000, len(data), len(data)) +
                     pad(data) + options + bytes(4))
    eth = bytes(12) + b'\x08\x00' + ip_packet()
    return (block(0x0a0d0d0a, struct.pack('<IHHq', 0x1a2b3c4d, 1, 0, -1)) +
            iface(b'en0', 1) + iface(b'pdp_ip0', 101) + iface(b'en0', 101) +
            packet(1, ip_packet(), 2) + packet(0, eth, 2) + packet(2, ip_packet(False), 1) +
            packet(2, ip_packet(), 0))


class Reader:
    def __init__(self):
        read, write = os.pipe()
        self.stdout = os.fdopen(read, 'rb', buffering=0)
        self.writer = os.fdopen(write, 'wb', buffering=0)
        self.stderr, self.stdin = io.BytesIO(), io.BytesIO()

    def poll(self):
        return 0 if self.writer.closed else None

    def terminate(self):
        self.writer.close()

    def wait(self, timeout=None):
        return 0


class Connections(unittest.TestCase):
    def test_device_list_uses_current_associations(self):
        topo, rows = router_wifi.inventory(ROSTER)
        self.assertEqual(topo['interface'], 'br-lan')
        self.assertEqual([row['name'] for row in rows], ['First-phone', 'Second-phone'])
        self.assertEqual(rows[1]['detail'], '192.168.2.3')
        for host in ['example.com', '127.0.0.1', '1.1.1.1', '192.168.1.1; id', None]:
            with self.assertRaises(ValueError):
                router_wifi.router_address(host)
        with patch('router_wifi.shutil.which', return_value='/usr/bin/ssh'):
            command = router_wifi.capture(HOST, topo, SECOND)
        self.assertIn('StrictHostKeyChecking=yes', command)
        self.assertIn('BatchMode=yes', command)
        self.assertIn(f'ether host {SECOND} and ether host {GW}', command[-1])
        self.assertNotIn(FIRST, command[-1])

    def test_live_router_retains_only_the_selected_phone(self):
        with tempfile.TemporaryDirectory() as temp:
            adapter = receiver.SharedWifiAdapter(Path(temp) / 'wifi')
            runtime = EditionRuntime(config_path=Path(temp) / 'config.json', wifi_adapter=adapter)
            reader = Reader()
            frames = []
            stream = Stream()
            stream.source = SimpleNamespace(offer=lambda _, data, __: frames.append(data))
            stream.meta_call = None
            stream.advance = lambda **kwargs: []
            notices = Mock()
            adapter.guest_notice = notices
            notices.status.return_value = dict(url=None, automatic=False)
            devices = dict(command='devices', connection='router', host=HOST)
            inspect = lambda host: router_wifi.inventory(ROSTER)
            try:
                with patch('router_wifi.inspect_router', side_effect=inspect), patch.object(adapter, 'check_tools'), \
                     patch('receiver.subprocess.Popen', return_value=reader), patch('receiver.PhoneStream', return_value=stream):
                    rows = runtime.command(devices)['devices']
                    self.assertEqual([row['name'] for row in rows], ['First-phone', 'Second-phone'])
                    self.assertNotIn(SECOND, json.dumps(rows))
                    self.assertNotIn('key', rows[0])
                    start = dict(command='start', mode='wifi', connection='router', host=HOST, device=rows[1]['id'])
                    with self.assertRaisesRegex(ValueError, 'disconnected'):
                        runtime.command(dict(start, host='192.168.3.1'))
                    state = runtime.command(start)
                    self.assertTrue(state['running'])
                    self.assertEqual(state['wifi']['phones'], [])
                    self.assertEqual(state['wifi']['selected_device'], 'Second-phone')
                    notices.start.assert_not_called()
                    with self.assertRaisesRegex(ValueError, 'End'):
                        runtime.command(dict(start, device=rows[0]['id']))
                    reader.writer.write(struct.pack('<IHHIIII', 0xa1b2c3d4, 2, 4, 0, 0, 262144, 1))
                    for mac, up in [(FIRST, True), (SECOND, True), (FIRST, False), (SECOND, False)]:
                        ends = mac_bytes(GW) + mac_bytes(mac) if up else mac_bytes(mac) + mac_bytes(GW)
                        frame = ends + b'\x08\x00' + ip_packet(up)
                        reader.writer.write(struct.pack('<IIII', 100, 0, len(frame), len(frame)) + frame)
                    deadline = time.monotonic() + 2
                    while adapter.capture_count != 2 and time.monotonic() < deadline:
                        time.sleep(.01)
                    phone = adapter.snapshot()['phones'][0]
                    self.assertEqual(phone['name'], 'Second-phone')
                    self.assertEqual(phone['packet_counts'], dict(up=1, down=1))
                    self.assertEqual(len(frames), 2)
                    self.assertTrue(phone['associated'])
                    self.assertFalse(runtime.command({'command': 'stop'})['running'])
                    self.assertTrue(reader.writer.closed)
                    self.assertEqual(adapter.entries, {})
                    with patch('router_wifi.inspect_router', return_value=router_wifi.inventory(ROSTER.replace('STA ' + SECOND, ''))):
                        with self.assertRaisesRegex(ValueError, 'disconnected'):
                            runtime.command(start)
            finally:
                runtime.close()

    def test_only_usb_physical_devices_and_owned_interface(self):
        physical = dict(identifier=UDID, available=True, interface='usb', platform='com.apple.platform.iphoneos',
                        name='My iPhone', modelName='iPhone', simulator=False)
        sample = [physical, dict(physical, interface='network'), dict(physical, simulator=True)]
        listing = SimpleNamespace(stdout=json.dumps(sample))
        with patch.object(iphone_wifi.sys, 'platform', 'darwin'), patch('iphone_wifi.Path.is_file', return_value=True), \
             patch('iphone_wifi.subprocess.run', return_value=listing):
            self.assertEqual([row['key'] for row in iphone_wifi.devices()], [UDID])
        existing = SimpleNamespace(stdout=f'Current Active Devices:\n[1] {UDID} with interface rvi2', stderr='')
        with patch('iphone_wifi.subprocess.run', return_value=existing) as call:
            self.assertEqual(iphone_wifi.start_interface(UDID), ('rvi2', False))
            self.assertEqual(call.call_count, 1)
        with patch('iphone_wifi.interfaces', return_value={}), patch('iphone_wifi.subprocess.run',
                   return_value=SimpleNamespace(stdout=f'Starting device {UDID} [SUCCEEDED] with interface rvi3', stderr='')):
            self.assertEqual(iphone_wifi.start_interface(UDID), ('rvi3', True))
        self.assertIn('if=en0', iphone_wifi.capture('rvi3', 'test'))

    def test_iphone_directions_and_cellular_exclusion(self):
        topo, _ = router_wifi.inventory(ROSTER)
        parser = receiver.MetadataParser(iphone_wifi.GATEWAY.hex(':'), capture_profile=topo['profile'])
        rows = list(iphone_wifi.wifi_packets(io.BytesIO(pcapng()), topo['profile']))
        self.assertEqual([parser.parse(frame, stamp, size)['direction'] for stamp, frame, size in rows],
                         ['up', 'down', 'up'])
        self.assertTrue(all(stamp == 5 for stamp, _, _ in rows))
        with self.assertRaises(ValueError):
            list(iphone_wifi.wifi_packets(io.BytesIO(pcapng()[:-1]), topo['profile']))

    @unittest.skipUnless(sys.platform == 'darwin' and shutil.which('tcpdump'), 'Apple tcpdump required')
    def test_native_apple_pcapng_filter_reads_wi_fi_only(self):
        topo, _ = router_wifi.inventory(ROSTER)
        with tempfile.TemporaryDirectory() as temp:
            sample = Path(temp) / 'synthetic.pcapng'
            sample.write_bytes(pcapng())
            result = subprocess.run(['/usr/sbin/tcpdump', '-n', '-r', str(sample), '-P', '-Q', 'if=en0', '-w', '-'],
                                    capture_output=True, check=True)
        self.assertNotIn(b'pdp_ip0', result.stdout)
        rows = list(iphone_wifi.wifi_packets(io.BytesIO(result.stdout), topo['profile']))
        self.assertEqual(len(rows), 3)
