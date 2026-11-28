"""One-phone browser edition. Packet bytes stay in bounded memory on this computer."""
import argparse
import errno
import json
import os
from pathlib import Path
import signal
import sys
import tempfile
import threading
import time
import webbrowser
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE/'app'), str(HERE/'lab')]
from platform_capture import executable, windows_topology, windows_command, linux_topology, linux_command
if executable('tshark'): os.environ['MYOT_TSHARK'] = executable('tshark')
import receiver
import router_wifi
from airfield.server import Handler, create_server


class EditionRuntime(receiver.SharedWifiRuntime):
    def _snapshot(self, *args, **kwargs):
        state = super()._snapshot(*args, **kwargs)
        state['guest_notice'] = self.wifi.guest_notice.status()
        state['edition_state_at'] = time.monotonic_ns() // 1000
        return state


class EditionHandler(Handler):
    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path == '/api/setup':
            if not self._guard(api=True): return
            r = self.server.runtime
            try:
                r.wifi.prepare()
                status = dict(ready=True, message='Computer ready. Join its shared Wi-Fi with one phone.',
                              protocol=r.wifi.protocol_ready)
            except (ValueError, OSError, RuntimeError, subprocess.SubprocessError) as e:
                status = dict(ready=False, message=str(e), protocol=False)
            self._send(200, dict(status, platform=sys.platform, running=r.running,
                                capture=r.wifi.capture_health(), preview=self.server.preview,
                                router_host=getattr(self.server, 'router_host', ''), input=r.wifi.source_kind,
                                same_wifi_supported=sys.platform in ('darwin','win32','linux'),
                                preferred_input=os.environ.get('MYOT_PREFERRED_INPUT'),
                                device=(r.wifi.selected or {}).get('name'),
                                guest_notice=r.wifi.guest_notice.status()))
        elif path == '/browser-preset.json':
            if self._guard(): self._send(200, (HERE/'browser-preset.json').read_bytes())
        else: super().do_GET()

    def do_POST(self):
        path = self.path.split('?', 1)[0]
        if path not in ('/api/command','/api/music-clock'):
            if self._guard(api=True): self._send(409, {'error':'This edition plays instruments in the browser.'})
            self.close_connection = True
            return
        if self.server.preview and path == '/api/command':
            if self._guard(api=True): self._send(409, {'error':'Preview only. Launch the helper normally for a real phone.'})
            self.close_connection = True
            return
        super().do_POST()


def open_chrome(url):
    if sys.platform == 'darwin':
        return subprocess.run(['/usr/bin/open', '-a', 'Google Chrome', url],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    paths = [shutil.which('google-chrome'), shutil.which('chrome'), shutil.which('chromium')]
    if sys.platform == 'win32':
        for variable in ('ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'):
            if os.environ.get(variable):
                paths.append(str(Path(os.environ[variable])/'Google/Chrome/Application/chrome.exe'))
    binary = next((path for path in paths if path and Path(path).is_file()), None)
    if binary:
        subprocess.Popen([binary, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return bool(binary)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--no-browser', action='store_true')
    parser.add_argument('--chrome', action='store_true', help='Open the local tool in Google Chrome')
    parser.add_argument('--preview', action='store_true', help='Serve the interface without starting capture')
    parser.add_argument('--port', type=int, default=61329)
    parser.add_argument('--managed', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    if hasattr(os,'geteuid') and os.geteuid() == 0:
        parser.error('Run the helper as your normal user. Only the packet reader needs permission.')
    with tempfile.TemporaryDirectory(prefix='myot-browser-') as temp:
        # Use an installed nDPI library when available.
        from wifi.mvp import ndpi_native
        os.environ['MYOT_NDPI_RUNTIME'] = str(Path(temp)/'protocol-reader')
        ndpi_native.RUNTIME = Path(os.environ['MYOT_NDPI_RUNTIME'])
        if not args.preview and sys.platform == 'darwin' and shutil.which('clang'):
            if any((Path(p)/'lib/libndpi.so').exists() for p in ('/opt/homebrew/opt/ndpi','/usr/local/opt/ndpi')):
                try: ndpi_native.build()
                except Exception: print('Optional protocol reader unavailable; using traffic and service readers.', flush=True)
        if sys.platform == 'win32':
            receiver.topology = windows_topology
            receiver.capture_command = lambda topo, user: windows_command(topo)
        elif sys.platform.startswith('linux'):
            receiver.topology = linux_topology
            receiver.capture_command = linux_command
        adapter = receiver.SharedWifiAdapter(Path(temp)/'wifi', minutes=120)
        runtime = EditionRuntime(config_path=Path(temp)/'config.json', wifi_adapter=adapter, lease_seconds=90)
        runtime.import_config(json.loads((HERE/'preset.json').read_text()), persist=False)
        try:
            server = create_server(args.port, runtime=runtime, web_dir=HERE/'app/web')
        except OSError as error:
            runtime.close()
            if error.errno == errno.EADDRINUSE:
                parser.exit(1, f'Local port {args.port} is in use. Close the previous launcher or choose another port with --port.\n')
            if error.errno in (errno.EACCES, errno.EPERM):
                parser.exit(1, 'This environment blocks the local browser connection. Open the launcher on your computer.\n')
            raise
        server.RequestHandlerClass = EditionHandler
        server.preview = args.preview
        server.router_host = router_wifi.default_router()
        runtime.start_worker()
        url = f'http://127.0.0.1:{server.server_port}/'
        print('Mind Your Own Traffic:', url, flush=True)
        print('Keep this window open. Ctrl-C stops the helper and closes the phone notice.', flush=True)
        if not args.no_browser:
            if args.chrome:
                try:
                    opened = open_chrome(url)
                except OSError:
                    opened = False
                if not opened:
                    print('Open the local address above in Google Chrome.', flush=True)
            else:
                webbrowser.open(url)
        def stop(*_): threading.Thread(target=server.shutdown, daemon=True).start()
        signal.signal(signal.SIGINT, stop)
        signal.signal(signal.SIGTERM, stop)
        if hasattr(signal, 'SIGHUP'):
            signal.signal(signal.SIGHUP, stop)
        if args.managed:
            def watch_launcher():
                # A command or EOF (parent exit) ends the session. No user data
                # or passwords travel through this private control pipe.
                os.read(sys.stdin.fileno(), 1)
                stop()
            threading.Thread(target=watch_launcher, daemon=True).start()
        try: server.serve_forever(poll_interval=.2)
        finally: runtime.close(); server.server_close()


if __name__ == '__main__': main()
