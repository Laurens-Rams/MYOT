"""Adversarial local HTTP, bounded memory and restoration tests; no live capture."""
import io
import json
import queue
from pathlib import Path
import random
import struct
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'app'), str(ROOT / 'lab')]
from airfield.server import Handler, LocalServer, MAX_BODY
from airfield.capture_intake import CaptureIntake
from wifi.mvp.live_source import PacketQueue
from wifi.mvp.stream_input import DecoderInput
from wifi.mvp.stream import StreamSource
from airfield.wifi_support.capture_profile import make_profile
import same_wifi_worker
from test_mac_same_wifi import FakeOS, TOPO, PHONE, PMAC, RMAC, V6, frame, net


class HttpAudit(unittest.TestCase):
    def setUp(self):
        self.runtime = Mock()
        self.runtime.command.return_value = {'ok': True}
        self.server = SimpleNamespace(runtime=self.runtime, server_port=61329,
            token='audit-session-token', web_dir=(ROOT / 'app/web').resolve())

    def request(self, path='/api/command', body=b'{"command":"stop"}', headers=(), method='POST'):
        fields = [('Host', '127.0.0.1:61329'), ('X-Airfield-Token', self.server.token),
                  ('Content-Type', 'application/json'), ('Content-Length', str(len(body)))]
        override = {key.lower() for key, _ in headers}
        fields = [(k, v) for k, v in fields if k.lower() not in override] + list(headers)
        request = f'{method} {path} HTTP/1.1\r\n' + ''.join(f'{k}: {v}\r\n' for k, v in fields if v is not None)
        raw, out = io.BytesIO(request.encode('latin-1') + b'\r\n' + body), io.BytesIO()
        sock = SimpleNamespace(makefile=lambda *a, **k: raw, sendall=out.write, settimeout=lambda _: None)
        Handler(sock, ('127.0.0.1', 5000), self.server)
        head, payload = out.getvalue().split(b'\r\n\r\n', 1)
        return int(head.split()[1]), head, payload

    def test_remote_sites_rebinding_bad_tokens_and_duplicate_headers_cannot_control(self):
        cases = [ [('X-Airfield-Token', None)], [('X-Airfield-Token', 'wrong')],
                  [('X-Airfield-Token', '\u00e9')], [('Host', 'evil.example:61329')],
                  [('Host', '192.168.1.10:61329')], [('Origin', 'https://evil.example')],
                  [('Origin', 'null')], [('Sec-Fetch-Site', 'cross-site')],
                  [('Host', '127.0.0.1:61329'), ('Host', 'evil.example')],
                  [('X-Airfield-Token', self.server.token), ('X-Airfield-Token', 'wrong')],
                  [('Content-Length', '18'), ('Content-Length', '99')] ]
        for headers in cases:
            with self.subTest(headers=headers):
                self.assertIn(self.request(headers=headers)[0], (400, 403))
        self.runtime.command.assert_not_called()
        self.assertEqual(self.request()[0], 200)
        self.runtime.command.assert_called_once_with({'command': 'stop'})

    def test_malformed_and_oversized_posts_are_rejected_before_mutation(self):
        cases = [(b'{}', [('Content-Length', str(MAX_BODY+1))]),
                 (b'{}', [('Content-Length', '-1')]), (b'{}', [('Content-Length', 'nan')]),
                 (b'{}', [('Transfer-Encoding', 'chunked')]),
                 (b'{}', [('Content-Type', 'text/plain')]),
                 (b'{"x":NaN}', []), (b'{"x":Infinity}', []), (b'\xff', []),
                 (b'{bad', []), (b'{}', [('Content-Length', '3')])]
        for body, headers in cases:
            with self.subTest(body=body, headers=headers):
                self.assertEqual(self.request(body=body, headers=headers)[0], 400)
        self.runtime.command.assert_not_called()

    def test_static_paths_symlink_escapes_and_embedded_pages(self):
        for path in ('/../preset.json', '/%2e%2e/preset.json', '/%5c..%5cpreset.json', '/%00.js', '/preset.json'):
            self.assertIn(self.request(path, method='GET')[0], (403, 404))
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp); (root/'web').mkdir()
            (root/'secret.js').write_text('do not serve')
            (root/'web/escape.js').symlink_to(root/'secret.js')
            self.server.web_dir = root/'web'
            self.assertEqual(self.request('/escape.js', method='GET')[0], 404)
        self.server.web_dir = ROOT/'app/web'
        status, headers, body = self.request('/', method='GET')
        self.assertEqual(status, 200)
        self.assertIn(b"frame-ancestors 'none'", headers)
        self.assertIn(b'Cache-Control: no-store', headers)
        self.assertEqual(self.request('/', method='GET', headers=[('Sec-Fetch-Site','cross-site'),
                         ('Sec-Fetch-Mode','navigate'), ('Sec-Fetch-Dest','iframe')])[0], 403)

    def test_concurrent_request_work_is_bounded_and_slots_recover(self):
        from guest_notice import GuestServer
        for server_type in (LocalServer, GuestServer):
            with self.subTest(server=server_type.__name__):
                self.check_dispatch(server_type)

    def check_dispatch(self, server_type):
        # Invoke the real thread dispatcher with inert connection objects.
        server = server_type.__new__(server_type)
        server._request_slots = threading.BoundedSemaphore(server.request_limit)
        entered, released, done = threading.Event(), threading.Event(), threading.Event()
        lock = threading.Lock(); state = {'active': 0, 'peak': 0, 'completed': 0}
        def finish(*_):
            with lock:
                state['active'] += 1; state['peak'] = max(state['peak'], state['active'])
                if state['active'] == server.request_limit: entered.set()
            released.wait(3)
            with lock:
                state['active'] -= 1; state['completed'] += 1
                if state['completed'] == server.request_limit: done.set()
        server.finish_request = finish
        server.shutdown_request = Mock(); server.handle_error = Mock()
        try:
            for n in range(server.request_limit): server.process_request(n, ('127.0.0.1', n))
            self.assertTrue(entered.wait(2))
            for n in range(100): server.process_request(1000+n, ('127.0.0.1', n))
            self.assertEqual(server.shutdown_request.call_count, 100)
            self.assertEqual(state['peak'], server.request_limit)
        finally:
            released.set(); self.assertTrue(done.wait(3))
        # All dispatcher finally blocks must return the permits.
        deadline = time.monotonic()+1
        while server._request_slots._value != server.request_limit and time.monotonic()<deadline:
            time.sleep(.005)
        self.assertEqual(server._request_slots._value, server.request_limit)
        server.handle_error.assert_not_called()


class MemoryAudit(unittest.TestCase):
    def test_decoded_byte_bound_rejects_large_packets_and_recovers_after_consume(self):
        packets = PacketQueue(maxsize=20000, max_bytes=1024*1024)
        large = SimpleNamespace(evidence_frame=b'x'*262144)
        for _ in range(4): packets.put_nowait(large)
        with self.assertRaises(queue.Full): packets.put_nowait(large)
        self.assertEqual(packets.snapshot()['wire_bytes'], 1024*1024)
        packets.get_nowait(); packets.put_nowait(large)
        while not packets.empty(): packets.get_nowait()
        self.assertEqual(packets.snapshot()['wire_bytes'], 0)

    def test_stalled_decoder_cannot_accumulate_unbounded_pending_bytes(self):
        source = StreamSource(TOPO['mac'], PMAC, make_profile(['192.168.1.0/24'], [TOPO['address']]), time.monotonic_ns())
        source.pending_byte_limit = 512*1024
        # Simulate a writable decoder pipe whose result reader never responds.
        source._write = lambda _: None
        for _ in range(4): source.input.offer((time.time(), bytes(262144), 262144, time.monotonic_ns()))
        source._pipe()
        self.assertIn('pending bytes', source.error)
        self.assertLessEqual(source.peak_pending_bytes, source.pending_byte_limit)
        self.assertTrue(source.stop.is_set())

    def test_slow_consumer_discards_stale_capture_and_decoder_rejects_stale_input(self):
        clock = [10.0]
        intake = CaptureIntake(max_bytes=8192, max_packets=8, clock=lambda: clock[0])
        for _ in range(10000): intake.offer(1, bytes(1500), 1500)
        self.assertLessEqual(intake.snapshot()['peak_bytes'], 8192)
        self.assertGreater(intake.snapshot()['overflow_packets'], 0)
        clock[0] += 1
        rows, epoch = intake.take(timeout=0)
        self.assertEqual(rows, []); self.assertGreater(epoch, 0)
        incoming = DecoderInput(clock=lambda: int(clock[0]*1e9))
        incoming.offer((1, bytes(1500), 1500, int(clock[0]*1e9)))
        clock[0] += 1
        with self.assertRaisesRegex(ValueError, 'freshness'):
            incoming.batch(threading.Event())

    def test_malformed_capture_lengths_never_request_unbounded_reads(self):
        rng = random.Random(5050)
        class Limited(io.BytesIO):
            def read(self, size=-1):
                if not 0 <= size <= same_wifi_worker.SNAPLEN:
                    raise AssertionError('Unbounded capture read')
                return super().read(size)
        for _ in range(2000):
            size = rng.randrange(0, 2**32)
            raw = same_wifi_worker.HEADER + struct.pack('<IIII', 1, 0, size, size) + b'abc'
            with self.assertRaises(ValueError): list(same_wifi_worker.packets(Limited(raw)))


class RestorationAudit(unittest.TestCase):
    def test_relay_packet_loss_is_counted_once_and_marks_an_input_gap(self):
        import receiver
        with tempfile.TemporaryDirectory() as temp:
            adapter=receiver.SharedWifiAdapter(Path(temp));adapter.source_kind='same_wifi'
            event={'event':'stats','drops':{'relay_queue':2,'analysis_queue':3}}
            adapter._process=SimpleNamespace(stderr=io.BytesIO((json.dumps(event)+'\n').encode()*2))
            now=time.time();adapter.read_stats()
            self.assertEqual(adapter.capture_drops,5)
            self.assertGreaterEqual(adapter.recover_until,now+1)
            self.assertEqual(adapter.same_wifi_stats,event)

    def test_all_original_ipv4_ipv6_forwarding_combinations_are_preserved(self):
        for v4,v6 in (('0','0'),('0','1'),('1','0'),('1','1')):
            host=FakeOS()
            host.original.update({'net.inet.ip.forwarding':v4,'net.inet6.ip6.forwarding':v6})
            host.values=dict(host.original)
            flags=net.Flags(ipv6=True,run=host)
            flags.prepare();flags.start()
            self.assertEqual(host.values['net.inet.ip.forwarding'],'1')
            self.assertEqual(host.values['net.inet6.ip6.forwarding'],'1')
            self.assertTrue(flags.cleanup()['verified'])
            self.assertEqual(host.values,host.original)

    def test_consent_must_be_true_and_cannot_be_coerced_by_api_input(self):
        import receiver
        with tempfile.TemporaryDirectory() as temp:
            adapter=receiver.SharedWifiAdapter(Path(temp))
            with patch.object(adapter,'check_tools') as tools, patch.object(adapter,'authorize_local_input') as authorize:
                for value in (None, False, 0, 1, 'true', [], {}):
                    with self.subTest(value=value):
                        with self.assertRaisesRegex(ValueError,'consent'):
                            adapter.prepare_input(dict(connection='same_wifi',participant_consent=value,device='fixture'))
                tools.assert_not_called();authorize.assert_not_called()

    def test_command_api_cannot_add_shell_filters_or_other_capture_modes(self):
        from run import EditionRuntime
        import receiver
        with tempfile.TemporaryDirectory() as temp:
            adapter=receiver.SharedWifiAdapter(Path(temp)/'wifi')
            runtime=EditionRuntime(config_path=Path(temp)/'config.json',wifi_adapter=adapter)
            try:
                with patch.object(adapter,'prepare_input') as prepare:
                    for request in ({'command':'exec','args':'anything'},
                        {'command':'start','mode':'wifi','filter':'all devices'},
                        {'command':'start','mode':'wifi','shell':'anything'},
                        {'command':'start','mode':'bluetooth'}):
                        with self.assertRaises(ValueError):runtime.command(request)
                    prepare.assert_not_called()
            finally:runtime.close()

    def test_decoder_failure_stops_relay_heartbeat_and_closes_control_pipe(self):
        import receiver
        with tempfile.TemporaryDirectory() as temp:
            adapter = receiver.SharedWifiAdapter(Path(temp))
            adapter.source_kind = 'same_wifi'; adapter._stop.clear()
            adapter.started = time.time(); adapter.intake_epoch = 0; adapter.recover_until = 0
            adapter._intake = Mock()
            adapter._intake.take.side_effect = [([], 0), RuntimeError('Did not stop after decoder failure')]
            stream = SimpleNamespace(source=SimpleNamespace(error='Decoder memory limit'), advance=lambda **_: [])
            adapter.entries = {'phone': {'stream': stream}}
            adapter._process = Mock()
            adapter.analyse()
            self.assertIn('Decoder memory limit', adapter.failure)
            self.assertTrue(adapter._stop.is_set())
            adapter._process.stdin.close.assert_called_once()
            adapter._process.terminate.assert_not_called()

    def test_changed_router_or_phone_identity_stops_other_desktop_relays(self):
        topo = dict(TOPO, router6='fe80::1')
        selected = dict(ip=PHONE, mac=PMAC, gateway=RMAC, router6mac=RMAC)
        peers = {PHONE: PMAC, TOPO['router']: RMAC, 'fe80::1': RMAC}
        same_wifi_worker.require_current_peers(topo, selected, peers, 'dual')
        for address in peers:
            with self.subTest(address=address):
                with self.assertRaisesRegex(ValueError, 'address changed'):
                    same_wifi_worker.require_current_peers(topo, selected, dict(peers, **{address: '02:00:00:00:00:99'}), 'dual')

    def test_each_partial_sysctl_write_failure_restores_original_state(self):
        for fail_at in range(1, 4):
            host = FakeOS(); writes = [0]
            def run(args):
                value = host(args)
                if args[:2] == ['/usr/sbin/sysctl', '-w']:
                    writes[0] += 1
                    if writes[0] == fail_at: raise OSError('Write changed setting but acknowledgement failed')
                return value
            flags = net.Flags(ipv6=True, run=run)
            flags.prepare()
            with self.assertRaises(OSError): flags.start()
            self.assertTrue(flags.cleanup()['verified'])
            self.assertEqual(host.values, host.original)


if __name__ == '__main__': unittest.main()
