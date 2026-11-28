"""Bounded one-phone Ethernet relay. Only this process may need capture privilege.

On macOS, forwarding flags are saved for the session and restored on exit.
The other desktop platforms use the bounded userspace relay.
The selected peers' temporary neighbour announcements are repaired on exit.
PCAP is streamed to the parent; no packet file is written.
"""
import argparse
import ctypes
import ctypes.util
import ipaddress
import json
import os
from pathlib import Path
import queue
import shutil
import signal
import struct
import subprocess
import sys
import threading
import time

if not __package__:
    sys.path.insert(0,str(Path(__file__).resolve().parent))
import same_wifi_network as net

SNAPLEN=262144
HEADER=struct.pack('<IHHIIII',0xa1b2c3d4,2,4,0,0,SNAPLEN,1)


def exclusive_session():
    """One relay per host/session, also sharing the original Mac helper lock."""
    if sys.platform=='win32':
        kernel=ctypes.WinDLL('kernel32',use_last_error=True)
        kernel.CreateMutexW.argtypes=[ctypes.c_void_p,ctypes.c_bool,ctypes.c_wchar_p]
        kernel.CreateMutexW.restype=ctypes.c_void_p
        kernel.CloseHandle.argtypes=[ctypes.c_void_p];kernel.ReleaseMutex.argtypes=[ctypes.c_void_p]
        handle=kernel.CreateMutexW(None,True,'Local\\MindYourOwnTrafficSameWifi')
        if not handle: raise ValueError('Could not reserve the Wi-Fi session.')
        if ctypes.get_last_error()==183:
            kernel.CloseHandle(handle);raise ValueError('Another Same-Wi-Fi session is already running. End it first.')
        def release(): kernel.ReleaseMutex(handle);kernel.CloseHandle(handle)
        return release
    import fcntl
    fd=os.open('/var/run/myot-same-wifi.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try: fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except OSError:
        os.close(fd);raise ValueError('Another Same-Wi-Fi session is already running. End it first.') from None
    return lambda:os.close(fd)


def mb(value): return bytes.fromhex(net.mac(value).replace(':',''))


def arp(sender_mac, destination_mac, sender_ip, claimed_mac, target_ip, operation=2):
    return (mb(destination_mac)+mb(sender_mac)+b'\x08\x06'+struct.pack('!HHBBH',1,0x0800,6,4,operation)
            +mb(claimed_mac)+ipaddress.IPv4Address(sender_ip).packed+mb(destination_mac)+ipaddress.IPv4Address(target_ip).packed)


def checksum(data):
    data+=bytes(len(data)%2)
    total=sum(struct.unpack('!'+str(len(data)//2)+'H',data))
    while total>>16: total=(total&65535)+(total>>16)
    return (~total)&65535


def neighbour_advertisement(sender_mac,destination_mac,source,destination,claimed_mac,router=False):
    src,dst=ipaddress.IPv6Address(source).packed,ipaddress.IPv6Address(destination).packed
    message=struct.pack('!BBHI',136,0,0,0x20000000|(0x80000000 if router else 0))+src+b'\x02\x01'+mb(claimed_mac)
    check=checksum(src+dst+struct.pack('!I3xB',len(message),58)+message)
    message=message[:2]+struct.pack('!H',check)+message[4:]
    return mb(destination_mac)+mb(sender_mac)+b'\x86\xdd'+struct.pack('!IHBB',6<<28,len(message),58,255)+src+dst+message


class Relay:
    def __init__(self,topo,selected,method):
        self.topo,self.selected,self.method=topo,selected,method
        self.addresses6=set(selected['addresses6'])
        self.networks=[ipaddress.ip_network(n) for n in topo['networks']]
        self.paths={v:dict(up=0,down=0) for v in ('ipv4','ipv6')}
    def external(self,address):
        return not (address.is_multicast or address.is_link_local or address.is_loopback or address.is_unspecified
                    or any(address in n for n in self.networks if n.version==address.version))
    def offer(self,frame):
        """Return only this phone's Internet frame, rewritten for the other leg."""
        if len(frame)<34 or len(frame)>SNAPLEN or frame[:6]!=mb(self.topo['mac']): return None
        typ=frame[12:14];up=frame[6:12]==mb(self.selected['mac'])
        if typ==b'\x08\x00':
            if frame[14]>>4!=4 or (frame[14]&15)<5 or len(frame)<14+int.from_bytes(frame[16:18],'big'): return None
            src,dst=(ipaddress.ip_address(frame[p:p+4]) for p in (26,30));family='ipv4'
            router=self.selected['gateway']
            if (str(src) if up else str(dst))!=self.selected['ip'] or not self.external(dst if up else src): return None
        elif typ==b'\x86\xdd' and self.method=='dual' and self.topo['router6']:
            if len(frame)<54 or frame[14]>>4!=6 or len(frame)<54+int.from_bytes(frame[18:20],'big'): return None
            src,dst=(ipaddress.ip_address(frame[p:p+16]) for p in (22,38));family='ipv6'
            router=self.selected['router6mac']
            if not self.external(dst if up else src): return None
            if up:
                if src.is_multicast or src.is_unspecified or src.is_link_local: return None
                if str(src) not in self.addresses6:
                    if len(self.addresses6)>=8: raise ValueError('The phone changed IPv6 addresses too often. End and reconnect.')
                    self.addresses6.add(str(src))
            elif str(dst) not in self.addresses6: return None
        else: return None
        if not up and frame[6:12]!=mb(router): return None
        target=router if up else self.selected['mac']
        forwarded=mb(target)+mb(self.topo['mac'])+frame[12:]
        # Feed only one phone-facing copy per packet to the activity reader.
        observed=frame if up else forwarded
        return forwarded,observed,family,'up' if up else 'down'
    def announcements(self,repair=False):
        t,p=self.topo,self.selected;own=t['mac']
        gateway=p['gateway'] if repair else own;phone=p['mac'] if repair else own
        frames=[arp(gateway,p['mac'],t['router'],gateway,p['ip']),arp(phone,p['gateway'],p['ip'],phone,t['router'])]
        if not repair:
            frames.append(arp(own,p['mac'],t['router'],own,p['ip'],1))
        if self.method=='dual' and t['router6']:
            gateway6=p['router6mac'] if repair else own
            frames.append(neighbour_advertisement(gateway6,p['mac'],t['router6'],p['link6'],gateway6,True))
            for address in sorted(self.addresses6):
                frames.append(neighbour_advertisement(phone,p['router6mac'],address,t['router6'],phone))
        return frames


class Injector:
    def __init__(self,interface):
        self.directory=None
        if sys.platform=='win32':
            folder=Path(os.environ.get('SystemRoot','C:/Windows'))/'System32/Npcap'
            if not (folder/'wpcap.dll').is_file(): raise ValueError('Install Npcap through the Wireshark installer.')
            self.directory=os.add_dll_directory(str(folder))
            library=str(folder/'wpcap.dll')
        else: library=ctypes.util.find_library('pcap')
        if not library: raise ValueError('The packet injection library is missing. Run the launcher setup.')
        self.lib=ctypes.CDLL(library)
        self.lib.pcap_open_live.argtypes=[ctypes.c_char_p,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_char_p]
        self.lib.pcap_open_live.restype=ctypes.c_void_p
        self.lib.pcap_datalink.argtypes=[ctypes.c_void_p];self.lib.pcap_datalink.restype=ctypes.c_int
        self.lib.pcap_sendpacket.argtypes=[ctypes.c_void_p,ctypes.c_void_p,ctypes.c_int];self.lib.pcap_sendpacket.restype=ctypes.c_int
        self.lib.pcap_close.argtypes=[ctypes.c_void_p]
        error=ctypes.create_string_buffer(256)
        self.handle=self.lib.pcap_open_live(interface.encode(),SNAPLEN,0,100,error)
        if not self.handle:
            raise ValueError('Packet access denied or unsupported. '+error.value.decode(errors='replace')[:180])
        if self.lib.pcap_datalink(self.handle)!=1:
            self.close();raise ValueError('This adapter does not expose Ethernet frames. Monitor/cooked capture is not supported.')
    def send(self,frame):
        if self.lib.pcap_sendpacket(self.handle,frame,len(frame)):
            raise ValueError('The Wi-Fi adapter refused packet transmission. Stopping and restoring the selected device.')
    def close(self):
        if self.handle: self.lib.pcap_close(self.handle);self.handle=None
        if self.directory: self.directory.close();self.directory=None


def capture_command(topo,selected):
    expression='ether dst '+topo['mac']+' and (ether src '+selected['mac']+' or ether src '+selected['gateway']
    if selected.get('router6mac') and selected['router6mac']!=selected['gateway']: expression+=' or ether src '+selected['router6mac']
    expression+=') and (ip or ip6)'
    if sys.platform=='win32':
        path=shutil.which('dumpcap') or str(Path(os.environ.get('ProgramFiles','C:/Program Files'))/'Wireshark/dumpcap.exe')
        return [path,'-i',topo['capture_interface'],'-y','EN10MB','-s',str(SNAPLEN),'-B','4','-P','-w','-','-f',expression]
    path='/usr/sbin/tcpdump' if sys.platform=='darwin' else shutil.which('tcpdump')
    if not path: raise ValueError('Install tcpdump with the launcher setup.')
    return [path,'-i',topo['capture_interface'],'-y','EN10MB','-n','-p','-U','--immediate-mode','-s',str(SNAPLEN),'-B','4096','-w','-',expression]


def packets(stream,on_ready=None):
    def read(size):
        result=b''
        while len(result)<size:
            part=stream.read(size-len(result))
            if not part:
                if result: raise ValueError('The packet stream ended mid-frame.')
                return b''
            result+=part
        return result
    header=read(24)
    endian={b'\xd4\xc3\xb2\xa1':'<',b'\xa1\xb2\xc3\xd4':'>'}.get(header[:4])
    if not endian or len(header)!=24: raise ValueError('Ethernet PCAP 2.4 capture is required.')
    major,minor,_,_,snap,link=struct.unpack(endian+'HHiIII',header[4:])
    if (major,minor,link)!=(2,4,1) or not 14<=snap<=SNAPLEN: raise ValueError('Unsupported capture format; no cooked/any capture is accepted.')
    if on_ready: on_ready()
    while True:
        record=read(16)
        if not record: return
        sec,usec,size,original=struct.unpack(endian+'IIII',record)
        if size>snap or usec>=1000000: raise ValueError('Invalid bounded packet record.')
        frame=read(size)
        if len(frame)!=size: raise ValueError('Incomplete capture frame.')
        if size==original: yield sec,usec,frame


def require_current_peers(topo, selected, peers, method):
    if peers.get(selected['ip']) != selected['mac']:
        raise ValueError('The selected device address changed; the session stopped.')
    if peers.get(topo['router']) != selected['gateway']:
        raise ValueError('The router address changed; the session stopped.')
    if method == 'dual' and topo.get('router6') and peers.get(topo['router6']) != selected['router6mac']:
        raise ValueError('The IPv6 router address changed; the session stopped.')


def worker(options):
    stop=threading.Event();ready=threading.Event();heartbeat=[time.monotonic()];reader=None;injector=None;relay=None;announced=False;release=None
    incoming=queue.Queue(maxsize=128);outgoing=queue.Queue(maxsize=128)
    drops={'relay_queue':0,'analysis_queue':0};failures=[];cleanup={'verified':False,'repairs':0,'errors':[]}
    def report(**value): print(json.dumps(value),file=sys.stderr,flush=True)
    def controls():
        try:
            # The parent can keep its control pipe open while waiting for our
            # exit. A blocked daemon must not hold Python's buffered stdin lock
            # when the interpreter finalizes its standard streams.
            for line in sys.stdin.buffer.raw:
                if line!=b'live\n': break
                heartbeat[0]=time.monotonic()
        finally: stop.set()
    threading.Thread(target=controls,daemon=True).start()
    for sig in (signal.SIGINT,signal.SIGTERM,*([signal.SIGHUP] if hasattr(signal,'SIGHUP') else [])):
        signal.signal(sig,lambda *_:stop.set())
    def read_capture():
        try:
            for record in packets(reader.stdout,ready.set):
                if stop.is_set(): return
                try: incoming.put_nowait(record)
                except queue.Full: drops['relay_queue']+=1
            if not stop.is_set(): failures.append('The Ethernet capture reader ended.');stop.set()
        except Exception as exc: failures.append(str(exc));stop.set()
    def read_errors():
        for line in reader.stderr:
            if b'permission' in line.lower() or b'not permitted' in line.lower():
                failures.append('Capture permission was denied. Check the setup instructions.');stop.set()
    def write_capture():
        def write(data):
            while data:
                size=os.write(sys.stdout.fileno(),data)
                data=data[size:]
        try:
            write(HEADER)
            while not stop.is_set():
                try: sec,usec,frame=outgoing.get(timeout=.2)
                except queue.Empty: continue
                write(struct.pack('<IIII',sec,usec,len(frame),len(frame))+frame)
        except (BrokenPipeError,OSError): stop.set()
    def guard_network():
        while not stop.wait(5):
            try:
                if net.topology()['signature']!=topo['signature']: raise ValueError('Wi-Fi changed; the session stopped.')
                require_current_peers(topo, selected, net.neighbours(topo), options.method)
                net.require_no_forwarding(topo)
            except Exception as exc:
                failures.append(str(exc)[:300]);stop.set();return
    try:
        topo=net.topology()
        if topo['signature']!=options.signature: raise ValueError('The Wi-Fi network changed. Select the phone again.')
        net.require_no_forwarding(topo)
        selected=net.selected_device(topo,options.ip,options.mac,options.method)
        release=exclusive_session()
        relay=Relay(topo,selected,options.method)
        injector=Injector(topo['capture_interface'])
        reader=subprocess.Popen(capture_command(topo,selected),stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,bufsize=0)
        for task in (read_capture,read_errors,write_capture): threading.Thread(target=task,daemon=True).start()
        if not ready.wait(4) or stop.is_set(): raise ValueError('Ethernet packet capture did not become ready. No redirection was started.')
        report(event='armed')  # Flushed before the first neighbour change.
        threading.Thread(target=guard_network,daemon=True).start()
        began=time.monotonic();last_announce=0
        while not stop.is_set():
            now=time.monotonic()
            if now-began>=600 or now-heartbeat[0]>10: break
            if now-last_announce>=1:
                announced=True
                for frame in relay.announcements(): injector.send(frame)
                report(event='stats',paths=relay.paths,drops=drops,remaining_s=max(0,int(600-(now-began))),ipv6=bool(topo['router6'] and options.method=='dual'))
                last_announce=now
            try: sec,usec,frame=incoming.get(timeout=.03)
            except queue.Empty: continue
            before=len(relay.addresses6)
            result=relay.offer(frame)
            if result:
                if len(relay.addresses6)!=before:
                    for announcement in relay.announcements(): injector.send(announcement)
                forwarded,observed,family,direction=result
                injector.send(forwarded);relay.paths[family][direction]+=1
                try: outgoing.put_nowait((sec,usec,observed))
                except queue.Full: drops['analysis_queue']+=1
    except Exception as exc: failures.append(str(exc)[:300])
    finally:
        stop.set()
        if announced and injector and relay:
            for _ in range(4):
                try:
                    for frame in relay.announcements(repair=True): injector.send(frame);cleanup['repairs']+=1
                except Exception as exc: cleanup['errors'].append(str(exc)[:200])
                time.sleep(.25)
        if reader:
            try:
                reader.terminate()
                try: reader.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    reader.kill();reader.wait(timeout=2);cleanup['reader_forced_stop']=True
            except Exception as exc: cleanup['errors'].append('Reader exit unconfirmed: '+str(exc)[:150])
        if injector:
            try: injector.close()
            except Exception as exc: cleanup['errors'].append(str(exc)[:150])
        if release: release()
        cleanup['verified']=not cleanup['errors']
        cleanup['remote_caches_verified']=False
        for message in failures: report(event='error',message=message)
        report(event='stopped',cleanup=cleanup)
    return 0 if cleanup['verified'] and not failures else 1


def mac_worker(options):
    """Use the original installation's macOS forwarding and restoration path."""
    sys.path.insert(0, str(Path(__file__).resolve().parent / 'app'))
    import pwd
    from airfield import same_wifi_network as macnet
    from airfield import same_wifi_packets as macpackets

    stopping = threading.Event()
    ready = threading.Event()
    heartbeat = [time.monotonic()]
    outgoing = queue.Queue(maxsize=128)
    failures = []
    cleanup = {'verified': True, 'errors': []}
    drops = {'analysis_queue': 0}
    stage = reader = release = None
    threads = []

    def report(**value):
        print(json.dumps(value), file=sys.stderr, flush=True)

    def controls():
        # Read the OS descriptor so shutdown cannot deadlock on buffered stdin.
        import select
        pending = b''
        try:
            while not stopping.is_set():
                if not select.select([sys.stdin.fileno()], [], [], .2)[0]:
                    continue
                chunk = os.read(sys.stdin.fileno(), 1024)
                if not chunk:
                    break
                pending += chunk
                while b'\n' in pending:
                    line, pending = pending.split(b'\n', 1)
                    if line != b'live':
                        return
                    heartbeat[0] = time.monotonic()
                if len(pending) > 16:
                    break
        finally:
            stopping.set()

    def write_capture():
        def write(data):
            while data:
                data = data[os.write(sys.stdout.fileno(), data):]
        try:
            write(HEADER)
            while not stopping.is_set():
                try:
                    sec, usec, frame = outgoing.get(timeout=.2)
                except queue.Empty:
                    continue
                write(struct.pack('<IIII', sec, usec, len(frame), len(frame)) + frame)
        except OSError:
            stopping.set()

    def capture():
        try:
            for sec, usec, frame in packets(reader.stdout, ready.set):
                if stopping.is_set():
                    break
                peer = selection.arp_peer(frame)
                if peer:
                    stage.respond_arp(peer)
                if selection.offer(frame) and stage.active:
                    try:
                        outgoing.put_nowait((sec, usec, frame))
                    except queue.Full:
                        drops['analysis_queue'] += 1
            if not stopping.is_set():
                raise ValueError('The Ethernet capture reader ended.')
        except Exception as exc:
            if not stopping.is_set():
                failures.append(str(exc)[:300])
                stopping.set()
        finally:
            ready.set()

    def diagnostics():
        for line in reader.stderr:
            if b'permission' in line.lower() or b'not permitted' in line.lower():
                failures.append('Capture permission was denied. Allow the packet reader in Terminal.')
                stopping.set()

    def start_thread(target):
        thread = threading.Thread(target=target, daemon=True)
        threads.append(thread)
        thread.start()

    start_thread(controls)
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, lambda *_: stopping.set())
    try:
        release = exclusive_session()
        if net.topology()['signature'] != options.signature:
            raise ValueError('The Wi-Fi network changed. Select the phone again.')
        topo = macnet.wifi_topology()
        phone = macnet.validate_phone(options.ip, topo)
        selected = macnet.phone_mac(topo, phone)
        gateway = macnet.router_mac(topo)
        if selected != options.mac:
            raise ValueError('That address now belongs to a different device. Select the phone again.')
        v6 = macnet.ipv6_info(topo, selected)
        method = 'arp_ndp' if options.method == 'dual' else 'arp_both'
        if method == 'arp_ndp' and not v6['available']:
            raise ValueError('IPv6 neighbours are unavailable. Wake the phone and retry, or select IPv4 only.')
        profile = macpackets.profile_for(topo, v6, macnet.root_command(['/sbin/ifconfig', '-a']))
        selection = macpackets.Selection(topo, phone, selected, gateway, v6, profile)
        stage = macnet.Stage(method, topo, phone, selected, gateway, v6)
        user = pwd.getpwuid(int(os.environ.get('SUDO_UID', os.getuid()))).pw_name
        reader = subprocess.Popen(macpackets.capture_command(topo, phone, selected, gateway, v6, user),
                                  stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, bufsize=0)
        for target in (capture, diagnostics, write_capture):
            start_thread(target)
        if not ready.wait(6) or stopping.is_set() or reader.poll() is not None:
            raise ValueError(failures[0] if failures else 'Ethernet capture did not become ready.')
        macnet.require_same_network(topo, macnet.wifi_topology())
        if stopping.is_set() or time.monotonic() - heartbeat[0] > 10:
            raise ValueError('The app closed before the connection could start.')
        # Signal ownership before start, which may change settings then fail.
        report(event='armed')
        stage.start()
        began = time.monotonic()
        last_guard = last_tick = 0
        while not stopping.wait(.2):
            now = time.monotonic()
            if now - began >= 600 or now - heartbeat[0] > 10:
                break
            if reader.poll() is not None:
                raise ValueError('The Ethernet capture reader ended.')
            if now - last_tick >= 1:
                with selection.lock, stage.send_lock:
                    stage.v6['phone_addresses'] = sorted(selection.addresses)
                stage.tick()
                observed = selection.snapshot()
                paths = {family: {'up': row['phone_to_mac'], 'down': row['mac_to_phone']}
                         for family, row in observed['paths'].items()}
                report(event='stats', paths=paths, forwarding_paths=observed['paths'],
                       drops=drops, remaining_s=max(0, int(600 - (now - began))),
                       ipv6=method == 'arp_ndp')
                last_tick = now
            if now - last_guard >= 5:
                macnet.require_same_network(topo, macnet.wifi_topology())
                if macnet.phone_mac(topo, phone) != selected or macnet.router_mac(topo) != gateway:
                    raise ValueError('The phone or router address changed. Restoring the connection.')
                if method == 'arp_ndp':
                    current = macnet.ipv6_info(topo, selected)
                    if not current['available'] or any(current.get(k) != v6.get(k) for k in ('router', 'router_mac')):
                        raise ValueError('The IPv6 route changed. Restoring the connection.')
                stage.route.check()
                last_guard = now
    except Exception as exc:
        failures.append(str(exc)[:300])
    finally:
        stopping.set()
        if stage:
            try:
                cleanup = stage.cleanup()
            except Exception as exc:
                cleanup = {'verified': False, 'errors': [str(exc)[:300]]}
        if reader:
            try:
                reader.terminate()
                try:
                    reader.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    reader.kill()
                    reader.wait(timeout=2)
                    cleanup['reader_forced_stop'] = True
            except Exception as exc:
                cleanup['verified'] = False
                cleanup.setdefault('errors', []).append('Reader exit unconfirmed: ' + str(exc)[:150])
        for thread in threads:
            thread.join(timeout=.5)
        if release:
            release()
        for message in failures:
            report(event='error', message=message)
        report(event='stopped', cleanup=cleanup)
    return 0 if cleanup['verified'] and not failures else 1


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--ip',required=True);parser.add_argument('--mac',required=True)
    parser.add_argument('--signature',required=True);parser.add_argument('--method',choices=['dual','ipv4'],default='dual')
    args=parser.parse_args()
    return mac_worker(args) if sys.platform == "darwin" else worker(args)

if __name__=='__main__': sys.exit(main())
