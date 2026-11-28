"""Causal nDPI clues, isolated from service selection and training.

Inputs are already committed, selected-phone frames. Caller health gates and
resets this reader; the worker measures its own original availability time.
"""
from dataclasses import dataclass
import struct

from .engine import Connection
from .ndpi_native import Native
from .quic_identity import IdentityMemory

SCHEMA='app-bursts-protocol-evidence-v1'
MAX_DELAY_MS=1000
FRESH_MS=2000
MAX_FLOWS=4096
LABELS={'WhatsAppCall':('call_related','WhatsApp call-related traffic'),
        'WhatsAppFiles':('media_service_contact','WhatsApp media-service contact')}


def ip_bytes(frame):
    """Extract L3 bytes only after the existing parser/transport check passed."""
    try:
        ether=struct.unpack_from('!H',frame,12)[0];offset=14
        for _ in range(2):
            if ether not in (0x8100,0x88a8):break
            ether=struct.unpack_from('!H',frame,offset+2)[0];offset+=4
        if ether==0x0800:
            size=struct.unpack_from('!H',frame,offset+2)[0]
            if frame[offset]>>4!=4 or size<20:return None
        elif ether==0x86dd:
            size=40+struct.unpack_from('!H',frame,offset+4)[0]
            if frame[offset]>>4!=6:return None
        else:return None
        if size>65535 or offset+size>len(frame):return None
        return frame[offset:offset+size]
    except (IndexError,struct.error):return None


@dataclass
class Flow:
    pointer: object
    last_ms: float
    syn: tuple | None
    bytes: Connection
    generation: int
    excluded: bool = False


class Classifier:
    def __init__(self,session,phone,native=None):
        self.session=session;self.phone=phone;self.native=native or Native()
        self.flows={};self.identity=IdentityMemory();self.sequence=-1
        self.generation=0;self.watermark=0;self.last_ms=-1
        self.next_prune=0

    def drop(self,key):
        flow=self.flows.pop(key,None)
        if flow:self.native.drop(flow.pointer)

    def reset(self):
        for key in list(self.flows):self.drop(key)
        self.identity.clear();self.native.reset()
        self.watermark=0
        self.next_prune=0
        # Packet sequence and availability remain monotonic across a gap.

    def process(self,p,frame,observed_ns,source_hash,*,now_ms):
        if p.seq<=self.sequence or p.time_ms<self.last_ms:raise ValueError('Packet order changed')
        self.sequence=p.seq;self.last_ms=p.time_ms
        if (not p.valid or not 0<=p.time_ms-p.received_ms<=MAX_DELAY_MS or
                not 0<=now_ms-p.received_ms<=MAX_DELAY_MS):
            self.reset();return None
        ip=ip_bytes(frame)
        if ip is None:self.reset();return None
        if p.time_ms>=self.next_prune:
            self.identity.prune(p.time_ms)
            for key,f in list(self.flows.items()):
                if p.time_ms-f.last_ms>(120000 if key[0]=='tcp' else 15000):self.drop(key)
            self.next_prune=p.time_ms+1000
        key=(p.protocol,p.flow);old=self.flows.get(key)
        if old and p.time_ms-old.last_ms>(120000 if p.protocol=='tcp' else 15000):
            self.drop(key);old=None
        opening=(p.direction,p.tcp_seq) if p.syn and not p.ack else None
        is_quic=p.protocol=='udp' and bool(p.quic_fields and p.quic_fields[0])
        identified,generation=self.identity.observe(p) if is_quic else (None,False)
        initial=is_quic and len(p.quic_fields)==5 and p.direction=='up' and '1' in p.quic_fields[0].split('|') and '0' in p.quic_fields[2].split('|')
        if generation or opening is not None and (old is None or old.syn!=opening):
            self.drop(key);old=None
        # An unknown/rotated QUIC ID cannot feed or refresh a prior association.
        if is_quic and not initial and identified!='whatsapp':return None
        if old is None:
            if len(self.flows)>=MAX_FLOWS:self.reset();return None
            self.generation+=1
            old=self.flows[key]=Flow(self.native.new(),p.time_ms,opening,Connection(p.time_ms),self.generation)
        old.last_ms=p.time_ms
        old.excluded=old.excluded or any(outer for _,outer in p.names)
        self.watermark=max(self.watermark,observed_ns//1_000_000)
        r=self.native.packet(old.pointer,ip,self.watermark)
        payload=old.bytes.new_bytes(p)
        result=None
        if r['state']==3 and r['confidence']=='DPI' and not r['guessed'] and payload>0:
            proto=next((part for part in r['protocol'].split('.') if part in LABELS),None)
            # Any QUIC classification needs positive current connection identity,
            # even if TShark did not decode this particular packet's QUIC header.
            eligible=('QUIC' not in r['protocol'].split('.') or is_quic and identified=='whatsapp')
            eligible=eligible and not old.excluded
            if proto and eligible:
                hint,label=LABELS[proto]
                result=dict(schema=SCHEMA,session_id=self.session,phone_id=self.phone,
                    flow=p.flow,generation=old.generation,packet=p.seq,record_sha256=source_hash,
                    observed_router_ns=observed_ns,received_ms=p.received_ms,
                    name_decoder_ms=p.time_ms,protocol=r['protocol'],method='DPI',
                    hint=hint,label=label,hostname=r['hostname'],
                    up=payload if p.direction=='up' else 0,down=payload if p.direction=='down' else 0,
                    inspected_packets=r['processed'],foreground_claim=False,exact_action_claim=False,
                    selects_instrument=False,training_label=False)
        if p.fin or p.rst:self.drop(key)
        return result

    def close(self):
        for key in list(self.flows):self.drop(key)
        self.native.close()
