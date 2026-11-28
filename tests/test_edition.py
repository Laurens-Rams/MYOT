import io
import json
from pathlib import Path
import struct
import sys
import tempfile
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import receiver
from platform_capture import windows_topology, windows_command
from run import EditionRuntime, EditionHandler

class EditionChecks(unittest.TestCase):
    def test_existing_capture_access_does_not_require_sudo(self):
        import os
        topo={'interface':'bridge100','gateway':'02:11:22:33:44:55'}
        with patch.dict(os.environ,{'MYOT_CAPTURE_MODE':'direct'}):
            direct=receiver.capture_command(topo,'test-user')
        with patch.dict(os.environ,{'MYOT_CAPTURE_MODE':'sudo'}):
            privileged=receiver.capture_command(topo,'test-user')
        self.assertEqual(direct[0],'/usr/sbin/tcpdump')
        self.assertNotIn('-Z',direct)
        self.assertEqual(privileged[:2],['/usr/bin/sudo','-n'])
        self.assertEqual(privileged[privileged.index('-Z')+1],'test-user')
        for command in [direct,privileged]:
            self.assertEqual(command[command.index('-y')+1],'EN10MB')
            self.assertEqual(command[command.index('-s')+1],'262144')

    def test_windows_requires_one_hotspot_and_exact_ethernet(self):
        row=dict(description='Microsoft Wi-Fi Direct Virtual Adapter',guid='ABCD',mac='02-11-22-33-44-55',ip='192.168.137.1',prefix=24)
        with patch('platform_capture.executable',return_value='dumpcap.exe'):
            topo=windows_topology([row],r'1. \Device\NPF_{ABCD} (Local Area)')
            command=windows_command(topo)
            self.assertIn('-P',command)
            self.assertEqual(command[command.index('-y')+1],'EN10MB')
            self.assertEqual(command[command.index('-s')+1],'262144')
            for rows in [[],[row,row],[dict(row,description='Ethernet')]]:
                with self.assertRaises(ValueError):windows_topology(rows,'')

    def test_second_phone_is_not_admitted(self):
        gateway=bytes.fromhex('021122334455')
        def frame(n):
            phone=bytes([2,4,5,6,7,n]);ips=bytes([192,168,2,n,1,1,1,1])
            ip=bytes([0x45,0])+struct.pack('!H',28)+bytes(4)+bytes([64,17])+bytes(2)+ips
            return gateway+phone+b'\x08\x00'+ip+struct.pack('!HHHH',12345,443,8,0)
        with tempfile.TemporaryDirectory() as temp:
            a=receiver.SharedWifiAdapter(Path(temp))
            a._stop.clear()
            a.started=time.time();a.origin_ns=time.monotonic_ns();a.last_topology=time.monotonic()
            a.intake_epoch=0;a.recover_until=0
            a.topo=dict(gateway=gateway.hex(':'),profile=receiver.make_profile(['192.168.2.0/24'],['192.168.2.1']))
            a.parser=receiver.MetadataParser(a.topo['gateway'],capture_profile=a.topo['profile'])
            delivered=[]
            stream=SimpleNamespace(source=SimpleNamespace(offer=lambda *v:delivered.append(v)),meta_call=None,advance=lambda **k:[])
            class Intake(receiver.CaptureIntake):
                def serviced(self,*v):a._stop.set()
            a._intake=Intake()
            for n in [2,3,2]:
                f=frame(n);a._intake.offer(time.time(),f,len(f))
            with patch('receiver.PhoneStream',return_value=stream) as factory:a.analyse()
            self.assertIsNone(a.failure)
            self.assertEqual(factory.call_count,1)
            self.assertEqual(len(a.entries),1)
            self.assertEqual(len(delivered),2)

    def test_http_boundaries(self):
        with tempfile.TemporaryDirectory() as temp:
            a=receiver.SharedWifiAdapter(Path(temp)/'wifi')
            r=EditionRuntime(config_path=Path(temp)/'config.json',wifi_adapter=a)
            r.import_config(json.loads((ROOT/'preset.json').read_text()),persist=False)
            server = SimpleNamespace(runtime=r, server_port=61329, token='fixture-host-token',
                                     web_dir=(ROOT/'app/web').resolve(), preview=True)
            def get(path, body=None, headers=None):
                payload = json.dumps(body).encode() if body is not None else b''
                fields = {'Host': '127.0.0.1:61329', 'Content-Length': str(len(payload)), **(headers or {})}
                method = 'POST' if body is not None else 'GET'
                request = f'{method} {path} HTTP/1.1\r\n' + ''.join(f'{k}: {v}\r\n' for k,v in fields.items())
                raw = io.BytesIO(request.encode()+b'\r\n'+payload)
                out = io.BytesIO()
                sock = SimpleNamespace(makefile=lambda *a, **kw: raw, sendall=out.write, settimeout=lambda _: None)
                EditionHandler(sock, ('127.0.0.1', 5001), server)
                response, data = out.getvalue().split(b'\r\n\r\n', 1)
                return int(response.split()[1]), data
            try:
                import re
                status,html=get('/')
                token=re.search(rb'name="airfield-token" content="([^"]+)"',html).group(1).decode()
                auth={'X-Airfield-Token':token,'Content-Type':'application/json'}
                self.assertEqual(status,200)
                self.assertEqual(get('/api/state')[0],403)
                self.assertEqual(get('/api/state',headers=auth)[0],200)
                self.assertEqual(get('/api/state',headers=dict(auth,Origin='https://unrelated.example'))[0],403)
                self.assertEqual(get('/api/drums',{'action':'start'},auth)[0],409)
                self.assertEqual(get('/api/command',{'command':'start','mode':'wifi'},auth)[0],409)
                roster = {'command':'devices', 'connection':'router', 'host':'192.168.1.1'}
                with patch('router_wifi.inspect_router') as lookup:
                    self.assertEqual(get('/api/command', roster, auth)[0], 409)
                    server.preview = False
                    self.assertEqual(get('/api/command', roster)[0], 403)
                    self.assertEqual(get('/api/command', roster, dict(auth, Origin='https://unrelated.example'))[0], 403)
                    lookup.assert_not_called()
                    lookup.return_value = ({}, [dict(key='02:00:00:00:00:02', name='Test phone', detail='Wi-Fi')])
                    code, result = get('/api/command', roster, auth)
                    self.assertEqual(code, 200)
                    rows = json.loads(result)['devices']
                    self.assertEqual([row['name'] for row in rows], ['Test phone'])
                    self.assertNotIn(b'02:00:', result)
                self.assertFalse(a.capture_running)
                self.assertEqual(json.loads(get('/api/state',headers=auth)[1])['phone_limit'],1)
                for path in ['/assets/piano/manifest.json', '/assets/piano/A0v8.mp3',
                             '/maps-current-samples.js',
                             '/assets/bowed-strings/manifest.json', '/assets/guitar/manifest.json',
                             '/vendor/piano-genie/checkpoint/weights_manifest.json']:
                    self.assertEqual(get(path)[0], 200, path)
                self.assertEqual(get('/../preset.json')[0], 403)
                self.assertEqual(get('/api/config', headers=auth)[0], 404)

            finally:r.close()

    def test_preserved_settings_and_no_private_identifiers(self):
        config=json.loads((ROOT/'preset.json').read_text())
        settings=json.loads((ROOT/'browser-preset.json').read_text())
        self.assertEqual(config['graph']['studio']['piano_style'],'jazz_duet')
        piano=settings['airfield-piano-whatsapp-v1']
        self.assertEqual(piano['method'],'genie')
        self.assertTrue(piano['progression']);self.assertTrue(piano['layered'])
        self.assertNotIn('airfield-study-recordings',settings)
        self.assertNotIn('BlackHole',json.dumps(settings))

if __name__=='__main__':unittest.main()
