"""A session-scoped, guest-only page. The host's controller stays on loopback."""
import hmac
import ipaddress
import os
import secrets
import socket
import socketserver
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs

WEB = Path(__file__).resolve().parent / 'app/web'
ASSETS = {
    '/guest/notice.css': ('text/css; charset=utf-8', WEB / 'guest/notice.css'),
    '/assets/fonts/squared.woff2': ('font/woff2', WEB / 'assets/fonts/squared.woff2'),
    '/assets/fonts/space-grotesk/SpaceGrotesk-variable.woff2': (
        'font/woff2', WEB / 'assets/fonts/space-grotesk/SpaceGrotesk-variable.woff2'),
}
PORT = 61341


def peer_bindings(topology):
    bindings = []
    for raw in topology.get('guest_interfaces', []):
        interface = ipaddress.ip_interface(raw)
        ip = interface.ip
        if ip.is_loopback or ip.is_unspecified or ip.is_multicast or ip.is_link_local:
            continue
        if ip.version == 4 and (not ip.is_private or interface.network.prefixlen < 8):
            continue
        if ip.version == 6 and interface.network.prefixlen < 64:
            continue
        bindings.append(interface)
    return sorted(set(bindings), key=lambda interface: (interface.version, int(interface.ip)))


class GuestServer(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False
    allow_reuse_address = os.name != 'nt'
    request_limit = 8

    def __init__(self, *args, **kwargs):
        self._request_slots = threading.BoundedSemaphore(self.request_limit)
        super().__init__(*args, **kwargs)

    def process_request(self, request, client_address):
        if not self._request_slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self._request_slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._request_slots.release()

    def server_bind(self):
        if os.name == 'nt':
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        # The numeric downstream address is the canonical URL. No reverse DNS.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.socket.getsockname()[:2]

    def handle_error(self, request, client_address):
        # Captive assistants routinely abandon probes. Never log guest addresses.
        pass

    def verify_request(self, request, client_address):
        request.settimeout(4)
        ip = ipaddress.ip_address(client_address[0])
        return ip in self.binding.network


class GuestServerV6(GuestServer):
    address_family = socket.AF_INET6

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
        super().server_bind()


class GuestHandler(BaseHTTPRequestHandler):
    server_version = 'MYOT'
    sys_version = ''

    def log_message(self, *args):
        pass

    def reply(self, status, body=b'', content_type='text/plain; charset=utf-8', **headers):
        self.send_response(status)
        self.close_connection = True
        self.send_header('Connection', 'close')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Security-Policy', "default-src 'none'; style-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        for key, value in headers.items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != 'HEAD' and body:
            self.wfile.write(body)

    def local_host(self):
        # Exact bound address/port. Never build a Location from client input.
        return self.headers.get_all('Host') == [self.server.authority]

    def guest_html(self, name):
        template = (WEB / 'guest' / name).read_bytes()
        self.reply(200, template.replace(b'__GUEST_TOKEN__', self.server.notice.token.encode()),
                   'text/html; charset=utf-8')

    def redirected_request(self):
        # macOS PF can match addresses and ports. Final HTTP host *and* path
        # checks happen here; unrelated traffic never receives the notice.
        from guest_probe_mac import PROBES
        hosts = self.headers.get_all('Host') or []
        host = hosts[0].lower().removesuffix(':80') if len(hosts) == 1 else ''
        if self.command in ('GET', 'HEAD') and (host, self.path) in PROBES:
            if self.server.notice.expect_probe():
                self.reply(302, Location=self.server.notice.url)
            elif host == 'captive.apple.com':
                self.reply(200, b'<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>', 'text/html')
            else:
                self.reply(204)
            return
        self.server.notice.release()
        self.reply(503, b'Please retry this request.', **{'Retry-After': '1'})

    def do_GET(self):
        if not self.local_host():
            self.redirected_request()
            return
        if self.path in ('/guest', '/guest/', '/'):
            self.guest_html('index.html')
        elif self.path in ASSETS:
            content_type, path = ASSETS[self.path]
            self.reply(200, path.read_bytes(), content_type)
        else:
            self.reply(404)

    do_HEAD = do_GET

    def unsupported_method(self):
        if self.local_host():
            self.reply(405, Allow='GET, HEAD, POST')
        else:
            self.redirected_request()

    do_DELETE = do_PUT = do_PATCH = do_OPTIONS = do_TRACE = do_CONNECT = unsupported_method

    def do_POST(self):
        if not self.local_host():
            self.redirected_request()
            return
        if self.path != '/guest/continue':
            self.reply(404)
            return
        origin = self.headers.get('Origin')
        if origin and origin != f'http://{self.server.authority}':
            self.reply(403)
            return
        try:
            size = int(self.headers.get('Content-Length', '-1'))
        except ValueError:
            size = -1
        if (self.headers.get('Transfer-Encoding') or not 1 <= size <= 128
                or self.headers.get_content_type() != 'application/x-www-form-urlencoded'):
            self.reply(400)
            return
        try:
            fields = parse_qs(self.rfile.read(size).decode('ascii'), max_num_fields=1)
            token = fields['session'][0].encode('ascii')
        except (ValueError, KeyError, IndexError):
            self.reply(400)
            return
        if not hmac.compare_digest(self.server.notice.token.encode(), token):
            self.reply(403)
            return
        self.server.notice.release()
        self.guest_html('complete.html')


class NoticeSession:
    def __init__(self):
        self.token = secrets.token_hex(16)
        self.servers = []
        self.lock = threading.Lock()
        self.url = None
        self.allow_probe = False
        self.probe = None
        self.cancel_probe = threading.Event()

    def bind(self, bindings):
        # The IPv4 address is shared with the person joining on every platform.
        # Optional IPv6 listeners allow matching native probes on dual-stack Mac.
        if not bindings or bindings[0].version != 4:
            raise ValueError('No downstream IPv4 address.')
        selected_port = PORT
        for binding in bindings:
            server_type = GuestServer if binding.version == 4 else GuestServerV6
            try:
                server = server_type((str(binding.ip), selected_port), GuestHandler)
            except OSError:
                if self.servers:
                    continue
                server = server_type((str(binding.ip), 0), GuestHandler)
            selected_port = server.server_port
            address = str(binding.ip) if binding.version == 4 else f'[{binding.ip}]'
            server.authority = f'{address}:{selected_port}'
            server.binding = binding
            server.notice = self
            if self.url is None:
                self.url = f'http://{server.authority}/guest/'
            self.servers.append(server)
            threading.Thread(target=server.serve_forever, kwargs={'poll_interval': .1}, daemon=True).start()

    def arm(self, interface):
        bindings = [server.binding for server in self.servers]
        port = self.servers[0].server_port
        with self.lock:
            self.allow_probe = True

        def start_probe():
            from guest_probe_mac import start
            try:
                probe = start(interface, bindings, port, cancelled=self.cancel_probe)
            except (ValueError, OSError, RuntimeError, subprocess.SubprocessError) as exc:
                if not self.cancel_probe.is_set():
                    print(f'Automatic phone notice unavailable ({exc}). Use the phone link.', flush=True)
                with self.lock:
                    self.allow_probe = False
                return
            with self.lock:
                if self.allow_probe:
                    self.probe = probe
                    return
            # Stop/Continue may arrive during privileged setup.
            probe.close()

        threading.Thread(target=start_probe, daemon=True).start()

    def expect_probe(self):
        with self.lock:
            return self.allow_probe and (self.probe is None or self.probe.active)

    def status(self):
        with self.lock:
            armed = bool(self.allow_probe and self.probe is not None and self.probe.active)
            arming = self.allow_probe and self.probe is None
            return dict(url=self.url, automatic=armed, arming=arming)

    def release(self):
        self.cancel_probe.set()
        with self.lock:
            self.allow_probe = False
            probe, self.probe = self.probe, None
        if probe is not None:
            probe.close()

    def close(self):
        self.release()
        for server in self.servers:
            server.shutdown()
            server.server_close()


class GuestNotice:
    def __init__(self):
        self.session = None
        self.lock = threading.Lock()

    def start(self, topology):
        self.close()
        session = NoticeSession()
        with self.lock:
            try:
                session.bind(peer_bindings(topology))
            except (ValueError, OSError):
                session.close()
                print('Phone notice unavailable on this hotspot address.', flush=True)
                return
            self.session = session
            if sys.platform == 'darwin' and os.environ.get('MYOT_JOIN_WINDOW') == '1':
                session.arm(topology['interface'])

    def close(self):
        with self.lock:
            session, self.session = self.session, None
        if session:
            session.close()

    def status(self):
        with self.lock:
            return self.session.status() if self.session else dict(url=None, automatic=False, arming=False)
