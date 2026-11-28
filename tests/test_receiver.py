"""Offline boundaries and full runtime integration; no live capture."""
import io
import json
from pathlib import Path
import struct
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from receiver import SharedWifiAdapter, SharedWifiRuntime, topology, APP, MetadataParser, make_profile, capture_format, capture_command, pcap_packets, CaptureIntake


class Stream:
    def snapshot(self, **kwargs):
        return dict(schema='phone-activity-v1',state='active',selected='whatsapp',
            now_ms=1000,stream_id='test',traffic={'up':200,'down':400,'packets':4},
            burst_bytes=600,bins=[],protocol_evidence={},chat_clues={},
            decoder={},reason='Synthetic integration fixture')
    def close(self): pass


class ReceiverChecks(unittest.TestCase):
    def test_packets_arriving_while_intake_waits_reach_recognition(self):
        # Model an idle queue waking on new phone traffic, with deterministic
        # clocks. The capture stamp is later than the loop's pre-wait clock.
        clock=[100.0]
        gateway=bytes.fromhex('021122334455');phone=bytes.fromhex('024455667788')
        profile=make_profile(['192.168.2.0/24'],['192.168.2.1'])
        def frame(up):
            ips=bytes([192,168,2,2,1,1,1,1]) if up else bytes([1,1,1,1,192,168,2,2])
            ip=bytes([0x45,0])+struct.pack('!H',28)+bytes(4)+bytes([64,17])+bytes(2)+ips
            return (gateway+phone if up else phone+gateway)+b'\x08\x00'+ip+struct.pack('!HHHH',12345,443,8,0)
        up,down=frame(True),frame(False)
        received=[]
        source=SimpleNamespace(offer=lambda *args,**kwargs:received.append(args))
        stream=SimpleNamespace(source=source,meta_call=None,advance=lambda **kwargs:[])
        with tempfile.TemporaryDirectory() as temp:
            adapter=SharedWifiAdapter(Path(temp)/'wifi')
            adapter._stop.clear()
            adapter.started=99;adapter.last_topology=100
            adapter.parser=MetadataParser(gateway.hex(':'),capture_profile=profile)
            key=adapter.parser.parse(up,99)['phone_id']
            adapter.entries[key]=dict(stream=stream,last=99,counts={'up':0,'down':0})
            class WaitingIntake(CaptureIntake):
                def take(self,**kwargs):
                    clock[0]=100.01
                    self.offer(clock[0],up,len(up))
                    self.offer(clock[0],down,len(down))
                    self.offer(101.0,up,len(up))  # genuinely future-dated
                    self.offer(97.0,up,len(up))  # genuinely stale
                    self.offer(clock[0],up[:-1],len(up))  # incomplete capture
                    clock[0]=100.02
                    return super().take(**kwargs)
                def serviced(self,*args):
                    super().serviced(*args)
                    adapter._stop.set()
            adapter._intake=WaitingIntake(clock=lambda:clock[0])
            adapter.intake_epoch=0;adapter.recover_until=0
            with patch('receiver.time.time',side_effect=lambda:clock[0]),patch('receiver.time.monotonic',side_effect=lambda:clock[0]):
                adapter.analyse()
            self.assertIsNone(adapter.failure)
            self.assertEqual(adapter.capture_count,2)
            self.assertEqual(adapter.rejected_frames,3)
            self.assertEqual(adapter.rejected_by_reason,dict(incomplete=1,future=1,stale=1))
            self.assertEqual(adapter.entries[key]['counts'],{'up':1,'down':1})
            self.assertEqual(received,[(100.01,up,len(up)),(100.01,down,len(down))])

    def test_explicit_capture_format_and_reader_limits(self):
        command=capture_command({'interface':'bridge100','gateway':'02:11:22:33:44:55'},'test-user')
        self.assertEqual(command[command.index('-y')+1],'EN10MB')
        size=int(command[command.index('-s')+1])
        accepted=struct.pack('<IHHIIII',0xa1b2c3d4,2,4,0,0,size,1)
        self.assertEqual(list(pcap_packets(io.BytesIO(accepted))),[])
        self.assertEqual(capture_format(accepted),dict(format='pcap',version='2.4',snaplen=262144,linktype=1))
        for snap,link in [(524288,1),(262144,113),(262144,258)]:
            header=struct.pack('<IHHIIII',0xa1b2c3d4,2,4,0,0,snap,link)
            with self.assertRaises(ValueError): list(pcap_packets(io.BytesIO(header)))
            self.assertEqual(capture_format(header)['linktype'],link)

    def test_downstream_only(self):
        raw='''en10: flags=8863<UP> mtu 1500
 ether 00:11:22:33:44:55
 inet 192.168.1.10 netmask 0xffffff00
 status: active
ap1: flags=8863<UP> mtu 1500
 status: active
bridge100: flags=8863<UP> mtu 1500
 ether 02:11:22:33:44:55
 inet 192.168.2.1 netmask 0xffffff00
 member: ap1 flags=3<LEARNING,DISCOVER>
 status: active
'''
        self.assertEqual(topology(raw)['interface'],'bridge100')
        with self.assertRaises(ValueError): topology(raw.replace('member: ap1','member: en10'))

    def test_internet_only_and_direction(self):
        gateway=bytes.fromhex('021122334455');phone=bytes.fromhex('024455667788')
        parser=MetadataParser(gateway.hex(':'),capture_profile=make_profile(['192.168.2.0/24'],['192.168.2.1']))
        def frame(dst,src,remote,up=True):
            local=bytes([192,168,2,2]);remote=bytes(remote)
            ips=local+remote if up else remote+local
            ip=bytes([0x45,0])+struct.pack('!H',28)+bytes(4)+bytes([64,17])+bytes(2)+ips
            return dst+src+b'\x08\x00'+ip+struct.pack('!HHHH',12345,443,8,0)
        up=parser.parse(frame(gateway,phone,[1,1,1,1]),time.time())
        down=parser.parse(frame(phone,gateway,[1,1,1,1],False),time.time())
        self.assertEqual(up['phone_id'],down['phone_id'])
        self.assertEqual((up['direction'],down['direction']),('up','down'))
        self.assertIsNone(parser.parse(frame(gateway,phone,[192,168,2,1]),time.time()))

    def test_existing_runtime_and_fixed_control(self):
        original=APP.parent/'preset.json'
        before=original.read_bytes()
        now=[time.monotonic()]
        with tempfile.TemporaryDirectory() as temp:
            adapter=SharedWifiAdapter(Path(temp)/'wifi')
            runtime=SharedWifiRuntime(clock=lambda:now[0],config_path=Path(temp)/'config.json',wifi_adapter=adapter)
            runtime.import_config(json.loads(before),persist=False)
            adapter.capture_running=True
            adapter.entries['phone-test']={'stream':Stream(),'name':'Phone 1','last':time.time(),'counts':{'up':2,'down':2}}
            adapter._state=dict(state='scanning',message='Fixture',connection={'state':'connected','message':'Fixture'})
            runtime.adapter=adapter;runtime.running=True
            runtime.source=dict(mode='wifi',state='scanning',message='Fixture',connection={'state':'connected','message':'Fixture'})
            try:
                for _ in range(20):
                    now[0]+=.1;runtime.step()
                state=runtime.state()
                self.assertTrue(state['devices'][0]['admitted'])
                self.assertTrue(state['devices'][0]['eligible'])
                self.assertIsNone(state['devices'][0]['raw_dbm'])
                self.assertIsNone(state['wifi']['phones'][0]['closeness'])
                self.assertFalse(state['wifi']['phones'][0]['calibrated'])
                self.assertEqual(state['devices'][0]['strength'],.65)
                self.assertEqual(state['wifi']['phones'][0]['phone_activity']['selected'],'whatsapp')
                json.dumps(state,allow_nan=False)
                adapter.failure='Fixture capture disconnected'
                self.assertFalse(runtime.state()['devices'][0]['eligible'])
            finally:
                runtime.close()
        self.assertEqual(before,original.read_bytes())


if __name__=='__main__': unittest.main()
