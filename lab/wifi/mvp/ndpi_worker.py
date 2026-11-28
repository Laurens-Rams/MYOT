"""Private pipe worker: receives checked packets, never opens a capture source."""
import base64
import json
import sys
import time

from .protocol_evidence import Classifier, MAX_DELAY_MS
from .quic_identity import Packet

LIMIT=12*1024*1024


def read():
    line=sys.stdin.buffer.readline(LIMIT+1)
    if not line:return None
    if len(line)>LIMIT or not line.endswith(b'\n'):raise ValueError('Protocol input exceeds bound')
    return json.loads(line)


def emit(value):
    print(json.dumps(value,separators=(',',':'),allow_nan=False),flush=True)


def main():
    config=read()
    if not config or config.get('type')!='init':raise ValueError('Missing session binding')
    session,phone,origin=config['session'],config['phone'],config['origin_ns']
    classifier=Classifier(session,phone);epoch=None
    emit(dict(type='ready',session=session,version='6.0.0',build=classifier.native.build,
              ip_lists=False,giveup_guesses=False,first_packet_classification=False))
    try:
        while (batch:=read()) is not None:
            if batch['session']!=session or len(batch['packets'])>4096:raise ValueError('Session or batch differs')
            if batch['epoch']!=epoch:classifier.reset();epoch=batch['epoch']
            observations={};late=0
            for item in batch['packets']:
                p=Packet(**item['packet'])
                now=(time.monotonic_ns()-origin)/1e6
                if not 0<=now-p.received_ms<=MAX_DELAY_MS:
                    if late==0:classifier.reset()
                    late+=1;continue
                event=classifier.process(p,base64.b64decode(item['frame'],validate=True),
                    item['observed_ns'],item['record_sha256'],now_ms=now)
                available=time.monotonic_ns();t=(available-origin)/1e6
                if not 0<=t-p.received_ms<=MAX_DELAY_MS:
                    classifier.reset();late+=1;continue
                if event:
                    event.update(available_ns=available,t=t,delay_ms=t-p.received_ms,epoch=epoch)
                    key=(event['flow'],event['generation'],event['hint'])
                    old=observations.get(key)
                    if old:event['up']+=old['up'];event['down']+=old['down']
                    observations[key]=event
            # A late suffix cannot leave earlier observations from this batch
            # appearing as uninterrupted current evidence.
            if late:observations.clear()
            emit(dict(type='batch',session=session,epoch=epoch,batch_ms=batch['end_ms'],
                      observations=list(observations.values()),late_packets=late,
                      packets=len(batch['packets']),available_ns=time.monotonic_ns()))
    finally:classifier.close()


if __name__=='__main__':main()
