"""Read-only desktop Wi-Fi topology and bounded, leased device discovery."""
import concurrent.futures
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time


def run(args, timeout=4):
    result = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True,
                            text=True, errors='replace', timeout=timeout)
    if result.returncode:
        raise ValueError('The Wi-Fi network check did not finish. Check the connection and try again.')
    return result.stdout


def powershell(script):
    return json.loads(run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script], 8) or 'null')


def mac(value):
    parts = value.lower().replace('-', ':').split(':')
    if len(parts) != 6 or any(not re.fullmatch('[0-9a-f]{1,2}', p) for p in parts):
        raise ValueError('Invalid device address.')
    value = ':'.join(p.zfill(2) for p in parts)
    if int(parts[0], 16) & 1 or value == '00:00:00:00:00:00':
        raise ValueError('A distinct unicast device is required.')
    return value


def normalize(raw):
    iface = raw['interface']
    if not re.fullmatch(r'[a-zA-Z0-9_.:-]{1,80}', iface):
        raise ValueError('This Wi-Fi adapter is not supported.')
    addresses = [ipaddress.ip_interface(a.split('%')[0]) for a in raw['addresses']]
    router = ipaddress.IPv4Address(raw['router'])
    v4 = next((a for a in addresses if a.version == 4 and router in a.network), None)
    private = [ipaddress.ip_network(n) for n in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')]
    if not v4 or not any(v4.ip in n and router in n for n in private):
        raise ValueError('Same Wi-Fi needs a private home/exhibition IPv4 network. Use direct router capture on other networks.')
    if not 16 <= v4.network.prefixlen <= 30 or v4.ip == router:
        raise ValueError('This network layout is not supported by the same-Wi-Fi test.')
    v6router = raw.get('router6', '').split('%')[0]
    if v6router:
        v6router = str(ipaddress.IPv6Address(v6router))
    result = dict(interface=iface, capture_interface=raw.get('capture_interface',iface),
                  mac=mac(raw['mac']), address=str(v4.ip), router=str(router), network=str(v4.network),
                  addresses=[str(a.ip) for a in addresses], networks=sorted({str(a.network) for a in addresses}),
                  router6=v6router, platform=raw.get('platform',sys.platform))
    identity = {k:result[k] for k in ('interface','capture_interface','mac','address','router','network','router6','networks')}
    result['signature'] = hashlib.sha256(json.dumps(identity,sort_keys=True).encode()).hexdigest()
    return result


def topology():
    if sys.platform == 'darwin':
        route = run(['/sbin/route','-n','get','default'])
        iface = re.search(r'interface:\s*(\S+)',route)
        gateway = re.search(r'gateway:\s*([\d.]+)',route)
        ports = run(['/usr/sbin/networksetup','-listallhardwareports'])
        wireless = re.findall(r'Hardware Port: (?:Wi-Fi|AirPort)\nDevice: (\S+)',ports)
        if not iface or not gateway or iface[1] not in wireless:
            raise ValueError('Connect this Mac directly to the same Wi-Fi as the phone. Pause the computer VPN for this test.')
        raw = run(['/sbin/ifconfig','-a'])
        if re.search(r'member: ap\d+\b',raw):
            raise ValueError('Turn Internet Sharing off for Same Wi-Fi. Use Computer hotspot if you want to keep sharing.')
        match = re.search(r'(?ms)^'+re.escape(iface[1])+r':.*?(?=^\w[^\n]*: flags=|\Z)',raw)
        if not match:
            raise ValueError('The Wi-Fi adapter changed. Reopen the device list.')
        block = match[0]
        hardware = re.search(r'\bether (\S+)',block)
        if not hardware:
            raise ValueError('This Wi-Fi adapter does not expose an Ethernet address.')
        addresses = []
        for address, mask in re.findall(r'\binet ([\d.]+) netmask (0x[0-9a-f]+)',block):
            addresses.append(address+'/'+str(ipaddress.IPv4Address(int(mask,16))))
        addresses += [a.split('%')[0]+'/'+p for a,p in re.findall(r'\binet6 (\S+) prefixlen (\d+)',block)]
        router6 = ''
        try:
            r6 = run(['/sbin/route','-n','get','-inet6','default'])
            match = re.search(r'gateway:\s*(\S+)',r6)
            if match and re.search(r'interface:\s*'+re.escape(iface[1])+r'\b',r6): router6=match[1]
        except ValueError: pass
        return normalize(dict(interface=iface[1],router=gateway[1],router6=router6,
                              mac=hardware[1],addresses=addresses))
    if sys.platform.startswith('linux'):
        routes = json.loads(run(['ip','-j','-4','route','get','1.1.1.1']))
        route = routes[0] if len(routes)==1 else {}
        iface = route.get('dev','')
        if not re.fullmatch(r'[\w.:-]+',iface) or not Path('/sys/class/net',iface,'wireless').exists():
            raise ValueError('Use a native Linux computer connected by Wi-Fi. WSL, containers and VPN routes are not supported.')
        links=json.loads(run(['ip','-j','address','show','dev',iface]))
        link=links[0]
        addresses=[a['local']+'/'+str(a['prefixlen']) for a in link['addr_info'] if a['family'] in ('inet','inet6')]
        r6=json.loads(run(['ip','-j','-6','route','show','default','dev',iface]))
        return normalize(dict(interface=iface,mac=link['address'],router=route.get('gateway',''),
                              router6=r6[0].get('gateway','') if r6 else '',addresses=addresses))
    if sys.platform == 'win32':
        # Object properties are stable on non-English Windows installations.
        data=powershell("$ErrorActionPreference='Stop'; $r=Get-NetRoute -PolicyStore ActiveStore -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1; "
            "$a=Get-NetAdapter -IncludeHidden | Where-Object { $_.ifIndex -eq $r.InterfaceIndex } | Select-Object -First 1; "
            "$ips=@(Get-NetIPAddress -InterfaceIndex $r.InterfaceIndex | ForEach-Object { $_.IPAddress+'/'+$_.PrefixLength }); "
            "$r6=Get-NetRoute -PolicyStore ActiveStore -InterfaceIndex $r.InterfaceIndex -AddressFamily IPv6 -DestinationPrefix '::/0' -ErrorAction SilentlyContinue | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1; "
            "[pscustomobject]@{index=$r.InterfaceIndex;guid=$a.InterfaceGuid;medium=[int]$a.NdisPhysicalMedium;mac=$a.MacAddress;router=$r.NextHop;router6=$r6.NextHop;addresses=$ips} | ConvertTo-Json -Compress")
        if not data or data['medium'] not in (1,9):
            raise ValueError('Connect Windows directly to the same Wi-Fi. Turn Mobile hotspot off and pause the computer VPN for this test.')
        guid=str(data['guid']).strip('{}')
        if not re.fullmatch(r'[0-9a-fA-F-]{36}',guid): raise ValueError('The Wi-Fi adapter has no capture identifier.')
        return normalize(dict(interface=str(data['index']),capture_interface='\\Device\\NPF_{'+guid+'}',
                              mac=data['mac'],router=data['router'],router6=data.get('router6') or '',addresses=data['addresses']))
    raise ValueError('Host the tool on macOS, Windows or a native Linux computer. Phones and tablets join as participants.')


def neighbours(topo):
    rows=[]
    if sys.platform == 'darwin':
        for ip, address, iface in re.findall(r'\(([^)]+)\) at ([\w:]+) on (\S+)',run(['/usr/sbin/arp','-an'])):
            if iface == topo['interface']: rows.append((ip,address))
        for line in run(['/usr/sbin/ndp','-an']).splitlines():
            fields=line.split()
            if len(fields)>2 and fields[2]==topo['interface']: rows.append((fields[0].split('%')[0],fields[1]))
    elif sys.platform.startswith('linux'):
        rows=[(r.get('dst',''),r.get('lladdr','')) for r in json.loads(run(['ip','-j','neigh','show','dev',topo['interface']]))]
    elif sys.platform == 'win32':
        raw=powershell('Get-NetNeighbor -InterfaceIndex '+topo['interface']+' | Select-Object IPAddress,LinkLayerAddress | ConvertTo-Json -Compress')
        rows=[(r['IPAddress'],r['LinkLayerAddress']) for r in (raw if isinstance(raw,list) else [raw] if raw else [])]
    result={}
    for ip,address in rows:
        try:
            ip=str(ipaddress.ip_address(ip));address=mac(address)
            result[ip]=address
        except ValueError: pass
    return result


def probe(ip):
    args = (['ping','-n','1','-w','350',ip] if sys.platform=='win32' else
            ['/sbin/ping','-n','-c','1','-W','350','-t','1',ip] if sys.platform=='darwin' else
            ['ping','-n','-c','1','-W','1',ip])
    try: return subprocess.run(args,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=1.5).returncode==0
    except (OSError,subprocess.SubprocessError): return False


def probe_ipv6_neighbours(topo):
    if not topo['router6']: return
    iface=topo['interface']
    args=(['ping','-6','-n','1','-w','350','ff02::1%'+iface] if sys.platform=='win32' else
          ['/sbin/ping6','-n','-c','1','-I',iface,'ff02::1%'+iface] if sys.platform=='darwin' else
          ['ping','-6','-n','-c','1','-W','1','-I',iface,'ff02::1'])
    try: subprocess.run(args,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=1.5)
    except (OSError,subprocess.SubprocessError): pass


def require_no_forwarding(topo):
    """Avoid duplicate forwarding by an existing router/hotspot service."""
    if sys.platform=='darwin':
        enabled=any(run(['/usr/sbin/sysctl','-n',key]).strip()!='0' for key in ('net.inet.ip.forwarding','net.inet6.ip6.forwarding'))
    elif sys.platform.startswith('linux'):
        enabled=any(Path(path).read_text().strip()!='0' for path in (
            '/proc/sys/net/ipv4/ip_forward','/proc/sys/net/ipv6/conf/'+topo['interface']+'/forwarding'))
    elif sys.platform=='win32':
        values=powershell('Get-NetIPInterface -InterfaceIndex '+topo['interface']+' | ForEach-Object { $_.Forwarding.ToString() } | ConvertTo-Json -Compress')
        enabled='Enabled' in (values if isinstance(values,list) else [values])
    else: enabled=True
    if enabled: raise ValueError('This computer is already forwarding network traffic. Stop its hotspot/router service before using Same Wi-Fi, or choose another connection option.')


def selected_device(topo, ip, address, method):
    address=mac(address);ip=ipaddress.IPv4Address(ip);network=ipaddress.ip_network(topo['network'])
    if ip not in network or str(ip) in (topo['address'],topo['router']) or ip in (network.network_address,network.broadcast_address):
        raise ValueError('Choose a distinct phone on this Wi-Fi.')
    peers=neighbours(topo)
    if peers.get(str(ip)) != address or address in (topo['mac'],peers.get(topo['router'])):
        raise ValueError('The selected device changed or left Wi-Fi. Wake it and select it again.')
    gateway=peers.get(topo['router'])
    if not gateway: raise ValueError('Router neighbour unavailable. Open a website on this computer and try again.')
    addresses6=sorted(k for k,v in peers.items() if ':' in k and v==address)
    link=next((a for a in addresses6 if ipaddress.ip_address(a).is_link_local),'')
    router6mac=peers.get(topo['router6'])
    if method=='dual' and topo['router6'] and (not link or not router6mac):
        raise ValueError('IPv6 neighbours are not visible yet. Wake the phone and retry, or explicitly choose IPv4 only (IPv6 may bypass).')
    return dict(ip=str(ip),mac=address,gateway=gateway,router6mac=router6mac,link6=link,addresses6=addresses6)


def ptr_name(output, reverse):
    """Accept a PTR result for this address, including DNS-SD's numeric format."""
    if isinstance(output, bytes):
        output = output.decode('utf-8', errors='replace')
    pattern = re.compile(re.escape(reverse) + r'\.?\s+(?:PTR|12)\s+(?:IN|1)\s+(?:\d+\s+)?(.+?)\s*$')
    for line in (output or '').splitlines():
        if not re.search(r'\bAdd\b', line):
            continue
        match = pattern.search(line)
        if not match:
            continue
        value = match[1]
        # dns-sd prints absolute PTR names with a final dot. Failure messages
        # such as "No Such Record" must never become device labels.
        if not value.endswith('.') or len(value) > 254:
            continue
        name = value[:-1]
        if not name or any(not char.isprintable() or char.isspace() for char in name):
            continue
        if any(not label or len(label) > 63 for label in name.split('.')):
            continue
        name = re.sub(r'\\([0-9]{3})', lambda item: chr(int(item[1])) if int(item[1]) <= 255 else '', name)
        if all(char.isprintable() for char in name):
            return name[:80]
    return ''


def device_name(topo, address):
    """Prefer a phone-advertised name, then fall back to the network resolver."""
    if sys.platform != 'darwin':
        return ''
    reverse = ipaddress.IPv4Address(address).reverse_pointer
    for extra in (['-fmc'], []):
        try:
            result = subprocess.run(['/usr/bin/dns-sd', '-i', topo['interface'], '-t', '2',
                                     *extra, '-Q', reverse, 'PTR'],
                                    capture_output=True, text=True, timeout=3)
            output = result.stdout
        except subprocess.TimeoutExpired as error:
            # A result may arrive before the command's deadline.
            output = error.stdout
        except (OSError, subprocess.SubprocessError):
            return ''
        name = ptr_name(output, reverse)
        if name:
            return name
    return ''


def display_device_name(value):
    """Format the advertised hostname while keeping selection tied to IP/MAC."""
    label = value.split('.', 1)[0]
    words = re.sub(r'[-_]+', ' ', label).split()
    spelling = {'iphone': 'iPhone', 'ipad': 'iPad', 'ipod': 'iPod',
                'macbook': 'MacBook', 'imac': 'iMac'}
    return ' '.join(spelling.get(word.casefold(), word) for word in words)


class Discovery:
    """Lease discovery while the picker is open, including advertised names."""
    def __init__(self):
        self.lock = threading.Lock()
        self.until = 0
        self.thread = None
        self.devices = []
        self.message = ''
        self.scanning = False
        self.signature = ''
        self.last_v6 = 0
        self.names = {}
        self.stopping = threading.Event()

    def close(self):
        with self.lock:
            self.until = 0
            self.stopping.set()

    def watch(self):
        topo = topology()
        with self.lock:
            if topo['signature'] != self.signature:
                self.stopping.set()
                self.devices = []
                self.names = {}
                self.signature = topo['signature']
                self.last_v6 = 0
            self.until = time.monotonic() + 18
            if not self.thread or not self.thread.is_alive():
                self.stopping = threading.Event()
                self.scanning = True
                self.thread = threading.Thread(target=self.scan, args=(topo, self.stopping), daemon=True)
                self.thread.start()
            return topo, [dict(row) for row in self.devices]

    def resolve_names(self, topo, rows, stopping):
        """Reuse the installation's Bonjour lookup, with four concurrent queries."""
        pending = []
        now = time.monotonic()
        with self.lock:
            for row in rows:
                key = (topo['signature'], row['key'], row['address'])
                name, until = self.names.get(key, ('', 0))
                if until > now:
                    row['name'] = name
                elif len(pending) < 12:
                    pending.append((key, row))
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            for offset in range(0, len(pending), 4):
                if stopping.is_set():
                    return
                batch = [(key, row, pool.submit(device_name, topo, row['address']))
                         for key, row in pending[offset:offset + 4]]
                for key, row, future in batch:
                    name = future.result()
                    if stopping.is_set():
                        return
                    row['name'] = name
                    with self.lock:
                        if self.signature == topo['signature']:
                            self.names[key] = (name, time.monotonic() + 120)

    def scan(self, topo, stopping):
        network = ipaddress.ip_network(topo['network'])
        responses = {}
        started = time.monotonic()

        def publish():
            if stopping.is_set():
                return
            peers = neighbours(topo)
            now = time.monotonic()
            rows = []
            for ip, address in peers.items():
                if ':' in ip or ipaddress.ip_address(ip) not in network or ip in (topo['address'], topo['router']):
                    continue
                if address in (topo['mac'], peers.get(topo['router'])):
                    continue
                age = round(now - responses[ip]) if ip in responses else None
                response = ('Responded just now' if age < 2 else 'Responded ' + str(age) + 's ago') if age is not None else 'Cached neighbour · wake to verify'
                rows.append(dict(key=address, address=ip, name='', detail=ip + ' · ' + response,
                                 recent=age is not None, response_age=age))
            self.resolve_names(topo, rows, stopping)
            for row in rows:
                row['name'] = display_device_name(row['name']) or 'Unnamed device · ' + row['key'][-8:]
            rows.sort(key=lambda row: (not row['recent'], row['response_age'] if row['recent'] else 0,
                                       row['name'].casefold(), ipaddress.ip_address(row['address'])))
            with self.lock:
                if not stopping.is_set() and self.signature == topo['signature']:
                    self.devices = rows
                    self.message = 'Choose your phone by name. Devices that do not advertise a name appear as Unnamed device.'

        try:
            if time.monotonic() - self.last_v6 > 30:
                self.last_v6 = time.monotonic()
                probe_ipv6_neighbours(topo)
            cached = neighbours(topo)
            own = ipaddress.ip_address(topo['address'])
            nearby = ipaddress.ip_network(str(own) + '/24', strict=False)
            candidates = {str(a) for a in (network if network.prefixlen >= 24 else nearby).hosts()}
            candidates.update(ip for ip in cached if ':' not in ip and ipaddress.ip_address(ip) in network)
            candidates = sorted(candidates - {topo['address'], topo['router']},
                                key=lambda ip: (ip not in cached, ipaddress.ip_address(ip)))[:512]
            publish()
            with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
                for offset in range(0, len(candidates), 16):
                    if stopping.is_set() or time.monotonic() > self.until:
                        break
                    batch = candidates[offset:offset + 16]
                    for ip, ok in zip(batch, pool.map(probe, batch)):
                        if ok:
                            responses[ip] = time.monotonic()
                    if time.monotonic() - started > 2:
                        publish()
                        started = time.monotonic()
            if stopping.is_set():
                return
            if topology()['signature'] != topo['signature']:
                raise ValueError('Wi-Fi changed. Reopen the device list.')
            publish()
        except (ValueError, OSError, subprocess.SubprocessError) as exc:
            with self.lock:
                if not stopping.is_set() and self.signature == topo['signature']:
                    self.devices = []
                    self.message = str(exc)
        finally:
            with self.lock:
                self.scanning = False
