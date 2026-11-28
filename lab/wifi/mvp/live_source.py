"""Bounded, availability-stamped decoder output for one phone."""
from collections import deque
from dataclasses import dataclass
import io
import queue
import subprocess
import threading
import time

from ..app_evidence import service_group
from .quic_identity import Packet, FIELDS
from .transport import facts


class PacketQueue(queue.Queue):
    """Bound both packet count and retained wire bytes under the queue mutex."""
    def __init__(self, maxsize=20000, max_bytes=16*1024*1024):
        super().__init__(maxsize)
        self.max_bytes = max_bytes
        self.wire_bytes = self.peak_bytes = 0

    def _put(self, packet):
        size = len(packet.evidence_frame)
        if self.wire_bytes + size > self.max_bytes:
            raise queue.Full('Decoded packet bytes exceeded the memory limit')
        super()._put(packet)
        self.wire_bytes += size
        self.peak_bytes = max(self.peak_bytes, self.wire_bytes)

    def _get(self):
        packet = super()._get()
        self.wire_bytes -= len(packet.evidence_frame)
        return packet

    def snapshot(self):
        with self.mutex:
            return dict(queued_packets=self._qsize(), wire_bytes=self.wire_bytes,
                        peak_bytes=self.peak_bytes, byte_limit=self.max_bytes,
                        packet_limit=self.maxsize)


@dataclass
class LivePacket(Packet):
    # Original checked bytes for an optional evidence worker, never engine input.
    evidence_frame: bytes = b''
    record_sha256: str = ''
    observed_router_ns: int = 0
    # Display evidence only. DNS never enters the recognition engine's names.
    observed_names: tuple = ()
    decoder_available_ns: int = 0
    display_fields: tuple = ()




def decoder_row(line, expected, extra_count=0):
    fields=line.decode().rstrip('\r\n').split('\t')
    if len(fields)!=len(FIELDS)+extra_count or int(fields[0])!=expected:
        raise ValueError('Decoder row schema or order differs')
    return fields


def decoder_lines(pipe):
    """Read complete lines without FileIO's one system call per character.

    A pipe read returns available bytes; this does not wait to fill the buffer
    or alter tshark's line flush. Availability is still stamped in _read.
    """
    if isinstance(pipe, io.RawIOBase):
        with io.BufferedReader(pipe, buffer_size=65536) as buffered:
            yield from buffered
    else:
        yield from pipe


class LiveSource:
    display_fields=()
    def __init__(self, setup, origin_ns, stop):
        self.origin=origin_ns;self.stop=stop
        self.output=PacketQueue()
        self.pending={};self.pending_lock=threading.Lock()
        self.pending_bytes=0;self.peak_pending_bytes=0;self.pending_byte_limit=16*1024*1024
        self.error=None;self.decoded=0;self.committed=0;self.latest_delay_ms=0
        self.names=deque(maxlen=30);self.names_lock=threading.Lock()
        self.proc=None;self.reader=None;self.writer=None
        self.stdout_log=None;self.stderr_log=None


    def fail(self, error):
        self.error=type(error).__name__+': '+str(error)
        self.stop.set()

    def _write(self, data):
        view=memoryview(data)
        while view and not self.stop.is_set():
            count=self.proc.stdin.write(view)
            if not count:raise BrokenPipeError('Name decoder closed')
            view=view[count:]


    def _read(self):
        try:
            number=0
            for line in decoder_lines(self.proc.stdout):
                available=time.monotonic_ns()
                decoded=decoder_row(line,number+1,len(self.display_fields))
                fields=decoded[:len(FIELDS)] if self.display_fields else decoded
                number+=1
                with self.pending_lock:
                    item,frame,stamp,original=self.pending.pop(number)
                    self.pending_bytes-=len(frame)
                self.decoded=number
                delay=(available-item['received_mono_ns'])/1e6;self.latest_delay_ms=delay
                metadata=self.parser.parse(frame,stamp,original)
                transport=facts(frame)
                names=[]
                outer=bool(fields[3] or '65037' in fields[2].split('|'))
                for name in fields[1].split('|'):
                    if not name:continue
                    try:group=service_group(name,possible_outer_name=outer)
                    except ValueError:continue
                    names.append((name,outer))
                    with self.names_lock:self.names.append(dict(t=(available-self.origin)/1e6,name=name,group=group,source='connection handshake',late=delay>1000))
                # DNS appears as observed evidence only, never an IP/app label.
                for name in fields[4].split('|'):
                    if name:
                        with self.names_lock:self.names.append(dict(t=(available-self.origin)/1e6,name=name[:253],group='dns_only',source='DNS · not used to select',late=delay>1000))
                if metadata is not None and metadata['protocol'] in ('tcp','udp'):
                    packet=LivePacket(seq=item['packet_index'],time_ms=(available-self.origin)/1e6,
                        received_ms=(item['received_mono_ns']-self.origin)/1e6,captured_ms=None,
                        flow=metadata['flow_id'],protocol=metadata['protocol'],direction=metadata['direction'],
                        names=tuple(names),quic_fields=tuple(fields[5:]),
                        valid=transport is not None,evidence_frame=frame,
                        record_sha256=item['record_sha256'],observed_router_ns=item['observed_ns'],
                        observed_names=tuple([('SNI',n,outer) for n,outer in names] +
                            [('DNS',n,False) for n in fields[4].split('|') if n]),
                        decoder_available_ns=available, display_fields=tuple(decoded[len(FIELDS):]),
                        **(transport or dict(payload=0)))
                    try:self.output.put_nowait(packet)
                    except queue.Full:
                        raise ValueError('Traffic processing fell behind its memory or packet limit. Close other apps and reconnect.') from None
                if self.stop.is_set():break
            if not self.stop.is_set():raise RuntimeError('Name decoder ended during capture')
        except Exception as error:
            if not self.stop.is_set():self.fail(error)

    def snapshot(self):
        with self.names_lock:names=list(self.names)
        with self.pending_lock:
            pending_bytes=self.pending_bytes;peak_pending_bytes=self.peak_pending_bytes
        return dict(committed_packets=self.committed,decoded_packets=self.decoded,
                    pending_packets=max(0,self.committed-self.decoded),latest_delay_ms=round(self.latest_delay_ms,2),
                    pending_bytes=pending_bytes,peak_pending_bytes=peak_pending_bytes,
                    pending_byte_limit=self.pending_byte_limit,output=self.output.snapshot(),
                    names=names,error=self.error)


    def close(self):
        self.stop.set()
        # TShark reading a pipe can wait for input after SIGTERM. Give it EOF
        # once our writer has finished, so normal device changes need no kill.
        if self.writer:self.writer.join(timeout=.25)
        if self.proc is not None:
            if self.proc.stdin and (not self.writer or not self.writer.is_alive()):
                self.proc.stdin.close()
            try:self.proc.wait(timeout=.5)
            except subprocess.TimeoutExpired:
                try:self.proc.terminate();self.proc.wait(timeout=1)
                except subprocess.TimeoutExpired:self.proc.kill();self.proc.wait(timeout=2)
        for thread in (self.writer,self.reader):
            if thread:thread.join(timeout=3)
        if self.proc is not None:
            for stream in (self.proc.stdin,self.proc.stdout):
                if stream:stream.close()
        if self.stdout_log:self.stdout_log.close()
        if self.stderr_log:self.stderr_log.close()
