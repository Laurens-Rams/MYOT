"""Deterministic malformed-frame exercise. No interfaces, capture or injection."""
import json
from pathlib import Path
import random
import struct
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT),str(ROOT/'app')]
from airfield.same_wifi_packets import Selection
from airfield.wifi_support.metadata import MetadataParser
from airfield.wifi_support.capture_profile import make_profile


def main():
    topo=dict(interface='fixture',mac='02:11:22:33:44:55',address='192.168.1.10',
              router='192.168.1.1',network='192.168.1.0/24',mask='255.255.255.0')
    phone,pmac,rmac='192.168.1.20','02:aa:bb:cc:dd:ee','02:66:77:88:99:aa'
    profile=make_profile(['192.168.1.0/24'],[topo['address'],topo['router']])
    selection=Selection(topo,phone,pmac,rmac,dict(phone_addresses=[],available=False),profile)
    parser=MetadataParser(topo['mac'],capture_profile=profile)
    base=(bytes.fromhex('02112233445502aabbccddee0800')+
          struct.pack('!BBHHHBBH',0x45,0,32,1,0,64,17,0)+
          bytes([192,168,1,20,1,1,1,1])+struct.pack('!HHHH',15000,443,12,0)+b'test')
    rng=random.Random(5050);errors=[];records=[]
    for index in range(10000):
        if index%2:
            raw=bytearray(base)
            for _ in range(rng.randrange(1,7)):raw[rng.randrange(14,len(raw))]=rng.randrange(256)
            if index%3==0:raw=raw[:rng.randrange(len(raw))]
        else:raw=bytearray(rng.randbytes(rng.randrange(0,2048)))
        raw=bytes(raw)
        for name,call in [('metadata',lambda:parser.parse(raw,1,len(raw))),('selection',lambda:selection.offer(raw))]:
            try:call()
            except Exception as error:errors.append(dict(case=index,parser=name,type=type(error).__name__,error=str(error)))
        records.append(struct.pack('<IIII',1,index,len(raw),len(raw))+raw)
    header=struct.pack('<IHHIIII',0xa1b2c3d4,2,4,0,0,262144,1)
    result=subprocess.run(['tshark','-n','-r','-','-T','fields','-e','frame.number'],
                          input=header+b''.join(records),stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30)
    print(json.dumps(dict(seed=5050,frames=10000,parser_exceptions=errors[:20],exception_count=len(errors),
                         tshark_returncode=result.returncode,tshark_frames=len(result.stdout.splitlines()),
                         tshark_stderr=result.stderr.decode(errors='replace')[:500]),indent=2))
    if errors or result.returncode or len(result.stdout.splitlines())!=10000:raise SystemExit(1)


if __name__=='__main__':main()
