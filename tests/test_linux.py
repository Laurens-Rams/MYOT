"""Offline Linux topology/capture contract. No capture or network configuration."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from platform_capture import linux_topology, linux_command

class LinuxChecks(unittest.TestCase):
    def setUp(self):
        self.ap=dict(mode='ap',method='shared',interface='wlp2s0')
        self.wifi=dict(ifname='wlp2s0',flags=['UP','BROADCAST'],link_type='ether',address='02:11:22:33:44:55',addr_info=[dict(family='inet',local='10.42.0.1',prefixlen=24)])
        self.wired=dict(ifname='enp3s0',flags=['UP'],link_type='ether',address='02:99:88:77:66:55',addr_info=[dict(family='inet',local='192.168.1.5',prefixlen=24)])
    def test_downstream_ap_only(self):
        topo=linux_topology([self.ap],[self.wifi,self.wired])
        self.assertEqual(topo['interface'],'wlp2s0')
        self.assertEqual(topo['gateway'],self.wifi['address'])
        for candidates in [[],[self.ap,self.ap],[dict(self.ap,mode='infrastructure')],[dict(self.ap,method='auto')],[dict(self.ap,interface='any')]]:
            with self.assertRaises(ValueError):linux_topology(candidates,[self.wifi,self.wired])
        for row in [dict(self.wifi,link_type='none'),dict(self.wifi,flags=[]),dict(self.wifi,addr_info=[])]:
            with self.assertRaises(ValueError):linux_topology([self.ap],[row,self.wired])
    def test_exact_capture_and_privilege_drop(self):
        with patch('platform_capture.executable',return_value='/usr/bin/tcpdump'):
            cmd=linux_command(linux_topology([self.ap],[self.wifi,self.wired]),'visitor')
        self.assertEqual(cmd[:5],['sudo','-n','/usr/bin/tcpdump','-Z','visitor'])
        for flag,value in [('-i','wlp2s0'),('-y','EN10MB'),('-s','262144'),('-w','-')]:self.assertEqual(cmd[cmd.index(flag)+1],value)
        self.assertNotIn('any',cmd);self.assertNotIn('-I',cmd)
    def test_discovery_reads_only_and_ignores_wired_connection(self):
        uuid='11111111-1111-1111-1111-111111111111'
        calls=[]
        def output(command,**kwargs):
            calls.append(command)
            if '-t' in command:return uuid+'\n'
            values={'connection.type':'802-11-wireless','802-11-wireless.mode':'ap','ipv4.method':'shared','GENERAL.DEVICES':'wlp2s0'}
            return values[command[command.index('-g')+1]]+'\n'
        with patch('platform_capture.executable',return_value='/usr/bin/nmcli'),patch('platform_capture.subprocess.check_output',side_effect=output):
            self.assertEqual(linux_topology(addresses=[self.wifi])['interface'],'wlp2s0')
        self.assertTrue(all('show' in call for call in calls))
        self.assertTrue(all(not any(c in call for c in ['modify','up','down','add','delete']) for call in calls))

if __name__=='__main__':unittest.main()
