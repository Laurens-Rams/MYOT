"""Offline Ethernet relay / desktop contracts. No network redirection or root use."""
import copy
import io
import ipaddress
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import Mock,patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import same_wifi_network as net
import same_wifi_worker as worker
import receiver
from run import EditionRuntime

OWN='02:00:00:00:00:10';PHONE='02:00:00:00:00:20';ROUTER='02:00:00:00:00:01'
TOPO=net.normalize(dict(interface='en0',mac=OWN,router='192.168.1.1',router6='fe80::1',
    addresses=['192.168.1.10/24','fe80::10/64','2606:4700:abcd::10/64']))
PEER=dict(ip='192.168.1.20',mac=PHONE,gateway=ROUTER,router6mac=ROUTER,link6='fe80::20',addresses6=['fe80::20','2606:4700:abcd::20'])
NEIGHBOURS={PEER['ip']:PHONE,TOPO['router']:ROUTER,PEER['link6']:PHONE,TOPO['router6']:ROUTER,'2606:4700:abcd::20':PHONE}


def frame(src,dst,smac=PHONE,dmac=OWN):
    src,dst=ipaddress.ip_address(src),ipaddress.ip_address(dst)
    udp=struct.pack('!HHHH',14000,443,12,0)+b'test'
    if src.version==4:
        ip=struct.pack('!BBHHHBBH',0x45,0,20+len(udp),0,0,64,17,0)+src.packed+dst.packed;kind=b'\x08\x00'
    else:
        ip=struct.pack('!IHBB',6<<28,len(udp),17,64)+src.packed+dst.packed;kind=b'\x86\xdd'
    return worker.mb(dmac)+worker.mb(smac)+kind+ip+udp


class RelayTests(unittest.TestCase):
    def test_ipv4_ipv6_select_one_phone_rewrite_only_ethernet(self):
        relay=worker.Relay(TOPO,PEER,'dual')
        for family,phone,remote in [('ipv4',PEER['ip'],'1.1.1.1'),('ipv6','2606:4700:abcd::20','2606:4700:4700::1111')]:
            up=frame(phone,remote);down=frame(remote,phone,ROUTER)
            forwarded,observed,kind,direction=relay.offer(up)
            self.assertEqual((kind,direction),(family,'up'));self.assertEqual(observed,up)
            self.assertEqual(forwarded[:12],worker.mb(ROUTER)+worker.mb(OWN))
            self.assertEqual(forwarded[12:],up[12:])
            returned,observed,kind,direction=relay.offer(down)
            self.assertEqual(observed,returned);self.assertEqual((kind,direction),(family,'down'))
            self.assertEqual(returned[:12],worker.mb(PHONE)+worker.mb(OWN))
            self.assertIsNone(relay.offer(forwarded));self.assertIsNone(relay.offer(returned))

    def test_other_devices_host_lan_multicast_truncated_and_wrong_gateway_excluded(self):
        relay=worker.Relay(TOPO,PEER,'dual')
        for packet in [frame('192.168.1.30','1.1.1.1','02:00:00:00:00:30'),frame(PEER['ip'],TOPO['router']),
                       frame(PEER['ip'],'224.0.0.251'),frame('1.1.1.1',TOPO['address'],ROUTER),
                       frame('1.1.1.1',PEER['ip'],'02:00:00:00:00:30'),frame(PEER['ip'],'1.1.1.1')[:-1],
                       frame('2606:4700:4700::1111','2606:4700:abcd::99',ROUTER)]:
            self.assertIsNone(relay.offer(packet))

    def test_ipv6_learning_is_bounded_and_only_from_selected_phone(self):
        relay=worker.Relay(TOPO,PEER,'dual')
        new='2606:4700:abcd::21'
        self.assertIsNone(relay.offer(frame(new,'2606:4700:4700::1111',ROUTER)))
        self.assertNotIn(new,relay.addresses6)
        self.assertIsNotNone(relay.offer(frame(new,'2606:4700:4700::1111')))
        self.assertIn(new,relay.addresses6)
        relay.addresses6.update('2606:4700:abcd::'+str(i) for i in range(5))
        with self.assertRaisesRegex(ValueError,'too often'): relay.offer(frame('2606:4700:abcd::99','2606:4700:4700::1111'))
        self.assertIsNone(worker.Relay(TOPO,PEER,'ipv4').offer(frame(new,'2606:4700:4700::1111')))

    def test_arp_and_ndp_repairs_use_real_peer_addresses_and_valid_checksum(self):
        relay=worker.Relay(TOPO,PEER,'dual')
        start=relay.announcements();repair=relay.announcements(repair=True)
        self.assertEqual(start[0][22:28],worker.mb(OWN))
        self.assertEqual(repair[0][22:28],worker.mb(ROUTER))
        self.assertEqual(repair[1][22:28],worker.mb(PHONE))
        for packet in repair[2:]:
            self.assertEqual(packet[21],255)
            payload=packet[54:]
            pseudo=packet[22:54]+struct.pack('!I3xB',len(payload),58)
            self.assertEqual(worker.checksum(pseudo+payload),0)
            self.assertEqual(packet[54],136)
            self.assertNotEqual(packet[-6:],worker.mb(OWN))

    def test_capture_is_classic_ethernet_pcap_with_bounded_snapshots(self):
        packet=frame(PEER['ip'],'1.1.1.1');record=struct.pack('<IIII',100,123,len(packet),len(packet))+packet
        self.assertEqual(list(worker.packets(io.BytesIO(worker.HEADER+record))),[(100,123,packet)])
        for link,snap in [(113,262144),(276,262144),(1,524288)]:
            header=struct.pack('<IHHIIII',0xa1b2c3d4,2,4,0,0,snap,link)
            with self.assertRaises(ValueError): list(worker.packets(io.BytesIO(header+record)))
        with self.assertRaises(ValueError): list(worker.packets(io.BytesIO(worker.HEADER+record[:-1])))
        for platform in ('darwin','linux','win32'):
            with patch.object(worker.sys,'platform',platform),patch.object(worker.shutil,'which',return_value='/usr/bin/reader'):
                args=worker.capture_command(TOPO,PEER)
            self.assertIn('EN10MB',args);self.assertIn('262144',args)
            self.assertNotIn('any',args);self.assertNotIn('-I',args)
            if platform=='win32': self.assertIn('-P',args)


class NetworkTests(unittest.TestCase):
    def test_selection_rejects_self_router_new_identity_or_missing_ipv6(self):
        with patch.object(net,'neighbours',return_value=NEIGHBOURS):
            self.assertEqual(net.selected_device(TOPO,PEER['ip'],PHONE,'dual')['link6'],'fe80::20')
            for ip,mac in [(TOPO['address'],OWN),(TOPO['router'],ROUTER),('192.168.2.20',PHONE),('192.168.1.255',PHONE),(PEER['ip'],'02:00:00:00:00:30')]:
                with self.assertRaises(ValueError): net.selected_device(TOPO,ip,mac,'dual')
        with patch.object(net,'neighbours',return_value={PEER['ip']:PHONE,TOPO['router']:ROUTER}):
            with self.assertRaisesRegex(ValueError,'IPv6 neighbours'): net.selected_device(TOPO,PEER['ip'],PHONE,'dual')
            self.assertFalse(net.selected_device(TOPO,PEER['ip'],PHONE,'ipv4')['link6'])

    def test_default_wifi_topology_on_each_desktop(self):
        mac_output=['gateway: 192.168.1.1\ninterface: en0', 'Hardware Port: Wi-Fi\nDevice: en0\n',
                    'en0: flags=1\n ether '+OWN+'\n inet 192.168.1.10 netmask 0xffffff00\n inet6 fe80::10%en0 prefixlen 64\n',
                    'gateway: fe80::1%en0\ninterface: en0']
        with patch.object(net.sys,'platform','darwin'),patch.object(net,'run',side_effect=mac_output):
            self.assertEqual(net.topology()['router6'],'fe80::1')
        windows=dict(index=8,guid='12345678-1234-1234-1234-123456789abc',medium=9,mac=OWN.replace(':','-'),
                     router='192.168.1.1',router6='fe80::1',addresses=['192.168.1.10/24','fe80::10/64'])
        with patch.object(net.sys,'platform','win32'),patch.object(net,'powershell',return_value=windows):
            self.assertIn('NPF_',net.topology()['capture_interface'])
        linux=[json.dumps([dict(dev='wlan0',gateway='192.168.1.1')]),json.dumps([dict(address=OWN,addr_info=[dict(family='inet',local='192.168.1.10',prefixlen=24)])]),'[]']
        with patch.object(net.sys,'platform','linux'),patch.object(net.Path,'exists',return_value=True),patch.object(net,'run',side_effect=linux):
            self.assertEqual(net.topology()['network'],'192.168.1.0/24')

    def test_forwarding_check_never_changes_settings(self):
        with patch.object(net.sys,'platform','darwin'),patch.object(net,'run',return_value='0') as call:
            net.require_no_forwarding(TOPO)
            self.assertTrue(all(c.args[0][1]=='-n' for c in call.call_args_list))
        with patch.object(net.sys,'platform','darwin'),patch.object(net,'run',return_value='1'):
            with self.assertRaisesRegex(ValueError,'already forwarding'): net.require_no_forwarding(TOPO)


class IntegratedTests(unittest.TestCase):
    def test_picker_identity_scopes_network_and_start_revalidates(self):
        with tempfile.TemporaryDirectory() as temp:
            adapter=receiver.SharedWifiAdapter(Path(temp)/'wifi')
            row=dict(key=PHONE,address=PEER['ip'],name=PEER['ip'],detail='Cached',recent=False)
            with patch.object(adapter.discovery,'watch',return_value=(TOPO,[dict(row)])),patch.object(adapter,'check_tools'), \
                 patch.object(adapter,'authorize_local_input') as authorize,patch.object(net,'require_no_forwarding') as forwarding, \
                 patch.object(net,'neighbours',return_value=NEIGHBOURS):
                topo,rows=adapter.roster('same_wifi','')
                request=dict(connection='same_wifi',device=rows[0]['id'],method='dual')
                forwarding.side_effect = AssertionError('Mac must use the original forwarding path')
                with self.assertRaisesRegex(ValueError, 'consent'):
                    adapter.prepare_input(request)
                authorize.assert_not_called()
                request['participant_consent'] = True
                with patch.object(receiver.sys, 'platform', 'darwin'):
                    self.assertEqual(adapter.prepare_input(request)[0],'same_wifi')
                forwarding.assert_not_called()
                with self.assertRaises(ValueError): adapter.prepare_input(dict(request,method='bogus'))
                with patch.object(adapter.discovery,'watch',return_value=(dict(TOPO,signature='new-network'),[dict(row)])):
                    with self.assertRaisesRegex(ValueError,'disconnected'): adapter.prepare_input(request)
            adapter.stop()

    def test_missing_receipt_retains_lock_after_redirection_but_launch_failure_unlocks(self):
        with tempfile.TemporaryDirectory() as temp:
            adapter=receiver.SharedWifiAdapter(Path(temp)/'wifi')
            runtime=EditionRuntime(config_path=Path(temp)/'config.json',wifi_adapter=adapter)
            try:
                adapter.source_kind='same_wifi';adapter.same_wifi_armed=True
                adapter._process=Mock(stdin=io.BytesIO(),stdout=io.BytesIO(),stderr=io.BytesIO())
                adapter._process.poll.return_value=0;adapter._process.wait.return_value=0
                runtime.adapter=adapter;runtime.source={'mode':'wifi'};runtime.running=True
                with self.assertRaisesRegex(ValueError,'unconfirmed'): runtime.command({'command':'stop'})
                self.assertIs(runtime.adapter,adapter)
                with self.assertRaisesRegex(ValueError,'End'): runtime.command({'command':'devices','connection':'same_wifi'})
                adapter.same_wifi_cleanup={'verified':True}
                self.assertTrue(runtime.command({'command':'stop'})['receiver_stopped'])
                adapter.source_kind='same_wifi';adapter.same_wifi_armed=False
                adapter._process=Mock(stdin=io.BytesIO(),stdout=io.BytesIO(),stderr=io.BytesIO())
                adapter.same_wifi_cleanup=None
                adapter.stop()  # Auth/capture failure before the armed marker changed no neighbours.
            finally: runtime.close()


class WorkerLifecycleTests(unittest.TestCase):
    def test_start_failure_exits_with_parent_control_pipe_open(self):
        script = """
import sys
import time
import same_wifi_worker as worker

def fail_setup():
    time.sleep(0.2)
    raise ValueError('fixture setup failure')

worker.net.topology = fail_setup
sys.exit(worker.worker(None))
"""
        with subprocess.Popen([sys.executable, '-c', script], cwd=Path(worker.__file__).parent,
                              stdin=subprocess.PIPE, stderr=subprocess.PIPE) as child:
            try:
                status = child.wait(timeout=5)
            finally:
                child.kill()
            diagnostic = child.stderr.read().decode()
        self.assertEqual(status, 1, diagnostic)
        events = [json.loads(line) for line in diagnostic.splitlines()]
        self.assertEqual(events[0]['message'], 'fixture setup failure')
        self.assertEqual(events[-1]['event'], 'stopped')

    def run_worker(self,fail_repair=False,forced=False):
        announced=threading.Event();closed=threading.Event();sent=[]
        class Controls:
            def __iter__(self):
                yield b'live\n'
                if not announced.wait(3): raise AssertionError('Worker never announced')
                yield b'stop\n'
        class Capture:
            def __init__(self): self.data=io.BytesIO(worker.HEADER)
            def read(self,size):
                part=self.data.read(size)
                if part: return part
                closed.wait(4);return b''
        class Reader:
            stdout=Capture();stderr=io.BytesIO()
            def terminate(self): closed.set()
            def kill(self): closed.set()
            def wait(self,timeout):
                if forced and timeout==3: raise subprocess.TimeoutExpired('reader',3)
                return 0
        class Injector:
            def __init__(self,*_): pass
            def send(self,packet):
                sent.append(packet);announced.set()
                if fail_repair and packet[6:12]!=worker.mb(OWN): raise OSError('Repair failed')
            def close(self): pass
        log=io.StringIO();release=Mock()
        options=SimpleNamespace(ip=PEER['ip'],mac=PHONE,signature=TOPO['signature'],method='dual')
        with open(os.devnull,'wb') as output, patch.object(worker.net,'topology',return_value=TOPO), \
             patch.object(worker.net,'selected_device',return_value=PEER),patch.object(worker.net,'require_no_forwarding'), \
             patch.object(worker,'exclusive_session',return_value=release),patch.object(worker,'Injector',Injector), \
             patch.object(worker,'capture_command',return_value=['fixture']),patch.object(worker.subprocess,'Popen',return_value=Reader()), \
             patch.object(worker.signal,'signal'),patch.object(worker.sys,'stdin',SimpleNamespace(buffer=SimpleNamespace(raw=Controls()))), \
             patch.object(worker.sys,'stdout',output),patch.object(worker.sys,'stderr',log),patch.object(worker.time,'sleep'):
            result=worker.worker(options)
        release.assert_called_once()
        events=[json.loads(line) for line in log.getvalue().splitlines()]
        return result,events,sent

    def test_stop_repairs_before_exit_and_confirmed_forced_reader_exit_is_not_failure(self):
        result,events,sent=self.run_worker(forced=True)
        self.assertEqual(result,0)
        cleanup=events[-1]['cleanup']
        self.assertEqual(events[-1]['event'],'stopped')
        self.assertTrue(cleanup['verified']);self.assertTrue(cleanup['reader_forced_stop'])
        self.assertGreater(cleanup['repairs'],0)
        self.assertFalse(cleanup['remote_caches_verified'])
        self.assertIn('armed',[e['event'] for e in events])
        self.assertTrue(any(f[6:12]==worker.mb(ROUTER) for f in sent))

    def test_repair_failure_is_not_reported_as_verified(self):
        result,events,_=self.run_worker(fail_repair=True)
        self.assertEqual(result,1)
        self.assertFalse(events[-1]['cleanup']['verified'])
        self.assertTrue(events[-1]['cleanup']['errors'])
