"""Memory-only input adapter for Air/Field's existing, single router stream.

The decoder, selector and protocol worker are the same implementations used by
App bursts and Exhibition. No screen labels, second capture or recording here.
"""
from collections import deque
from copy import deepcopy
from itertools import islice
from functools import lru_cache
import hashlib
import os
import queue
import struct
import subprocess
import threading
import time

from airfield.wifi_support.metadata import MetadataParser
from .live_source import LiveSource
from .stream_input import DecoderInput
from .quic_identity import FIELDS
from .message_patterns import MessagePatterns
from .chat_clues import ChatClues
from .traffic_detail import TrafficDetail
from .packet_annotations import PacketAnnotations
from .packet_trace import PacketTrace
from .named_connections import NamedConnections
from .connection_evidence import ConnectionEvidence
from .instagram_feed import InstagramFeed
from .maps_activity import MapsActivity
from .spotify_actions import SpotifyActions
from .recognition import Engine, POLICY, ProtocolReader
from .call_meters import CallMeters
from .meta_call import MetaCall

BIN_MS = POLICY['bin_ms']
MAX_DECODED_PER_PASS = 1024
MAX_BINS_PER_PASS = 1

@lru_cache(maxsize=4)
def supported_display_fields(fields):
    """An optional display field missing from TShark must not break the app selector."""
    command=[os.environ.get('MYOT_TSHARK','tshark'),'-n','-r','-','-T','fields']
    for field in fields:command.extend(['-e',field])
    empty=struct.pack('<IHHIIII',0xa1b2c3d4,2,4,0,0,262144,1)
    try:
        checked=subprocess.run(command,input=empty,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=3)
        return fields if checked.returncode==0 else ()
    except (OSError,subprocess.TimeoutExpired):return ()


class StreamSource(LiveSource):
    """Reuse LiveSource's availability-stamped decoder, with bounded pipe input."""
    def __init__(self, gateway, mac, profile, origin_ns):
        super().__init__('.', origin_ns, threading.Event())
        self.gateway=gateway.lower();self.mac=mac.lower()
        self.parser=MetadataParser(gateway,secret=b'airfield-stream',capture_profile=profile)
        self.input=DecoderInput()
        self.pipe_writes=0;self.max_batch_packets=0

    def start(self):
        command=[os.environ.get('MYOT_TSHARK','tshark'),'-n','-l','-o','tls.keylog_file:', '-r','-',
                 '-T','fields','-E','separator=/t','-E','occurrence=a','-E','aggregator=|']
        for field in (*FIELDS,*self.display_fields):command.extend(['-e',field])
        self.stdout_log=open(os.devnull,'w');self.stderr_log=open(os.devnull,'wb')
        self.proc=subprocess.Popen(command,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                   stderr=self.stderr_log,bufsize=0)
        self.reader=threading.Thread(target=self._read,daemon=True,name='airfield-name-results')
        self.writer=threading.Thread(target=self._pipe,daemon=True,name='airfield-name-input')
        self.reader.start();self.writer.start()

    def offer(self, stamp, frame, original, received_ns=None):
        if self.stop.is_set():return
        if len(frame)!=original or len(frame)<14 or original>262144:
            self.fail(ValueError('Full packets required; update the router reader and restart Wi-Fi.'));return
        if {frame[:6].hex(':'),frame[6:12].hex(':')}!={self.gateway,self.mac}:
            self.fail(ValueError('Packet belongs to a different phone'));return
        try:self.input.offer((stamp,frame,original,received_ns or time.monotonic_ns()))
        except ValueError as error:self.fail(error)

    def snapshot(self):
        return dict(super().snapshot(),input=self.input.snapshot(),
                    pipe_writes=self.pipe_writes,max_batch_packets=self.max_batch_packets)

    def _pipe(self):
        try:
            self._write(struct.pack('<IHHIIII',0xa1b2c3d4,2,4,0,0,262144,1))
            while not self.stop.is_set():
                batch=self.input.batch(self.stop)
                if not batch:continue
                records=[];pending=[]
                for index,(stamp,frame,original,received) in enumerate(batch,self.committed):
                    sec=int(stamp);usec=int((stamp-sec)*1e6)
                    record=struct.pack('<IIII',sec,usec,len(frame),original)+frame
                    item=dict(packet_index=index,record_sha256=hashlib.sha256(record).hexdigest(),
                              observed_ns=int(stamp*1e9),received_mono_ns=received)
                    records.append(record);pending.append((index+1,(item,frame,stamp,original)))
                # Publish the entire handoff before TShark can return any row.
                # The decoder still stamps actual availability packet by packet.
                with self.pending_lock:
                    if len(self.pending)+len(batch)>4096:raise ValueError('Phone decoder backlog exceeds its bound')
                    wire_bytes=sum(len(row[1]) for row in batch)
                    if self.pending_bytes+wire_bytes>self.pending_byte_limit:
                        raise ValueError('Phone decoder pending bytes exceeded the memory limit')
                    self.pending.update(pending)
                    self.pending_bytes+=wire_bytes
                    self.peak_pending_bytes=max(self.peak_pending_bytes,self.pending_bytes)
                self.committed+=len(batch)
                self._write(b''.join(records))
                self.pipe_writes+=1;self.max_batch_packets=max(self.max_batch_packets,len(batch))
        except Exception as error:
            if not self.stop.is_set():self.fail(error)


def _quiet_bin(row):
    return {'t': row['t'], 'state': row.get('state'), 'bytes': {'whatsapp': row.get('bytes', {}).get('whatsapp')}}


class PhoneStream:
    """One independent phone. Caller advances all phones from one capture clock."""
    def __init__(self, session, phone, gateway, mac, profile, *, origin_ns=None, observer_factory=PacketAnnotations, network_factory=None):
        self.origin=origin_ns or time.monotonic_ns()
        self.engine=Engine(session,phone,mode='live')
        self.source=StreamSource(gateway,mac,profile,self.origin)
        self.network=None
        if network_factory is not None:
            try:
                self.network=network_factory(gateway,mac)
                self.source.display_fields=supported_display_fields(tuple(self.network.fields))
                self.network.transport_details=bool(self.source.display_fields)
            except Exception:
                self.network=None
        self.protocol=ProtocolReader(session,phone,self.origin,'.',persist=False)
        self.call_meters=CallMeters()
        self.meta_call=MetaCall(gateway,mac)
        self.message_patterns=MessagePatterns();self.chat_clues=ChatClues();self.detail=TrafficDetail()
        self.stream_id=f'{session}:{phone}:{time.monotonic_ns()}'
        self.observer=None;self.observer_error=None
        self.packet_trace=PacketTrace()
        self.connection_evidence=ConnectionEvidence()
        self.named_connections=NamedConnections(on_payload=self.connection_evidence.payload)
        self.feed_reader=InstagramFeed()
        self.maps_reader=MapsActivity()
        self.spotify_reader=SpotifyActions()
        if observer_factory is not None:
            try:self.observer=observer_factory(self.origin)
            except Exception:self.observer_error='Network-event display unavailable; recognition continues.'
        self.future=[];self.future_bytes=0;self.bins=deque(maxlen=240);self.end=BIN_MS
        try:
            self.source.start();self.protocol.start()
        except Exception:
            self.close()
            raise

    def elapsed(self):return (time.monotonic_ns()-self.origin)/1e6

    def work_pending(self):
        return not self.source.output.empty() or self.end <= self.elapsed()-BIN_MS

    def advance(self, *, available, reason='', now_ms=None, keep_quic_identity=False):
        now=self.elapsed() if now_ms is None else now_ms
        feed_reader=getattr(self,'feed_reader',None)
        first_new=len(self.future)
        packet_floor=self.engine.last_tick
        meta_call=getattr(self,'meta_call',None)
        if meta_call is not None:
            try:meta_call.advance(now,available and not self.source.error and now-self.end<=2000)
            except Exception:self.meta_call=None
        if getattr(self,'packet_trace',None) is not None:
            try:self.packet_trace.availability(bool(available and not self.source.error and now-self.end<=2000))
            except Exception:self.packet_trace=None
        tick_until = now - BIN_MS
        for _ in range(MAX_DECODED_PER_PASS):
            try:packet=self.source.output.get_nowait()
            except queue.Empty:break
            self.future_bytes+=len(packet.evidence_frame)
            if self.future_bytes>16*1024*1024:
                self.source.fail(ValueError('Recognition packet bytes exceeded the memory limit'))
                self.future.clear();self.future_bytes=0
                break
            self.future.append(packet)
            if getattr(self,'packet_trace',None) is not None:
                try:self.packet_trace.observe(packet)
                except Exception:self.packet_trace=None
            # Copy display facts before recognition filters late/stalled packets.
            # Never add a second queue consumer or change the recognition packet.
            if getattr(self,'observer',None) is not None:
                try:self.observer.observe(packet)
                except Exception:
                    self.observer=None;self.observer_error='Network-event display unavailable; recognition continues.'
        else:
            # The decoder can refill its queue while we read it. Yield after
            # bounded work so another phone, intake and UI get a turn. Its
            # single producer stamps packets in availability order: only close
            # bins strictly before the last consumed timestamp until caught up.
            # This prevents a partial bin from inventing quiet or losing bytes.
            tick_until = min(tick_until, packet.time_ms)
        if getattr(self,'observer',None) is not None:
            try:self.observer.prune(now)
            except Exception:
                self.observer=None;self.observer_error='Network-event display unavailable; recognition continues.'
        if getattr(self,'packet_trace',None) is not None:
            try:self.packet_trace.prune(now)
            except Exception:self.packet_trace=None
        new_packets=self.future[first_new:]
        if len(self.future)>20000:
            self.source.fail(ValueError('Recognition backlog exceeds its bound'));self.future.clear();self.future_bytes=0
        # A stalled consumer never emits a backlog as fresh music on resumption.
        stalled=now-self.end>2000
        if stalled:
            self.future.clear();self.future_bytes=0;self.end=(int(now/BIN_MS)-1)*BIN_MS
            tick_until = now - BIN_MS  # Publish the gap even if old decode rows remain queued.
        emitted=[]
        feed_gap=False
        while self.end<=tick_until and len(emitted)<MAX_BINS_PER_PASS:
            ready=[p for p in self.future if p.time_ms<self.end]
            self.future=[p for p in self.future if p.time_ms>=self.end]
            self.future_bytes-=sum(len(p.evidence_frame) for p in ready)
            late=any(p.time_ms<self.engine.last_tick for p in ready)
            ready=[p for p in ready if p.time_ms>=self.engine.last_tick]
            healthy=available and not self.source.error and not late and not stalled
            retain=keep_quic_identity and not self.source.error and not late and not stalled
            row=self.engine.tick(self.end,ready,available=healthy,include_payload_events=True,
                                 keep_quic_identity=retain)
            if getattr(self,'network',None) is not None:
                try:self.network.update(ready,self.end,row['state']!='unavailable')
                except Exception:self.network=None  # This display observer cannot stop recognition.
            if getattr(self,'named_connections',None) is not None:
                try:
                    if getattr(self,'connection_evidence',None) is not None:
                        self.connection_evidence.processing_ms=now
                    self.named_connections.update(ready,self.end,available=row['state']!='unavailable')
                    if getattr(self,'connection_evidence',None) is not None:
                        self.connection_evidence.update(self.named_connections,ready,self.end,available=row['state']!='unavailable')
                except Exception:
                    self.named_connections=None  # Optional evidence cannot stop reception.
                    self.connection_evidence=None
            if row['state']=='unavailable':
                feed_gap=True
            if not healthy:row['reason']=self.source.error or reason or 'Input gap; waiting for fresh traffic.'
            row['up']=sum(x[0] for x in row['bytes'].values())
            row['down']=sum(x[1] for x in row['bytes'].values())
            row['packets']=len(ready) if row['state']!='unavailable' else 0
            self.protocol.offer(ready,self.end,available=row['state']!='unavailable')
            # Optional control evidence cannot select an app or alter music bursts.
            row.update(self.call_meters.update(ready,self.end,self.protocol.call_flows(self.end),
                    available=row['state']!='unavailable'))
            self.detail.update(row)
            pattern_events=[]
            try:
                pattern_events=self.message_patterns.update(ready,self.end,available=row['state']!='unavailable',emitted_ms=now)
            except Exception:
                self.message_patterns.reset('Pattern reader unavailable; traffic continues')
            try:
                self.chat_clues.update(ready,pattern_events,self.end,
                    available=row['state']!='unavailable' and self.message_patterns.usable,
                    emitted_ms=now,generation=self.message_patterns.resets)
            except Exception:
                self.chat_clues.reset('Chat preview unavailable; traffic continues')
            self.bins.append({k:v for k,v in row.items() if k!='payload_events'});emitted.append(row)
            # Exhibition has no recording duration limit. Retain bounded history.
            self.engine.events[:]=self.engine.events[-40:]
            self.engine.names[:]=self.engine.names[-40:]
            self.end+=BIN_MS
        if feed_reader is not None:
            try:
                feed_reader.advance_live(new_packets, self.elapsed() if now_ms is None else now, packet_floor,
                    available=bool(available and not self.source.error and not stalled and not feed_gap),
                    retain_identity=bool(keep_quic_identity and not self.source.error and not stalled))
            except Exception:self.feed_reader=None  # A failed optional cue must not interrupt reception.
        if getattr(self,'maps_reader',None) is not None:
            try:
                self.maps_reader.advance_live(new_packets, self.elapsed() if now_ms is None else now, packet_floor,
                    available=bool(available and not self.source.error and not stalled and not feed_gap))
            except Exception:self.maps_reader=None  # Optional evidence must not interrupt reception.
        if getattr(self,'spotify_reader',None) is not None:
            try:
                self.spotify_reader.advance_live(new_packets, self.elapsed() if now_ms is None else now, packet_floor,
                    available=bool(available and not self.source.error and not stalled and not feed_gap))
            except Exception:self.spotify_reader=None  # Cues cannot interrupt reception or other apps.
        if getattr(self,'detail',None) is not None and not getattr(self,'preview_failed',False):
            try:
                self.detail.preview(self.future,self.engine.last_tick,self.elapsed() if now_ms is None else now,
                    self.engine.connections,available=bool(available and not self.source.error and not stalled and not feed_gap
                                                           and self.bins and self.bins[-1]['state']!='unavailable'))
            except Exception:
                self.preview_failed=True
                self.detail.preview_through=None  # The confirmed graph and the instruments continue.
        return emitted

    def packet_snapshot(self, after=0, epoch='', evidence_after=0):
        """Read only; never advance recognition or consume its input queue."""
        trace=getattr(self,'packet_trace',None)
        if trace is None:return dict(state='unavailable',updates=[])
        now=self.elapsed();last=self.bins[-1] if self.bins else {}
        fresh=bool(last and now-last['t']<1000 and not self.source.error and last.get('state')!='unavailable')
        reset=epoch!=self.stream_id or after>trace.cursor
        result=trace.read(0 if reset else after)
        if reset:result['dropped']=0
        return dict(result,epoch=self.stream_id,reset=reset,now_ms=round(now,3),
                    state='observing' if fresh else 'stalled',decoder=self.source.snapshot(),
                    connection_evidence=(self.connection_evidence.read(0 if reset else evidence_after,now=now)
                                         if getattr(self,'connection_evidence',None) else None))

    def observer_snapshot(self):
        if getattr(self,'observer',None) is not None:
            try:return self.observer.snapshot()
            except Exception:
                self.observer=None;self.observer_error='Network-event display unavailable; recognition continues.'
        return dict(schema='airfield-network-events-v1',state='unavailable',reason=getattr(self,'observer_error',None) or 'Not enabled.')

    def snapshot(self, *, include_history=True, cursor=None, purpose=None):
        """Current evidence is always fresh; an optional cursor limits graph copies.

        Cursors describe completed bins in this reader generation, never the
        observation clock or evidence availability. The default remains a full
        history for existing callers. Control polling needs only the last bin.
        """
        now=self.elapsed();last=self.bins[-1] if self.bins else {}
        recent=list(islice(reversed(self.bins),4))
        fresh=bool(last and now-last['t']<1000 and not self.source.error)
        current = dict(schema='phone-activity-v1', policy=POLICY['version'], now_ms=round(now,1),
                       stream_id=self.stream_id, state=last.get('state','waiting') if fresh else 'unavailable',
                       selected=self.engine.selected, reason=self.source.error or last.get('reason','Waiting for fresh traffic.'),
                       burst_bytes=sum(last.get(d,0) for d in ('up','down')) if fresh and last['state']!='unavailable' else 0,
                       traffic={d:sum(b[d] for b in recent) if fresh and last['state']!='unavailable' else 0
                                for d in ('up','down','packets')})
        if purpose == 'engine':
            return current
        if purpose == 'drums':
            current['inactivity'] = deepcopy(last.get('inactivity')) if fresh else None
            if self.engine.selected == 'whatsapp' and fresh:
                current.update(bins=[_quiet_bin(b) for b in self.bins], chat_clues=self.chat_clues.snapshot(now),
                               protocol_evidence=self.protocol.snapshot(now))
            return current
        if purpose == 'sounds':
            # CallCues reads the last 1.25 seconds. Chat and protocol readers own their event cursors.
            bins = [{k:deepcopy(b[k]) for k in ('t','state','audio','video') if k in b}
                    for b in islice(reversed(self.bins), 6) if 0 <= now-b['t'] <= 1250]
            return dict(current, bins=bins[::-1], protocol_evidence=self.protocol.snapshot(now),
                        chat_clues=self.chat_clues.snapshot(now))
        end=last.get('t',0)
        reset=bool(cursor is not None and (cursor.get('stream')!=self.stream_id or
                   cursor.get('after',0)>end or (self.bins and cursor.get('after',0)<self.bins[0]['t']-BIN_MS)))
        after=None if cursor is None or reset else cursor.get('after',0)
        bins=([b for b in self.bins if after is None or b['t']>after] if include_history
              else [last] if last else [])
        return dict(current,
                    inactivity=deepcopy(last.get('inactivity')) if fresh else None,
                    trigger=bool(fresh and last.get('trigger')),bins=deepcopy(bins),
                    **({'current_bin':_quiet_bin(last)} if cursor is not None and not bins and last
                       and self.engine.selected=='whatsapp' else {}),
                    history=dict(mode='delta' if cursor is not None else 'full' if include_history else 'current',
                                 reset=reset,after_ms=after,end_ms=end),
                    protocol_evidence=self.protocol.snapshot(now),decoder=self.source.snapshot(),
                    meta_call_evidence=self.meta_call.snapshot(now) if getattr(self,'meta_call',None) else None,
                    instagram_feed=(self.feed_reader.reading(self.feed_reader.checked_ms,last['bytes']['instagram'],
                                    self.feed_reader.available,now=now) if fresh and last.get('state') != 'unavailable'
                                    and getattr(self,'feed_reader',None) and self.feed_reader.checked_ms is not None else None),
                    maps_activity=(self.maps_reader.snapshot(now) if fresh and last.get('state')!='unavailable'
                                   and getattr(self,'maps_reader',None) is not None else None),
                    spotify_activity=(self.connection_evidence.activity(now) if fresh and last.get('state')!='unavailable'
                                      and getattr(self,'connection_evidence',None) is not None else None),
                    spotify_actions=(self.spotify_reader.snapshot(now) if fresh and last.get('state')!='unavailable'
                                     and getattr(self,'spotify_reader',None) is not None else None),
                    traffic_detail=self.detail.snapshot(after) if include_history else None,
                    message_patterns=self.message_patterns.snapshot(now),
                    traffic_annotations=self.observer_snapshot() if include_history else None,
                    named_connections=(self.named_connections.snapshot(end) if include_history and fresh and
                        last.get('state')!='unavailable' and getattr(self,'named_connections',None) is not None else []),
                    router_evidence=(self.network.snapshot(now) if fresh and last.get('state')!='unavailable' and getattr(self,'network',None) is not None else
                                     dict(schema='router-evidence-v1',state='unavailable')),
                    chat_clues=self.chat_clues.snapshot(now),
                    screen_observed=False,units='transport payload bytes',window_ms=60000)

    def close(self):
        try:self.source.close()
        finally:self.protocol.close()
