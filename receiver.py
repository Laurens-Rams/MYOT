"""Capture and analyse one phone on the computer’s shared Wi-Fi network."""
from __future__ import annotations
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

    def prepare(self):
        if not self.capture_running:
            self.topo = topology()
        if not shutil.which("tshark") and not os.environ.get("MYOT_TSHARK"):
            raise ValueError('Install Wireshark with its command-line tools, then restart this helper.')
        status = ndpi_status()
        self.protocol_ready = status["ready"]
        if not self.capture_running:
            self._state = dict(state='idle', message='Shared Wi-Fi checked. No capture started.', connection=dict(state='connected', message='Local Wi-Fi interface'))
        return self.snapshot()

    def start(self):
        if self.capture_running:
            return
        self.prepare()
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
        self._bursts = BurstBuffer(self.started)
        self._intake = CaptureIntake()
        self.intake_epoch = 0
        self.recover_until = 0
        self.last_topology = time.monotonic()
        user = pwd.getpwuid(os.getuid()).pw_name if os.name != "nt" else ""
        # Only the OS packet reader is elevated. It drops to the login user.
        command = capture_command(self.topo, user)
        self._process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0)
        self.capture_running = True
        self._state = dict(state='scanning', message='Reading your phone’s traffic', connection=dict(state='connected', message='Reading the phone-facing bridge'))
        self._threads = []
        for task in (self.read_capture, self.read_stats, self.analyse):
            t = threading.Thread(target=task, daemon=True); self._threads.append(t); t.start()
        self.guest_notice.start(self.topo)
        if self.failure:
            self.guest_notice.close()

    def read_capture(self):
        try:
            header=read_exact(self._process.stdout,24)
            self.capture_format=capture_format(header)
            print('Capture format:', json.dumps(self.capture_format), flush=True)
            for stamp, frame, length in pcap_packets(self._process.stdout,header=header):
                if self._stop.is_set(): break
                self._intake.offer(stamp, frame, length)
                self.total_observed += 1
            if not self._stop.is_set(): self.failure = 'The packet reader ended. Restart the helper to continue.'
        except Exception as e:
            if not self._stop.is_set():
                detail = (' Received '+json.dumps(self.capture_format)+'.') if self.capture_format else ''
                self.failure = str(e)[:180]+detail
                print(self.failure,flush=True)
        finally:
            self._intake.close()

    def read_stats(self):
        for line in iter(self._process.stderr.readline, b''):
            count = capture_drop_report(line)
            if count is not None:
                self.capture_drops, self.stats_at = count, time.time()
            if b'password is required' in line or b'Permission denied' in line:
                self.failure = 'Restart the helper and allow the packet reader when asked.'
            if b'data link type' in line or b'link-type' in line:
                print(line.decode('utf-8','replace').strip()[:240],flush=True)

    def analyse(self):
        try:
            while not self._stop.is_set():
                now = time.time()
                if now-self.started >= self.minutes*60:
                    self.failure = 'Session ended. Start a new session to continue.'
                    break
                if time.monotonic()-self.last_topology > 5:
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
                        if key not in self.entries:
                            if len(self.entries) >= 1: continue
                            stream = PhoneStream(self.identity, key, self.topo['gateway'], station.hex(':'),
                                self.topo['profile'], origin_ns=self.origin_ns, network_factory=NetworkEvidence)
                            self.entries[key] = dict(stream=stream, name=f'Phone {len(self.entries)+1}', last=now, counts={'up':0,'down':0})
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
                self._intake.serviced(acquired-lock_started, time.monotonic()-acquired, len(rows))
        except Exception as e:
            self.failure = f'Local analysis stopped: {type(e).__name__}: {str(e)[:160]}'
        finally:
            if self.failure:
                self.guest_notice.close()
                self._stop.set()
                if self._process and self._process.poll() is None:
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
            result.update(phones=phones, auto_remove=False, status=status,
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
                message=self.failure or 'Mac sharing traffic',quality={'capture_drops':self.capture_drops})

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
        self.guest_notice.close()
        self._stop.set()
        process = self._process
        if process and process.poll() is None:
            process.terminate()
            try: process.wait(timeout=4)
            except subprocess.TimeoutExpired:
                raise ValueError('Packet reader did not stop. Press Ctrl-C in its Terminal.')
        for t in self._threads:
            if t is not threading.current_thread(): t.join(timeout=3)
        with self._lock:
            for p in self.entries.values(): p['stream'].close()
            self.entries.clear()
            self.capture_running = False
            self._process = None
            self._state = dict(state='idle',message='Mac sharing capture stopped.',connection=dict(state='disconnected',message='Stopped'))


class SharedWifiRuntime(Runtime):
    def command(self, data):
        if data.get('command') == 'start' and data.get('mode') != 'wifi':
            raise ValueError('This receiver only supports shared Wi-Fi.')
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


