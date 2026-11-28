"""Optional bounded process; failure never stops or blocks the main detector."""
import base64
from collections import deque
from copy import deepcopy
from dataclasses import fields
import io
import json
import os
from pathlib import Path
import queue
import subprocess
import sys
import threading
import time

from .ndpi_native import LAB, SCHEMA, status
from .protocol_evidence import FRESH_MS
from .quic_identity import Packet


class ProtocolReader:
    def __init__(self,session,phone,origin_ns,directory,*,persist=True):
        self.session=session;self.phone=phone;self.origin=origin_ns;self.directory=Path(directory)
        self.lock=threading.RLock();self.jobs=queue.Queue(maxsize=4);self.stop=threading.Event()
        self.proc=None;self.writer=None;self.reader=None;self.log=None;self.stderr=None
        self.state='starting';self.error=None;self.epoch=0;self.usable=False
        self.recent=deque(maxlen=2048);self.history={};self.last_reply=None
        self.packets=0;self.late=0
        self.persist=persist

    def start(self):
        try:
            if not status()['ready']:raise RuntimeError(status()['message'])
            self.log=(self.directory/'live-protocol-evidence.jsonl').open('x') if self.persist else open(os.devnull,'w')
            self.stderr=(self.directory/'live-protocol-evidence.stderr').open('xb') if self.persist else open(os.devnull,'wb')
            self.proc=subprocess.Popen([sys.executable,'-B','-m','wifi.mvp.ndpi_worker'],cwd=LAB,
                stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=self.stderr,bufsize=0)
            # Keep writes immediate, but avoid a syscall for each character of
            # large JSON replies. _read still enforces its 4 MiB line bound.
            if isinstance(self.proc.stdout, io.RawIOBase):
                self.proc.stdout=io.BufferedReader(self.proc.stdout,buffer_size=65536)
            self.writer=threading.Thread(target=self._write,name='mvp-protocol-input',daemon=True)
            self.reader=threading.Thread(target=self._read,name='mvp-protocol-results',daemon=True)
            self.reader.start();self.writer.start()
        except Exception as error:self.fail(error)

    def fail(self,error):
        with self.lock:
            self.state='failed';self.error=str(error)[:240];self.usable=False;self.recent.clear()
            self.stop.set()
        if self.proc and self.proc.poll() is None:
            try:self.proc.terminate()
            except ProcessLookupError:pass

    def offer(self,packets,end_ms,*,available):
        """Only called after the unchanged selector has evaluated input health."""
        with self.lock:
            if self.state in ('failed','stopped'):return
            if not available:
                if self.usable:self.epoch+=1
                self.usable=False;self.recent.clear()
                return
            if not self.usable:self.epoch+=1
            self.usable=True
            # A legitimate 250 ms burst can exceed one IPC message. Divide it
            # without changing packet order, clocks or classifier generation.
            # Keep the existing four-job / 16,384-packet maximum backlog.
            if len(packets)>4096*self.jobs.maxsize:
                self.fail('Protocol reader backlog exceeds its bound');return
            chunks=[];part=[];size=0
            for packet in packets:
                frame_bytes=len(getattr(packet,'evidence_frame',b''))
                if part and (len(part)>=4096 or size+frame_bytes>6*1024*1024):
                    chunks.append(tuple(part));part=[];size=0
                part.append(packet);size+=frame_bytes
            if part or not chunks:chunks.append(tuple(part))
            if len(chunks)>self.jobs.maxsize-self.jobs.qsize():
                self.fail('Protocol reader fell behind; existing detector continues');return
            try:
                for chunk in chunks:self.jobs.put_nowait((self.epoch,end_ms,chunk))
            except queue.Full:self.fail('Protocol reader fell behind; existing detector continues')

    def _send(self,value):
        data=(json.dumps(value,separators=(',',':'),allow_nan=False)+'\n').encode()
        if len(data)>12*1024*1024:raise ValueError('Protocol reader input exceeds bound')
        view=memoryview(data)
        while view and not self.stop.is_set():
            count=self.proc.stdin.write(view)
            if not count:raise BrokenPipeError('Protocol worker closed')
            view=view[count:]

    def _write(self):
        try:
            self._send(dict(type='init',session=self.session,phone=self.phone,origin_ns=self.origin))
            while not self.stop.is_set():
                try:epoch,end,packets=self.jobs.get(timeout=.1)
                except queue.Empty:continue
                with self.lock:
                    if epoch!=self.epoch or not self.usable:continue
                encoded=[]
                for p in packets:
                    encoded.append(dict(packet={f.name:getattr(p,f.name) for f in fields(Packet)},
                        frame=base64.b64encode(p.evidence_frame).decode('ascii'),
                        observed_ns=p.observed_router_ns,record_sha256=p.record_sha256))
                self._send(dict(session=self.session,epoch=epoch,end_ms=end,packets=encoded))
        except Exception as error:
            if not self.stop.is_set():self.fail(error)

    def accept(self,value,received_ns):
        """Validate process/session binding and reject old epochs after a gap."""
        if value.get('session')!=self.session:raise ValueError('Protocol worker session differs')
        with self.lock:
            self.last_reply=received_ns
            if value['type']=='ready':self.state='ready';return
            if value['type']!='batch' or len(value['observations'])>4096:raise ValueError('Protocol result differs')
            if value['epoch']!=self.epoch or not self.usable:return
            self.packets+=value['packets'];self.late+=value['late_packets']
            if value['late_packets']:
                self.recent.clear();self.epoch+=1;return
            self.state='ready'
            for event in value['observations']:
                if (event.get('session_id')!=self.session or event.get('phone_id')!=self.phone or
                    event.get('epoch')!=self.epoch or event['available_ns']>received_ns or
                    not 0<=event['delay_ms']<=1000):raise ValueError('Protocol evidence timing/binding differs')
                self.recent.append(event);self.history[event['hint']]=event

    def _read(self):
        try:
            while not self.stop.is_set():
                line=self.proc.stdout.readline(4*1024*1024+1)
                if not line:break
                if len(line)>4*1024*1024 or not line.endswith(b'\n'):raise ValueError('Protocol result exceeds bound')
                value=json.loads(line);self.accept(value,time.monotonic_ns())
                self.log.write(json.dumps(value,separators=(',',':'))+'\n');self.log.flush()
            if not self.stop.is_set():raise RuntimeError('Protocol reader ended; existing detector continues')
        except Exception as error:
            if not self.stop.is_set():self.fail(error)

    def snapshot(self,now_ms):
        with self.lock:
            healthy=self.usable and self.state=='ready' and self.last_reply is not None
            healthy=healthy and 0<=(self.origin+now_ms*1e6-self.last_reply)/1e6<=FRESH_MS
            groups={}
            if healthy:
                for event in self.recent:
                    if event['epoch']!=self.epoch or not 0<=now_ms-event['t']<=FRESH_MS:continue
                    key=event['hint'];old=groups.get(key)
                    item={k:event[k] for k in ('hint','label','t','up','down','protocol')}
                    if old:item['up']+=old['up'];item['down']+=old['down'];item['t']=max(item['t'],old['t'])
                    groups[key]=item
            return dict(schema=SCHEMA,session_id=self.session,state=self.state,error=self.error,
                usable=bool(healthy),epoch=self.epoch,recent=list(groups.values()),
                history=[{k:e[k] for k in ('hint','label','t','protocol')} for e in self.history.values()],
                processed_packets=self.packets,late_packets=self.late,
                selection_input=False,training_input=False,screen_observed=False)

    def call_flows(self, now_ms):
        """Fresh, already-bound same-flow evidence for the optional video meter."""
        with self.lock:
            if not self.usable or self.state!='ready':return set()
            return {e['flow'] for e in self.recent
                if e['epoch']==self.epoch and e.get('hint')=='call_related' and e.get('method')=='DPI'
                and 0<=now_ms-e['t']<=FRESH_MS}

    def close(self):
        self.stop.set()
        try:
            if self.proc and self.proc.poll() is None:
                self.proc.terminate()
                try:self.proc.wait(timeout=2)
                except subprocess.TimeoutExpired:self.proc.kill();self.proc.wait(timeout=2)
            for thread in (self.writer,self.reader):
                if thread:thread.join(timeout=2)
            if self.proc:
                for stream in (self.proc.stdin,self.proc.stdout):
                    if stream:stream.close()
            if self.log:self.log.close()
            if self.stderr:self.stderr.close()
        except (OSError,RuntimeError,subprocess.TimeoutExpired) as error:
            # Optional cleanup cannot interrupt the capture owner's cleanup.
            self.state='failed';self.error=str(error)[:240]
        with self.lock:
            self.usable=False;self.recent.clear()
            if self.state!='failed':self.state='stopped'
