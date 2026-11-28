"""Capture and analyse one selected phone’s internet traffic for the browser instrument."""
from __future__ import annotations
import hmac
from functools import partial
import ipaddress
import json
import os
from pathlib import Path
import shutil
if os.name != "nt":
    import pwd
import re
import secrets
import struct
import subprocess
import sys
import threading
import time

HERE = Path(__file__).resolve().parent
APP = HERE / 'app'
LAB = HERE / 'lab'
sys.path[:0] = [str(APP), str(LAB)]
import iphone_wifi
import router_wifi
import same_wifi_network
from guest_notice import GuestNotice
from airfield.server import Runtime
from airfield.wifi_router import WifiRouterAdapter
from airfield.wifi_support.metadata import MetadataParser, pcap_packets, capture_drop_report, read_exact, MAGIC
from airfield.wifi_support.capture_profile import make_profile
from airfield.capture_intake import CaptureIntake
from airfield.bursts import BurstBuffer
from airfield.network_evidence import NetworkEvidence
from wifi.mvp.stream import PhoneStream
from wifi.mvp.ndpi_native import status as ndpi_status

PORT = 61329
FIXED_CONTROL = .65


def capture_command(topo, user):
    # Do not rely on the Apple build's default link type or the meaning of -s 0.
    # This is the exact Ethernet layout and maximum accepted by PhoneStream.
    command = ['/usr/sbin/tcpdump', '-i', topo['interface'],
            '-y', 'EN10MB', '--immediate-mode', '-n', '-p', '-U',
            '-s', '262144', '-B', '4096', '-w', '-',
            'ether host ' + topo['gateway'] + ' and (ip or ip6)']
    if os.environ.get('MYOT_CAPTURE_MODE') == 'direct':return command
    return ['/usr/bin/sudo','-n',*command[:1],'-Z',user,*command[1:]]


def capture_format(header):
    if len(header) != 24 or header[:4] not in MAGIC:
        return {'format':'unsupported; classic PCAP required'}
    endian, scale = MAGIC[header[:4]]
    major, minor, _, _, snaplen, linktype = struct.unpack(endian+'HHiIII',header[4:])
    return dict(format='pcap',version=f'{major}.{minor}',snaplen=snaplen,linktype=linktype)


def topology(raw=None):
    raw = raw if raw is not None else subprocess.check_output(['/sbin/ifconfig', '-a'], text=True, timeout=4)
    blocks = {b.split(':', 1)[0]: b for b in re.split(r'(?m)(?=^[a-zA-Z][a-zA-Z0-9]*: flags=)', raw) if ': flags=' in b}
    active = lambda b: bool(re.search(r'^\s*status: active$', b, re.M))
    bridges = [(name, b) for name, b in blocks.items() if name.startswith('bridge') and active(b)
               and re.findall(r'^\s*member: (\S+)', b, re.M)
               and all(re.fullmatch(r'ap\d+', m) for m in re.findall(r'^\s*member: (\S+)', b, re.M))]
    if len(bridges) != 1:
        raise ValueError('Expected one active Mac Wi-Fi sharing bridge. Keep Ethernet to Wi-Fi sharing on.')
    name, bridge = bridges[0]
    gateway = re.search(r'^\s*ether ([0-9a-f:]{17})$', bridge, re.M).group(1)
    if not re.search(r'^\s*inet ', bridge, re.M):
        raise ValueError('The sharing bridge has no IPv4 address yet.')
    networks, addresses, guest_interfaces = set(), set(), []
    for iface, b in blocks.items():
        for line in b.splitlines():
            v4 = re.match(r'\s*inet (\S+) netmask (0x[0-9a-f]+)', line)
            v6 = re.match(r'\s*inet6 (\S+) prefixlen (\d+)', line)
            if v4:
                addr, mask = v4.groups()
                prefix = str(ipaddress.IPv4Address(int(mask, 16)))
            elif v6:
                addr, prefix = v6.groups(); addr = addr.split('%')[0]
            else:
                continue
            addresses.add(addr)
            network = ipaddress.ip_network(f'{addr}/{prefix}', strict=False)
            networks.add(str(network))
            if iface == name:
                guest_interfaces.append(f'{addr}/{network.prefixlen}')
    return dict(interface=name, gateway=gateway, guest_interfaces=sorted(guest_interfaces),
                profile=make_profile(sorted(networks), sorted(addresses)))


class SharedWifiAdapter(WifiRouterAdapter):
    def __init__(self, directory, *, minutes=10):
        super().__init__(store_directory=directory, preset=None)
        self.config['activity_enabled'] = True
        self.config['local_announcements'] = False
        self.entries = {}
        self.capture_running = False
        self.minutes = minutes
        self.failure = None
        self.capture_count = 0
        self.capture_drops = None
        self.stats_at = None
        self.identity = secrets.token_hex(8)
        self.last_topology = 0
        self.total_observed = 0
        self.rejected_frames = 0
        self.rejected_by_reason = dict(incomplete=0, future=0, stale=0)
        self.capture_format = None
        self.topo = None
        self.guest_notice = GuestNotice()

        self.source_kind = 'hotspot'
        self.selected = None
        self.input_host = ''
        self.owned_iphone = None
        self.station = None
        self.network_factory = NetworkEvidence
        self.picker_secret = secrets.token_bytes(32)
        self.discovery = same_wifi_network.Discovery()
        self.same_wifi_stats = {}
        self.same_wifi_cleanup = None
        self.same_wifi_armed = False

    def check_tools(self):
        if not shutil.which("tshark") and not os.environ.get("MYOT_TSHARK"):
            raise ValueError('Install Wireshark with its command-line tools, then restart this helper.')
        self.protocol_ready = ndpi_status()["ready"]

    def prepare(self):
        self.check_tools()
        if not self.capture_running:
            topology()
        return self.snapshot()

    def roster(self, kind, host):
        if kind == 'same_wifi' and not host:
            raw, rows = self.discovery.watch()
            topo = dict(interface=raw['interface'], gateway=raw['mac'], raw=raw,
                        profile=make_profile(raw['networks'], raw['addresses']+[raw['router']]))
        elif kind == 'iphone' and not host:
            try:
                topo, rows = None, iphone_wifi.devices()
            except (OSError, subprocess.TimeoutExpired):
                raise ValueError('The Mac device tools did not answer. Unlock the iPhone and check Xcode.') from None
        elif kind == 'router':
            topo, rows = router_wifi.inspect_router(host)
        else:
            raise ValueError('Choose a phone connection.')
        for row in rows:
            identity = f"{kind}/{host}/{row['key']}".encode()
            if kind == 'same_wifi': identity += ('/'+raw['signature']+'/'+row['address']).encode()
            row['id'] = hmac.digest(self.picker_secret, identity, 'sha256').hex()[:24]
        return topo, rows if kind == 'same_wifi' else sorted(rows, key=lambda row: (row['name'].casefold(), row['detail'], row['id']))

    def authorize_local_input(self, kind):
        if os.environ.get('MYOT_LAUNCH_AUTH') != '1' and kind != 'same_wifi':
            return
        required = os.environ.get('MYOT_CAPTURE_MODE') == 'sudo' or (kind == 'same_wifi' and sys.platform != 'win32')
        notice = kind == 'hotspot' and os.environ.get('MYOT_JOIN_WINDOW') == '1'
        if not (required or notice):
            return
        # The terminal belongs to the launcher. Credentials never enter the browser.
        try:
            with open('/dev/tty', 'rb+', buffering=0) as tty:
                if subprocess.run(['sudo', '-n', '-v'], stdin=tty, stdout=tty, stderr=subprocess.DEVNULL).returncode == 0:
                    return
                tty.write(b'\nMind Your Own Traffic: authorize the selected local input.\n')
                approved = subprocess.run(['sudo', '-v'], stdin=tty, stdout=tty, stderr=tty, timeout=75).returncode == 0
        except (OSError, subprocess.SubprocessError):
            approved = False
        if not approved:
            if required:
                raise ValueError('Allow the local packet reader in the launcher’s terminal, then choose the device again.')
            os.environ['MYOT_JOIN_WINDOW'] = '0'

    def prepare_input(self, data):
        kind = data.get('connection', 'hotspot')
        if kind == 'same_wifi' and data.get('participant_consent') is not True:
            raise ValueError('Confirm participant consent before connecting this phone.')
        self.check_tools()
        host = data.get('host', '')
        if 'method' in data and kind != 'same_wifi': raise ValueError('Choose a same-Wi-Fi method only for that connection.')
        if kind == 'hotspot':
            if 'device' in data or 'host' in data:
                raise ValueError('Choose one connection method.')
            topo = topology()
            self.authorize_local_input(kind)
            return kind, '', None, topo
        if not isinstance(data.get('device'), str):
            raise ValueError('Choose a device first.')
        topo, rows = self.roster(kind, host)
        selected = next((row for row in rows if row['id'] == data['device']), None)
        if not selected:
            raise ValueError('That device disconnected. Choose a device from the current list.')
        if kind == 'same_wifi':
            method=data.get('method','dual')
            if method not in ('dual','ipv4'): raise ValueError('Choose IPv4 + IPv6 or IPv4 only.')
            if sys.platform != 'darwin':
                same_wifi_network.require_no_forwarding(topo['raw'])
            same_wifi_network.selected_device(topo['raw'], selected['address'], selected['key'], 'ipv4' if sys.platform == 'darwin' else method)
            topo['method']=method
            self.authorize_local_input(kind)
        if kind == 'iphone':
            topo = iphone_wifi.topology()
            self.authorize_local_input(kind)
        return kind, host, selected, topo

    def same_input(self, data):
        return (self.source_kind == data.get('connection', 'hotspot') and self.input_host == data.get('host', '')
                and (self.selected or {}).get('id') == data.get('device')
                and (self.source_kind != 'same_wifi' or
                     (data.get('participant_consent') is True and self.topo.get('method') == data.get('method','dual'))))

    def start(self, prepared=None):
        if self.capture_running:
            return
        self.source_kind, self.input_host, self.selected, self.topo = prepared or self.prepare_input({})
        self.discovery.close()
        self.same_wifi_stats={};self.same_wifi_cleanup=None;self.same_wifi_armed=False
        self.station = None
        self.failure = None
        self.entries = {}
        self.identity = secrets.token_hex(8)
        self.capture_count = self.total_observed = self.rejected_frames = 0
        self.rejected_by_reason = dict(incomplete=0, future=0, stale=0)
        self.capture_drops = self.stats_at = self.capture_format = None
        self._stop = threading.Event()
        self.started = time.time()
        self.origin_ns = time.monotonic_ns()
        self.parser = MetadataParser(self.topo['gateway'], capture_profile=self.topo['profile'])
        self.network_factory = NetworkEvidence if self.source_kind == 'hotspot' else partial(NetworkEvidence, include_http=False)
        self._bursts = BurstBuffer(self.started)
        self._intake = CaptureIntake()
        self.intake_epoch = 0
        self.recover_until = 0
        self.last_topology = time.monotonic()
        user = pwd.getpwuid(os.getuid()).pw_name if os.name != "nt" else ""
        pipe = subprocess.DEVNULL
        if self.source_kind == 'same_wifi':
            self.station=bytes.fromhex(self.selected['key'].replace(':',''))
            command=[sys.executable,'-I','-B',str(HERE/'same_wifi_worker.py'),
                     '--ip',self.selected['address'],'--mac',self.selected['key'],
                     '--signature',self.topo['raw']['signature'],'--method',self.topo['method']]
            if sys.platform != 'win32': command=['sudo','-n','--',*command]
            pipe=subprocess.PIPE
        elif self.source_kind == 'router':
            self.station = bytes.fromhex(self.selected['key'].replace(':', ''))
            command = router_wifi.capture(self.input_host, self.topo, self.selected['key'])
            pipe = subprocess.PIPE
        elif self.source_kind == 'iphone':
            interface, owned = iphone_wifi.start_interface(self.selected['key'])
            self.owned_iphone = self.selected['key'] if owned else None
            self.station = iphone_wifi.PHONE
            command = iphone_wifi.capture(interface, user)
        else:
            command = capture_command(self.topo, user)
        self._process = subprocess.Popen(command, stdin=pipe, stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0)
        self.capture_running = True
        self._state = dict(state='scanning', message='Waiting for internet traffic',
                           connection=dict(state='connected', message='Wi-Fi reader connected'))
        self._threads = []
        tasks = [self.read_capture, self.read_stats, self.analyse]
        if self.source_kind in ('router','same_wifi'): tasks.append(self.router_heartbeat)
        if self.source_kind == 'router': tasks.append(self.guard_router)
        for task in tasks:
            thread = threading.Thread(target=task, daemon=True)
            self._threads.append(thread)
            thread.start()
        if self.source_kind == 'hotspot':
            self.guest_notice.start(self.topo)
            if self.failure:
                self.guest_notice.close()

    def router_heartbeat(self):
        try:
            while not self._stop.is_set():
                self._process.stdin.write(b'live\n')
                self._process.stdin.flush()
                if self._stop.wait(3):
                    break
        except (BrokenPipeError, OSError, ValueError):
            pass

    def guard_router(self):
        stopping, host, expected, device = self._stop, self.input_host, self.topo, self.selected['key']
        while not stopping.wait(15):
            try:
                topo, devices = router_wifi.inspect_router(host)
                if topo != expected or not any(row['key'] == device for row in devices):
                    raise ValueError('The selected device left this router. Choose a device to reconnect.')
            except (OSError, ValueError, subprocess.SubprocessError):
                if not stopping.is_set():
                    self.failure = 'Lost the router or the selected device. Choose a device to reconnect.'
                return

    def read_capture(self):
        try:
            if self.source_kind == 'iphone':
                self.capture_format = dict(format='pcapng', interface='iPhone Wi-Fi')
                packets = iphone_wifi.wifi_packets(self._process.stdout, self.topo['profile'])
            else:
                header = read_exact(self._process.stdout, 24)
                self.capture_format = capture_format(header)
                packets = pcap_packets(self._process.stdout, header=header)
            offset = None
            for stamp, frame, length in packets:
                if self._stop.is_set():
                    break
                if self.station and self.station not in (frame[:6], frame[6:12]):
                    continue
                if self.source_kind != 'hotspot':
                    # The source has its own clock. Preserve intervals and queue age.
                    delta = time.time() - stamp
                    offset = delta if offset is None else min(delta, offset)
                    stamp += offset
                self._intake.offer(stamp, frame, length)
                self.total_observed += 1
            if not self._stop.is_set() and not self.failure:
                self.failure = 'The device connection ended. Reconnect it and choose it again.'
        except Exception as e:
            if not self._stop.is_set() and not self.failure:
                detail = (' Received '+json.dumps(self.capture_format)+'.') if self.capture_format else ''
                self.failure = str(e)[:180]+detail
                print(self.failure,flush=True)
        finally:
            self._intake.close()

    def read_stats(self):
        for line in iter(self._process.stderr.readline, b''):
            if self.source_kind == 'same_wifi' and line.startswith(b'{') and len(line)<8192:
                try:
                    event=json.loads(line)
                    if event.get('event')=='armed': self.same_wifi_armed=True
                    elif event.get('event')=='stats':
                        previous=(self.same_wifi_stats or {}).get('drops',{})
                        current=event.get('drops',{})
                        lost=sum(max(0,int(current.get(k,0))-int(previous.get(k,0)))
                                 for k in ('relay_queue','analysis_queue'))
                        if lost:
                            self.capture_drops=(self.capture_drops or 0)+lost;self.stats_at=time.time()
                            self.recover_until=max(getattr(self,'recover_until',0),time.time()+1)
                        self.same_wifi_stats=event
                    elif event.get('event')=='stopped': self.same_wifi_cleanup=event.get('cleanup')
                    elif event.get('event')=='error': self.failure=str(event.get('message','Same-Wi-Fi stopped.'))[:300]
                except (ValueError,TypeError): pass
            count = capture_drop_report(line)
            if count is not None:
                self.capture_drops, self.stats_at = count, time.time()
            if b'password is required' in line or b'Permission denied' in line:
                self.failure = ('Check your router’s SSH key and packet-reader permissions.' if self.source_kind == 'router'
                                else 'Allow the local packet reader in the launcher’s terminal, then reconnect.')
            if b'data link type' in line or b'link-type' in line:
                print(line.decode('utf-8','replace').strip()[:240],flush=True)

    def analyse(self):
        try:
            while not self._stop.is_set() and not self.failure:
                now = time.time()
                if now-self.started >= self.minutes*60:
                    self.failure = 'Session ended. Start a new session to continue.'
                    break
                if self.source_kind == 'hotspot' and time.monotonic()-self.last_topology > 5:
                    current = topology()
                    if current != self.topo:
                        self.failure = 'Network topology changed. Capture stopped; restart the launcher.'
                        break
                    self.last_topology = time.monotonic()
                rows, epoch = self._intake.take(count=128, timeout=.02)
                lock_started = time.monotonic()
                with self._lock:
                    acquired = time.monotonic()
                    # take() may wait for a NEW packet. Its timestamp must be
                    # compared with the clock after that wait and lock, never
                    # with the earlier loop clock (which falsely rejects it).
                    now = time.time()
                    if epoch != self.intake_epoch:
                        self.intake_epoch = epoch
                        self.recover_until = now+1
                    for stamp, frame, length, queued in rows:
                        now = time.time()
                        age = now-stamp
                        rejected = ('incomplete' if len(frame) != length else
                                    'future' if age < 0 else 'stale' if age >= 2 else None)
                        if rejected:
                            self.rejected_frames += 1
                            self.rejected_by_reason[rejected] += 1
                            continue
                        meta = self.parser.parse(frame, stamp, length)
                        if not meta: continue
                        key = meta['phone_id']
                        station = frame[6:12] if meta['direction']=='up' else frame[:6]
                        if self.station and station != self.station:
                            continue
                        if key not in self.entries:
                            if len(self.entries) >= 1: continue
                            stream = PhoneStream(self.identity, key, self.topo['gateway'], station.hex(':'),
                                self.topo['profile'], origin_ns=self.origin_ns, network_factory=self.network_factory)
                            self.entries[key] = dict(stream=stream, name=self.selected['name'] if self.selected else 'Phone 1', last=now, counts={'up':0,'down':0})
                        p = self.entries[key]
                        p['last'] = now
                        p['counts'][meta['direction']] += 1
                        stream = p['stream']
                        if stream.meta_call is not None:
                            stream.meta_call.observe(frame, length, int(stamp*1e9), stream.elapsed())
                        stream.source.offer(stamp, frame, length)
                        self.capture_count += 1
                    for key, p in self.entries.items():
                        stream = p['stream']
                        available = not self.failure and now >= self.recover_until
                        for row in stream.advance(available=available, reason=self.failure or 'Capture discontinuity'):
                            if row['state'] == 'unavailable': continue
                            for stamp, direction, size in row.get('payload_events', []):
                                self._bursts.add(dict(phone_id=key, direction=direction, length=size,
                                    observed_at=self.started+stamp/1000), now)
                        if getattr(stream.source, 'error', None):
                            self.failure = 'Local analysis stopped: '+str(stream.source.error)[:200]
                            break
                self._intake.serviced(acquired-lock_started, time.monotonic()-acquired, len(rows))
        except Exception as e:
            self.failure = f'Local analysis stopped: {type(e).__name__}: {str(e)[:160]}'
        finally:
            if self.failure:
                self.guest_notice.close()
                self._stop.set()
                if self.source_kind == 'same_wifi' and self._process and self._process.stdin:
                    self._process.stdin.close()
                elif self._process and self._process.poll() is None:
                    self._process.terminate()

    def capture_health(self):
        return dict(capture_ready=bool(self.capture_running and not self.failure),
            capture_streams=int(self.capture_running), capture_drops=self.capture_drops,
            stats_age_s=time.time()-self.stats_at if self.stats_at else None,
            error=self.failure, timing=None, analysis=None,
            received_packets=self.total_observed, accepted_packets=self.capture_count,
            capture_format=self.capture_format,
            rejected_frames=self.rejected_frames,
            rejected_by_reason=dict(self.rejected_by_reason),
            intake=self._intake.snapshot() if self._intake else None,
            metadata_quality=dict(self.parser.quality) if hasattr(self,'parser') else None)

    def snapshot(self, *, include_history=True, history_cursors=None, purpose=None):
        with self._lock:
            result = super().snapshot(include_history=False)
            phones = []
            for key, p in self.entries.items():
                rec = p['stream'].snapshot(include_history=include_history,
                    cursor=history_cursors.get(key,{}) if history_cursors is not None else None, purpose=purpose)
                live = bool(self.capture_running and not self.failure and time.time()-p['last']<30)
                if not live:
                    rec.update(state='unavailable', selected=None, traffic={}, bins=[], burst_bytes=0)
                rec['capture_health'] = self.capture_health()
                phones.append(dict(id=key, name=p['name'], numbered_name=p['name'], registered=True,
                    associated=live, association_basis='internet traffic within 30 seconds', association_epoch=1,
                    waiting_to_rejoin=False, waiting_for_slot=False, removed=False, remembered=False,
                    signal_fresh=False, signal_age_s=None, raw_rssi_dbm=None, filtered_rssi_dbm=None,
                    calibrated=False, closeness=None, in_range=None, near_dbm=None, boundary_dbm=None,
                    distance={'state':'unavailable'}, zone='Distance unmeasured · fixed musical level',
                    calibration={'capture':None, 'mode':'unavailable'}, arrival={'show':False},
                    motion={'state':'unavailable'}, movement_settings={}, radio_link={'state':'unavailable'},
                    activity={'label':rec.get('selected') or 'unknown','state':rec['state'],'experimental':True},
                    phone_activity=rec, traffic=rec.get('traffic',{}), packet_counts=dict(p['counts']),
                    fixed_musical_control=FIXED_CONTROL))
            status = dict(self._state)
            if self.failure:
                status = dict(state='error',message=self.failure,connection=dict(state='disconnected',message=self.failure))
            result.update(phones=phones, auto_remove=False, status=status, input=self.source_kind,
                same_wifi=dict(self.same_wifi_stats, cleanup=self.same_wifi_cleanup) if self.source_kind=='same_wifi' else None,
                selected_device=self.selected['name'] if self.selected else None,
                activity_error=self.failure, warning='One phone · no distance measurement',
                connection_setup={'paired':True,'can_pair':False,'phone_management':False,'can_disconnect':False,'join_code_network':None},
                capture_health=self.capture_health())
            return result

    def poll(self, now):
        public = self.snapshot(include_history=False, purpose='engine')
        samples = []
        for p in public['phones']:
            if not p['associated']: continue
            # Private compatibility input, not radio evidence. Public snapshots
            # retain null RSSI/distance. The music engine requires a range.
            control = dict(p, calibrated=True, closeness=FIXED_CONTROL, near_dbm=-35,
                boundary_dbm=-80, margin_db=3, filtered_rssi_dbm=-50,
                calibration={'mode':'shared','capture':None})
            samples.append(dict(id=p['id'], name=p['name'], rssi=-50, observed=now, connectable=False, wifi=control))
        return samples, dict(public['status'], wifi=public)

    def burst_snapshot(self, after=0, request_capture=False):
        with self._lock:
            events, skipped = self._bursts.read(after) if self._bursts else ([],0)
            live = self.capture_running and not self.failure
            return dict(session=self.identity,sequence=self._bursts.sequence if self._bursts else 0,
                now_ms=(time.time()-self.started)*1000 if self.capture_running else 0,
                events=events if live else [],skipped=skipped,state='live' if live else 'waiting',
                message=self.failure or 'Phone Wi-Fi traffic',quality={'capture_drops':self.capture_drops})

    def packet_snapshot(self, phone, after=0, epoch='', evidence_after=0):
        with self._lock:
            p = self.entries.get(phone)
            return dict(p['stream'].packet_snapshot(after, epoch, evidence_after),health=self.capture_health()) if p else dict(state='inactive',updates=[])

    def rejoin_nearby(self, available): pass
    def spectrum_channel(self): return None
    def join_code_network(self): return None

    def command(self, action, body):
        if action == 'check': return self.prepare()
        raise ValueError('Configure Wi-Fi sharing in your operating system settings.')

    def stop(self):
        self.discovery.close()
        self.guest_notice.close()
        self._stop.set()
        process = self._process
        if self.source_kind=='same_wifi' and process:
            if process.stdin and not process.stdin.closed: process.stdin.close()
            try: process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                raise ValueError('Same-Wi-Fi restoration is still running. Wait and press End again.') from None
        elif process and process.poll() is None:
            process.terminate()
            try: process.wait(timeout=4)
            except subprocess.TimeoutExpired:
                raise ValueError('Packet reader did not stop. Press Ctrl-C in its Terminal.')
        for t in self._threads:
            if t is not threading.current_thread(): t.join(timeout=3)
        if self.source_kind=='same_wifi' and process and self.same_wifi_armed and not (self.same_wifi_cleanup or {}).get('verified'):
            raise ValueError('Same-Wi-Fi cleanup is unconfirmed. Rejoin Wi-Fi on the phone. If Retry End still fails, close and relaunch the tool before reconnecting.')
        if process:
            for pipe in (process.stdin, process.stdout, process.stderr):
                if pipe: pipe.close()
        if self.owned_iphone:
            iphone_wifi.stop_interface(self.owned_iphone)
            self.owned_iphone = None
        with self._lock:
            for p in self.entries.values(): p['stream'].close()
            self.entries.clear()
            self.capture_running = False
            self._process = None
            self.selected = self.station = None
            self.input_host = ''
            self.source_kind = 'hotspot'
            self._state = dict(state='idle',message='Wi-Fi capture stopped.',connection=dict(state='disconnected',message='Stopped'))


class SharedWifiRuntime(Runtime):
    def command(self, data):
        if isinstance(data, dict) and data.get('command') == 'devices':
            if set(data) - {'command', 'connection', 'host'}:
                raise ValueError('Unexpected device request.')
            if not self._wifi_operation.acquire(blocking=False):
                raise ValueError('A connection check is already in progress.')
            try:
                with self.lock:
                    if self.running or self.adapter is not None:
                        raise ValueError('End the current session to choose another device.')
                _, rows = self.wifi.roster(data.get('connection'), data.get('host', ''))
                same=data.get('connection')=='same_wifi'
                return {'devices': [{k: row[k] for k in ('id', 'name', 'detail')} for row in rows],
                        'scanning':self.wifi.discovery.scanning if same else False,
                        'message':self.wifi.discovery.message if same else ''}
            finally:
                self._wifi_operation.release()
        return super().command(data)

    def _sensing_devices(self, snapshot, now, prune=True, wifi_snapshot=None, include_history=True):
        if self.source['mode'] != 'wifi':
            return super()._sensing_devices(snapshot,now,prune,wifi_snapshot,include_history)
        public = wifi_snapshot or self.wifi.snapshot(include_history=include_history)
        phones = {p['id']:p for p in public['phones']}
        devices = []
        for device in snapshot['devices']:
            p = phones.get(device['id'],{})
            eligible = bool(p.get('associated') and self.running and not self.wifi.failure)
            d = dict(device, wifi=p, eligible=eligible, fresh=eligible,
                strength=FIXED_CONTROL, closeness=FIXED_CONTROL,
                value=FIXED_CONTROL if eligible and device['admitted'] and not device['muted'] and not self.panic else 0,
                trend_db_s=0,variation_db=0,control_source='fixed musical control; no radio measurement',
                activity=p.get('activity'))
            d.pop('signal_config',None)
            devices.append(d)
        return devices

    @staticmethod
    def without_signal(device):
        # GraphEngine needs its internal numeric control history. Remove it at
        # the public boundary, after graph evaluation has finished.
        device.update(raw_dbm=None, smoothed_dbm=None)
        device.pop('signal_config',None)
        if 'history' in device: device['history']=[]
        return device

    def _snapshot(self, *args, **kwargs):
        result=super()._snapshot(*args, **kwargs)
        if self.source['mode']=='wifi':
            result['devices']=[self.without_signal(d) for d in result['devices']]
        return result

    def detail(self, identifier):
        return self.without_signal(super().detail(identifier))


