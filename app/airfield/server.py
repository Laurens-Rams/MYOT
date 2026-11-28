"""Loopback HTTP server and runtime for the browser instrument."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import mimetypes
import os
from pathlib import Path
import re
import secrets
import socket
import threading
import time
import tempfile
from urllib.parse import parse_qs, unquote, urlsplit

from .music_clock import MusicClock
from .interaction import ActivityRoutes
from . import __version__
from .domain import FieldEngine
from .graph import GraphEngine, validate_graph

PROJECT = Path(__file__).resolve().parents[1]
MAX_BODY = 2 * 1024 * 1024
MAX_SAMPLE_AGE = 2.0


def _keys(data, allowed):
    if not isinstance(data, dict) or set(data) - set(allowed):
        raise ValueError("Unexpected or invalid request fields.")


class Runtime:
    def __init__(self, clock=time.monotonic, config_path=None, lease_seconds=None,
                 wall_clock=time.time, wifi_adapter=None):
        if wifi_adapter is None:
            raise ValueError("A local capture adapter is required.")
        self.clock, self.wall_clock = clock, wall_clock
        self.lock = threading.RLock()
        self._wifi_operation = threading.Lock()
        self._input_revision = 0
        self.engine = FieldEngine(track_limit=1)
        self.graph = GraphEngine()
        self.activity_routes = ActivityRoutes()
        self.track_one_device = None
        self.config_path = Path(config_path) if config_path else None
        self._temporary_local = tempfile.TemporaryDirectory(prefix="myot-") if not self.config_path else None
        local = self.config_path.parent if self.config_path else Path(self._temporary_local.name)
        self.music_clock = MusicClock(local / "music-clock.json", clock, wall_clock)
        self.wifi = wifi_adapter
        self._receivers = {"wifi": {"available": True, "message": "Local shared Wi-Fi capture."}}
        self.settings_warning = None
        self.migration_notice = None
        self._sample_meta = {}
        self.lease_seconds = lease_seconds
        self.adapter = None
        self.running = False
        self.panic = False
        self.source = self._idle()
        self._lease = self.clock()
        self._started = self._lease
        self._shutdown = threading.Event()
        self._worker = None

    @staticmethod
    def _idle(message="Connect a phone to this computer’s shared Wi-Fi."):
        return {"mode": "idle", "state": "idle", "message": message,
                "connection": {"state": "disconnected", "message": "No connection requested."}}

    def _output_state(self):
        return {"enabled": False, "panic": self.panic, "state": "browser", "destinations": []}

    def start_worker(self):
        if self._worker is None:
            self._worker = threading.Thread(target=self._work, name="airfield-engine", daemon=True)
            self._worker.start()


    def _work(self):
        while not self._shutdown.wait(0.05):
            try:
                self.step()
            except Exception:
                # Do not leak identifiers, input data or tracebacks to terminal logs.
                with self.lock:
                    try:
                        self._stop("Runtime stopped after an internal error.", error=True)
                    except ValueError:
                        pass  # Keep the adapter for an explicit stop retry.


    def step(self):
        with self.lock:
            now = self.clock()
            if not self.running:
                return
            if self.lease_seconds is not None and now - self._lease > self.lease_seconds:
                self._stop("Stopped because the interface stopped responding.")
                return
            samples, status = self.adapter.poll(now)
            wifi_snapshot = status.get('wifi')
            status = {key: value for key, value in status.items() if key != "wifi"}
            self.source.update(status)
            if status["state"] in {"powered_off", "unauthorized", "unsupported", "error"}:
                self._stop(status["message"], error=True)
                return
            if status["state"] == "starting" and now - self._started > 30:
                self._stop("Receiver did not become ready. Check its connection and start again.", error=True)
                return
            if self.source['mode'] == 'wifi' and wifi_snapshot:
                self._sync_wifi_retention(wifi_snapshot, now)
                for phone in wifi_snapshot['phones']:
                    if phone.get('waiting_to_rejoin') or phone.get('registered') is False:
                        self.engine.forget(phone['id'])
                        self._sample_meta.pop(phone['id'], None)
            for sample in samples:
                if 0 <= now - sample["observed"] <= MAX_SAMPLE_AGE:
                    calibrated = None
                    if self.source["mode"] == "wifi":
                        row = sample["wifi"]
                        if row.get("remembered"):
                            self.engine.track_one_id = sample["id"]
                        if (row.get('registered') is False or row.get('waiting_to_rejoin')
                                or not row["calibrated"] or row["closeness"] is None
                                or row.get("calibration", {}).get("capture")):
                            self.engine.forget(sample["id"])
                            continue
                        calibrated = {"near_dbm": row.get("response_full_dbm", row["near_dbm"]), "boundary_dbm": row.get("response_edge_dbm", row["boundary_dbm"]),
                                      "margin_db": row["margin_db"], "filtered_dbm": row["filtered_rssi_dbm"],
                                      "closeness": row["closeness"],
                                      "automatic": bool(row.get('calibration', {}).get('automatic')
                                                        or row.get('calibration', {}).get('mode') == 'shared')}
                    self.engine.observe(sample["id"], sample["name"], sample["rssi"], now,
                                        connectable=sample["connectable"], calibrated_signal=calibrated)
                    previous = self._sample_meta.get(sample["id"])
                    if previous is None or sample["observed"] > previous["observed_at"] + 1e-6:
                        self._sample_meta[sample["id"]] = {"observed_at": sample["observed"],
                            "sample_seq": 1 if previous is None else previous["sample_seq"] + 1}
            snapshot = self.engine.snapshot(now)
            if self.source['mode'] == 'wifi' and wifi_snapshot:
                occupied = self.engine.occupied_tracks()
                self.wifi.rejoin_nearby(max(0, self.engine.track_limit-occupied))
            self.graph.evaluate(self._sensing_devices(snapshot, now, wifi_snapshot=wifi_snapshot, include_history=False), snapshot["config"], now, self.panic, self.running)

    def _sync_wifi_retention(self, wifi, now):
        retained = set()
        if not wifi.get('auto_remove', True):
            retained = {p['id'] for p in wifi['phones'] if p['associated'] and p['registered']
                        and not p.get('waiting_to_rejoin')}
        self.engine.retain_wifi_tracks(retained, now)


    def _sensing_devices(self, snapshot, now, prune=True, wifi_snapshot=None, include_history=True):
        # Only shown candidates/admitted tracks need observation counters. Polling
        # never updates this metadata; its source is accepted adapter samples.
        shown = {device["id"] for device in snapshot["devices"]}
        if prune:
            self._sample_meta = {identifier: meta for identifier, meta in self._sample_meta.items() if identifier in shown}
        devices = []
        wifi = None
        if self.source['mode']=='wifi':
            public=wifi_snapshot if wifi_snapshot is not None else self.wifi.snapshot()
            wifi={}
            for phone in public['phones']:
                if include_history:
                    wifi[phone['id']]=phone
                    continue
                # The top-level Wi-Fi view owns graph history. Devices carry
                # current control evidence without duplicating it on the wire.
                activity={k:v for k,v in phone.get('phone_activity',{}).items()
                          if k not in ('bins','traffic_detail','traffic_annotations','history','current_bin')}
                wifi[phone['id']]={**phone,'phone_activity':activity}
        for device in snapshot["devices"]:
            meta = self._sample_meta.get(device["id"])
            if meta is not None:
                age = max(0., now - meta["observed_at"])
                stale = device.get("signal_config", snapshot["config"])["stale_s"]
                device = {**device, **meta, "age_s": age, "fresh": bool(device["fresh"] and age < stale)}
            if wifi is not None:
                row = wifi.get(device["id"], {})
                eligible = bool(row.get("associated") and row.get("registered") is not False
                                and not row.get('waiting_to_rejoin') and row.get("calibrated")
                                and not row.get("calibration", {}).get("capture")
                                and row.get("signal_fresh")
                                and (row.get("in_range") is not False
                                     or (device["admitted"] and not public.get("auto_remove", True))))
                device = {**device, "wifi": row, "fresh": bool(device["fresh"] and eligible),
                          "eligible": eligible, "activity": row.get("activity"),
                          "value": device["value"] if eligible else 0.}
            devices.append(device)
        return devices


    def _stop(self, message="Input stopped.", error=False):
        self._input_revision += 1
        previous_mode = self.source["mode"]
        self.running = False
        self.engine.reset()
        self.graph.reset()
        self._sample_meta.clear()
        self.graph.evaluate([], self.engine.config, self.clock(), self.panic, False)
        try:
            if self.adapter is not None:
                self.adapter.stop()
        except Exception:
            self.source.update(state="error", message="Receiver stop is unconfirmed. Press Off again before switching.")
            raise ValueError(self.source["message"]) from None
        self.adapter = None
        self.source = self._idle(message)
        if error:
            self.source.update(mode=previous_mode, state="error")


    def _snapshot(self, now, all_devices=False, history_cursors=None, live_cursor=None):
        revision = f'{self.graph.session}.{self.graph.revision}'
        include_settings = live_cursor != revision
        result = self.engine.snapshot(now, include_all=all_devices)
        wifi = self.wifi.snapshot(history_cursors=history_cursors) if history_cursors is not None else self.wifi.snapshot()
        result["devices"] = self._sensing_devices(result, now, wifi_snapshot=wifi, include_history=history_cursors is None)
        if self.panic:
            for device in result["devices"]:
                device["value"] = 0.0
        result["phone_limit"] = self.engine.track_limit
        result.update(source={**self.source, "connection": dict(self.source["connection"])},
                      output=self._output_state(), running=self.running, version=__version__,
                      graph=self.graph.snapshot(now, include_settings=include_settings),
                      track_one_device=({"name": self.track_one_device["name"]}
                                        if self.track_one_device and self.source['mode'] != 'wifi' else None),
                      settings_warning=self.settings_warning, migration_notice=self.migration_notice,
                      receiver_stopped=self.adapter is None,
                      receivers={name: dict(value) for name, value in self._receivers.items()},
                      wifi=wifi)
        if self.source['mode'] == 'wifi':
            for phone in result['wifi']['phones']:
                phone['track'], phone['waiting_for_slot'] = self.engine.track_membership(phone['id'], now)
        result['graph']['music_clock'] = self.music_clock.read()
        result['interaction'] = self.activity_routes.update(result, now, self.graph.graph)
        if history_cursors is not None:
            for phone in wifi['phones']:
                phone.get('phone_activity', {}).pop('current_bin', None)
        if live_cursor is not None:
            result['live_state'] = revision
            # The browser reconstructs these rows from this same response's phone list.
            for device in result['devices']:
                if device.get('wifi', {}).get('id') == device['id']:
                    device['wifi_ref'] = device.pop('wifi')['id']
        return result


    def burst_state(self, after=0):
        with self.lock:
            return self.wifi.burst_snapshot(after, request_capture=self.running and self.source['mode'] == 'wifi')


    def packet_state(self, phone, after=0, epoch='', evidence_after=0):
        with self.lock:
            if not self.running or self.source['mode']!='wifi':
                return dict(state='inactive',updates=[])
            return self.wifi.packet_snapshot(phone,after,epoch,evidence_after)


    def state(self, heartbeat=False, all_devices=False, history_cursors=None, live_cursor=None):
        with self.lock:
            now = self.clock()
            if heartbeat:
                self._lease = now
            return self._snapshot(now, all_devices, history_cursors, live_cursor)


    def detail(self, identifier):
        with self.lock:
            detail = self.engine.detail(identifier, self.clock())
            detail = self._sensing_devices({"devices": [detail], "config": self.engine.config}, self.clock(), prune=False)[0]
            if self.panic:
                detail["value"] = 0.0
            return detail


    def command(self, data):
        if not isinstance(data, dict) or data.get("command") not in {"start", "stop", "panic", "resume"}:
            raise ValueError("Choose Connect, Stop, Silence or Resume.")
        command = data["command"]
        _keys(data, {"command", "mode", "connection", "host", "device", "method", "participant_consent"} if command == "start" else {"command"})
        if command == "start":
            if data.get("mode") != "wifi":
                raise ValueError("This instrument uses the shared Wi-Fi connection.")
            if not self._wifi_operation.acquire(blocking=False):
                raise ValueError("A connection check is already in progress.")
            try:
                with self.lock:
                    revision = self._input_revision
                    if self.running:
                        if not self.wifi.same_input(data):
                            raise ValueError("End the current session before changing devices.")
                        self._lease = self.clock()
                        return self._snapshot(self._lease)
                prepared = self.wifi.prepare_input(data)
                with self.lock:
                    if revision != self._input_revision:
                        raise ValueError("Connection was cancelled.")
                    self._stop()
                    self.engine.track_one_reserved = False
                    self.adapter = self.wifi
                    self.source = {**self._idle(), "mode": "wifi"}
                    try:
                        self.wifi.start(prepared)
                    except Exception:
                        self._stop("Wi-Fi could not start. Check the shared connection.", error=True)
                        raise
                    self.running, self.panic = True, False
                    self._started = self._lease = self.clock()
                    self.source.update(self.wifi.snapshot()["status"])
                    return self._snapshot(self._lease)
            finally:
                self._wifi_operation.release()
        with self.lock:
            if command == "stop":
                self._stop()
            elif command == "panic":
                self._input_revision += 1
                self.panic = True
            else:
                self.panic = False
            self._lease = self.clock()
            snapshot = self.engine.snapshot(self._lease)
            self.graph.evaluate(self._sensing_devices(snapshot, self._lease), snapshot["config"], self._lease, self.panic, self.running)
            return self._snapshot(self._lease)

    def import_config(self, data, persist=False):
        if not isinstance(data, dict) or data.get("schema") != 3:
            raise ValueError("Expected a version 3 instrument preset.")
        _keys(data, {"schema", "settings", "graph"})
        if persist:
            raise ValueError("The bundled instrument preset is read-only.")
        graph = validate_graph(data.get("graph"))
        if not isinstance(data.get("settings"), dict):
            raise ValueError("Settings must be an object.")
        validated = FieldEngine(data["settings"])
        with self.lock:
            self.engine.configure(validated.config)
            self.graph.replace(graph)
            self.engine.track_one_reserved = False
            self.engine.track_one_id = None
            now = self.clock()
            snapshot = self.engine.snapshot(now)
            self.graph.evaluate(self._sensing_devices(snapshot, now), snapshot["config"], now, self.panic, self.running)
            return self._snapshot(now)

    def close(self):
        self._shutdown.set()
        with self.lock:
            self._stop("Mind Your Own Traffic stopped.")
        if self._worker and self._worker is not threading.current_thread():
            self._worker.join(timeout=2)
        if self._temporary_local is not None:
            self._temporary_local.cleanup()


class LocalServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != 'nt'
    # A stalled local client must not create unlimited threads/asset copies.
    request_limit = 16

    def __init__(self, *args, **kwargs):
        self._request_slots = threading.BoundedSemaphore(self.request_limit)
        super().__init__(*args, **kwargs)

    def server_bind(self):
        if os.name == 'nt':
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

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


class Handler(BaseHTTPRequestHandler):
    server_version = "MYOT"

    def setup(self):
        super().setup()
        self.connection.settimeout(5)


    def log_message(self, *args):
        pass


    def _send(self, code, body, content_type="application/json; charset=utf-8", download=None):
        if not isinstance(body, bytes):
            body = json.dumps(body, allow_nan=False, separators=(",", ":")).encode()
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        if download:
            self.send_header("Content-Disposition", 'attachment; filename="' + download + '"')
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass


    def _guard(self, api=False):
        if any(len(self.headers.get_all(name, [])) > 1 for name in
               ('Host', 'Origin', 'X-Airfield-Token', 'Content-Length', 'Transfer-Encoding')):
            self._send(400, {"error": "Duplicate request headers are not accepted."})
            return False
        port = self.server.server_port
        hosts = {"127.0.0.1:" + str(port), "localhost:" + str(port)}
        if self.headers.get("Host") not in hosts:
            self._send(403, {"error": "This server accepts local requests only."})
            return False
        origin = self.headers.get("Origin")
        if origin and origin not in {"http://" + h for h in hosts}:
            self._send(403, {"error": "Cross-origin requests are not accepted."})
            return False
        # Opening the app from another page or browser tool is a legitimate
        # top-level navigation. Fetches, frames and every API remain guarded.
        opening_app = (not api and self.command == "GET" and urlsplit(self.path).path == "/"
                       and self.headers.get("Sec-Fetch-Mode") == "navigate"
                       and self.headers.get("Sec-Fetch-Dest") == "document")
        if self.headers.get("Sec-Fetch-Site") == "cross-site" and not opening_app:
            self._send(403, {"error": "Cross-site requests are not accepted."})
            return False
        supplied = self.headers.get("X-Airfield-Token", "")
        if api and (not supplied.isascii() or not secrets.compare_digest(supplied, self.server.token)):
            self._send(403, {"error": "Reopen the Mind Your Own Traffic page to authenticate this session."})
            return False
        return True


    def do_GET(self):
        parsed = urlsplit(self.path)
        path = unquote(parsed.path)
        if not self._guard(api=path.startswith("/api/")):
            return
        runtime = self.server.runtime
        try:
            if path == '/api/state':
                cursors=None
                if parsed.query:
                    query=parse_qs(parsed.query,keep_blank_values=True)
                    if len(parsed.query)>8192 or set(query)!={'history'} or len(query['history'])!=1:
                        raise ValueError('Use one history cursor map.')
                    cursors=json.loads(query['history'][0])
                    if not isinstance(cursors,dict) or len(cursors)>8:
                        raise ValueError('Invalid phone history cursors.')
                    for phone,cursor in cursors.items():
                        if (not isinstance(phone,str) or len(phone)>128 or not isinstance(cursor,dict)
                                or set(cursor)!={'stream','after'} or not isinstance(cursor['stream'],str)
                                or len(cursor['stream'])>256 or type(cursor['after']) not in (int,float)
                                or not math.isfinite(cursor['after']) or not 0<=cursor['after']<1e15):
                            raise ValueError('Invalid phone history cursor.')
                cursor = self.headers.get('X-Airfield-Live-State') if cursors is not None else None
                self._send(200, runtime.state(heartbeat=True, history_cursors=cursors, live_cursor=cursor))
            elif path == '/api/bursts':
                query = parse_qs(parsed.query)
                if set(query) - {'after'} or len(query.get('after', ['0'])) != 1:
                    raise ValueError('Use one packet cursor.')
                after = int(query.get('after', ['0'])[0])
                if after < 0:
                    raise ValueError('Invalid packet cursor.')
                self._send(200, runtime.burst_state(after))
            elif path == '/api/packet-observer':
                query = parse_qs(parsed.query, keep_blank_values=True)
                if set(query) - {'phone','after','epoch','evidence_after'} or any(len(v)!=1 for v in query.values()):
                    raise ValueError('Invalid observer query.')
                phone=query.get('phone',[''])[0];epoch=query.get('epoch',[''])[0]
                after=int(query.get('after',['0'])[0])
                evidence_after=int(query.get('evidence_after',['0'])[0])
                if not phone or len(phone)>128 or len(epoch)>256 or not 0<=after<10**15 or not 0<=evidence_after<10**15:
                    raise ValueError('Invalid observer cursor or phone.')
                self._send(200, runtime.packet_state(phone,after,epoch,evidence_after))
            elif path == '/api/traffic-health':
                self._send(200, runtime.wifi.capture_health())
            elif path.startswith("/api/"):
                self._send(404, {"error": "Unknown API route."})
            else:
                self._static(path)
        except ValueError as error:
            self._send(400, {"error": str(error)})
        except Exception:
            self._send(500, {"error": "The request could not be completed."})

    def _static(self, path):
        if "\\" in path or "\0" in path or ".." in path.split("/"):
            self._send(403, {"error": "Invalid asset path."})
            return
        relative = "index.html" if path == "/" else path.lstrip("/")
        file = (self.server.web_dir / relative).resolve()
        if not file.is_relative_to(self.server.web_dir) or not file.is_file():
            self._send(404, {"error": "Asset not found."})
            return
        # Only the installed instrument folders serve model/data/audio files.
        # The existing resolved-path check also rejects symlink escapes.
        model_asset = ((relative.startswith("vendor/piano-genie/") and file.suffix in {".json", ".bin", ".wasm"}) or
                       relative == "vendor/piano-genie/checkpoint/group1-shard1of1")
        audio_asset = relative.startswith("assets/") and file.suffix in {".json", ".mp3", ".wav", ".ogg", ".txt"}
        effect_registry_asset = relative == "instrument-effect-profiles.json"
        if file.suffix not in {".html", ".js", ".css", ".svg", ".png", ".ico", ".woff2"} and not (model_asset or audio_asset or effect_registry_asset):
            self._send(403, {"error": "Asset type not served."})
            return
        body = file.read_bytes()
        if file.name == "index.html":
            text = body.decode("utf-8")
            meta = '<meta name="airfield-token" content="' + self.server.token + '">'
            pattern = r'<meta\b[^>]*\bname=[\"\']airfield-token[\"\'][^>]*>'
            text = re.sub(pattern, meta, text, flags=re.I) if re.search(pattern, text, flags=re.I) else text.replace("</head>", meta + "</head>")
            body = text.encode()
        self._send(200, body, "application/wasm" if file.suffix == ".wasm" else mimetypes.guess_type(file.name)[0] or "application/octet-stream")


    def do_POST(self):
        path = unquote(urlsplit(self.path).path)
        if not self._guard(api=True):
            return
        try:
            if path not in {"/api/command", "/api/music-clock"}:
                self._send(404, {"error": "Unknown API route."})
                return
            if self.headers.get("Transfer-Encoding"):
                raise ValueError("Chunked requests are not supported.")
            if self.headers.get("Content-Type", "").split(";", 1)[0].strip() != "application/json":
                raise ValueError("Send application/json.")
            length = int(self.headers.get("Content-Length", "-1"))
            if not 0 < length <= MAX_BODY:
                raise ValueError("Request is empty or too large.")
            raw = self.rfile.read(length)
            if len(raw) != length:
                raise ValueError("Incomplete request body.")
            data = json.loads(raw, parse_constant=lambda _: (_ for _ in ()).throw(ValueError("Non-finite numbers are not accepted.")))
            result = (self.server.runtime.music_clock.update(data) if path == "/api/music-clock"
                      else self.server.runtime.command(data))
            self._send(200, result)
        except (ValueError, TypeError, UnicodeError) as error:
            self._send(400, {"error": str(error) if isinstance(error, ValueError) else "Invalid request data."})
        except Exception:
            self._send(500, {"error": "The request could not be completed."})

    def do_OPTIONS(self):
        self._send(405, {"error": "Cross-origin access is disabled."})



def create_server(port=61329, runtime=None, web_dir=None):
    if runtime is None:
        raise ValueError("A browser runtime is required.")
    server = LocalServer(("127.0.0.1", port), Handler)
    server.runtime = runtime
    server.token = secrets.token_urlsafe(32)
    server.web_dir = Path(web_dir or PROJECT / "web").resolve()
    return server
