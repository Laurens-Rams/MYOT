"""Exercise guest HTTP, interface scope and lifecycle in memory (no real hotspot)."""
import io
import ipaddress
import json
from pathlib import Path
import sys
import threading
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from guest_notice import ASSETS, GuestHandler, GuestNotice, GuestServer, NoticeSession, peer_bindings
import guest_probe_mac
import receiver
from platform_capture import linux_topology, windows_topology
from run import EditionHandler, EditionRuntime, HERE


class Guests(unittest.TestCase):
    def setUp(self):
        self.notice = NoticeSession()
        self.host = '192.168.2.1:61341'
        self.notice.url = 'http://' + self.host + '/guest/'
        self.server = SimpleNamespace(notice=self.notice, authority=self.host)

    def exchange(self, target, method='GET', host=None, body=b'', headers=None):
        host = self.host if host is None else host
        header = dict(Host=host, **{'Content-Length': str(len(body))})
        if headers:
            header.update(headers)
        request = f'{method} {target} HTTP/1.1\r\n' + ''.join(f'{k}: {v}\r\n' for k, v in header.items())
        raw = io.BytesIO(request.encode() + b'\r\n' + body)
        out = io.BytesIO()
        sock = SimpleNamespace(makefile=lambda *a, **kw: raw, sendall=out.write)
        GuestHandler(sock, ('192.168.2.2', 49100), self.server)
        return out.getvalue()

    def test_page_assets_and_closed_controller_boundary(self):
        page = self.exchange('/guest/')
        self.assertIn(b'200 OK', page)
        self.assertIn(b'By connecting to this Wi-Fi', page)
        self.assertIn(self.notice.token.encode(), page)
        self.assertNotIn(b'airfield-token', page)
        for url in ASSETS:
            self.assertIn(b'200 OK', self.exchange(url))
        for path in ('/api/state', '/api/command', '/guest/../../preset.json', '/guest/complete.html'):
            self.assertIn(b'404 Not Found', self.exchange(path))
        self.assertIn(b'404 Not Found', self.exchange('/api/command', method='POST'))

    def test_native_probe_enters_real_guest_page(self):
        self.notice.allow_probe = True
        self.notice.probe = Mock(active=True)
        reply = self.exchange('/hotspot-detect.html', host='captive.apple.com')
        self.assertIn(b'302 Found', reply)
        self.assertIn(b'Location: http://192.168.2.1:61341/guest/', reply)
        self.assertIn(b'302 Found', self.exchange('/generate_204', host='connectivitycheck.gstatic.com:80'))
        self.notice.probe.close.assert_not_called()

    def test_other_path_or_host_immediately_releases_and_never_redirects(self):
        for host, path in (('captive.apple.com', '/login'), ('example.org', '/hotspot-detect.html')):
            handle = Mock(active=True)
            self.notice.probe, self.notice.allow_probe = handle, True
            reply = self.exchange(path, host=host)
            self.assertIn(b'503 Service Unavailable', reply)
            self.assertIn(b'Retry-After: 1', reply)
            self.assertNotIn(b'Location:', reply)
            self.assertNotIn(self.notice.token.encode(), reply)
            handle.close.assert_called_once()

    def test_continue_requires_local_authority_and_token(self):
        post = lambda body, **headers: self.exchange('/guest/continue', method='POST', body=body,
            headers={'Content-Type': 'application/x-www-form-urlencoded', **headers})
        handle = Mock(active=True)
        self.notice.probe, self.notice.allow_probe = handle, True
        body = b'session=' + self.notice.token.encode()
        self.assertIn(b'403 Forbidden', post(b'session=incorrect'))
        self.assertIn(b'403 Forbidden', post(body, Origin='https://different.example'))
        handle.close.assert_not_called()
        self.assertIn('You’re connected.'.encode(), post(body))
        handle.close.assert_called_once()
        self.assertEqual(self.notice.status()['automatic'], False)
        self.assertIn(b'204 No Content', self.exchange('/generate_204', host='connectivitycheck.gstatic.com'))

    def test_stop_or_continue_while_async_start_is_pending(self):
        self.server.binding = ipaddress.ip_interface('192.168.2.1/24')
        self.server.server_port = 61341
        self.notice.servers = [self.server]
        started, returned, closed = threading.Event(), threading.Event(), threading.Event()

        def start(*_, **kwargs):
            started.set()
            self.assertTrue(returned.wait(2))
            return SimpleNamespace(close=closed.set, active=True)

        with patch.object(guest_probe_mac, 'start', side_effect=start):
            self.notice.arm('bridge100')
            self.assertTrue(started.wait(2))
            self.assertTrue(self.notice.status()['arming'])
            self.notice.release()
            returned.set()
            self.assertTrue(closed.wait(2))
        self.assertFalse(self.notice.status()['automatic'])

    def test_interfaces_are_downstream_only_and_peers_checked(self):
        raw = ('en0: flags=8863\n inet 192.168.1.42 netmask 0xffffff00\n status: active\n'
               'bridge100: flags=8863\n ether 02:11:22:33:44:55\n member: ap1\n'
               ' inet 192.168.2.1 netmask 0xffffff00\n inet6 fe80::1 prefixlen 64\n status: active\n')
        self.assertEqual([str(v) for v in peer_bindings(receiver.topology(raw))], ['192.168.2.1/24'])
        pseudo = SimpleNamespace(binding=ipaddress.ip_interface('192.168.2.1/24'))
        self.assertTrue(GuestServer.verify_request(pseudo, Mock(), ('192.168.2.14', 1000)))
        self.assertFalse(GuestServer.verify_request(pseudo, Mock(), ('192.168.1.14', 1000)))
        for key in ('local_addresses', 'gateway'):
            self.assertEqual(peer_bindings({key: ['0.0.0.0', '10.0.0.1']}), [])

        windows = dict(description='Microsoft Wi-Fi Direct', guid='1234', mac='02-00-00-00-00-01', ip='192.168.137.1', prefix=24)
        uplink = dict(windows, description='Ethernet', ip='10.1.1.2')
        with patch('platform_capture.executable', return_value='dumpcap.exe'):
            self.assertEqual(windows_topology([uplink, windows], '1. NPF_{1234} (Wi-Fi)')['guest_interfaces'], ['192.168.137.1/24'])

        ap = dict(ifname='wlan0', flags=['UP'], link_type='ether', address='02:00:00:00:00:01',
                  addr_info=[dict(family='inet', local='10.42.0.1', prefixlen=24)])
        cable = dict(ap, ifname='eth0', addr_info=[dict(family='inet', local='192.168.1.5', prefixlen=24)])
        topo = linux_topology([dict(mode='ap', method='shared', interface='wlan0')], [cable, ap])
        self.assertEqual(topo['guest_interfaces'], ['10.42.0.1/24'])

    def test_host_state_and_setup_include_notice_only_for_authenticated_host(self):
        with tempfile.TemporaryDirectory() as temp:
            adapter = receiver.SharedWifiAdapter(Path(temp) / 'wifi')
            runtime = EditionRuntime(config_path=Path(temp) / 'config.json', wifi_adapter=adapter)
            runtime.import_config(json.loads((HERE / 'preset.json').read_text()), persist=False)
            server = SimpleNamespace(runtime=runtime, server_port=61329, token='test-host-token', preview=True)

            def request(path, headers):
                raw = f'GET {path} HTTP/1.1\r\nHost: 127.0.0.1:61329\r\n{headers}\r\n'
                out = io.BytesIO()
                sock = SimpleNamespace(makefile=lambda *a, **kw: io.BytesIO(raw.encode()), sendall=out.write,
                                       settimeout=lambda _: None)
                EditionHandler(sock, ('127.0.0.1', 5001), server)
                return out.getvalue().split(b'\r\n\r\n', 1)

            auth = 'X-Airfield-Token: test-host-token\r\n'
            try:
                with patch.object(adapter, 'prepare', side_effect=ValueError('Fixture: hotspot inactive')):
                    for path in ['/api/setup', '/api/state']:
                        self.assertIn(b'403 Forbidden', request(path, '')[0])
                        self.assertIn(b'403 Forbidden', request(path, auth + 'Origin: https://example.org\r\n')[0])
                        response, raw = request(path, auth)
                        self.assertIn(b'200 OK', response)
                        data = json.loads(raw)
                        self.assertEqual(data['guest_notice'], {'url': None, 'automatic': False, 'arming': False})
                        if path == '/api/state':
                            self.assertGreater(data['edition_state_at'], 0)
                        else:
                            self.assertTrue(data['preview'])
                            self.assertFalse(data['ready'])
            finally:
                runtime.close()

    def test_unavailable_notice_does_not_prevent_session(self):
        guest = GuestNotice()
        with patch('guest_notice.NoticeSession.bind', side_effect=OSError):
            guest.start({'guest_interfaces': ['192.168.2.1/24']})
        self.assertEqual(guest.status(), {'url': None, 'automatic': False, 'arming': False})
        guest.close()


if __name__ == '__main__':
    unittest.main()
