"""Bounded wire facts for router evidence; never decode application content."""
import struct
from typing import NamedTuple


class Wire(NamedTuple):
    src: bytes
    dst: bytes
    proto: int
    sport: int
    dport: int
    flags: int
    body: int
    end: int


def transport(frame):
    try:
        eth=struct.unpack_from('!H',frame,12)[0]; ip=14
        for _ in range(2):
            if eth not in (0x8100,0x88a8):break
            eth=struct.unpack_from('!H',frame,ip+2)[0]; ip+=4
        if eth==0x0800:
            size,frag=struct.unpack_from('!H2xH',frame,ip+2)
            n=(frame[ip]&15)*4
            if frame[ip]>>4!=4 or n<20 or frag&0x3fff:return None
            proto=frame[ip+9]; src=frame[ip+12:ip+16]; dst=frame[ip+16:ip+20]
            pos,end=ip+n,ip+size
        elif eth==0x86dd:
            if frame[ip]>>4!=6:return None
            src,dst=frame[ip+8:ip+24],frame[ip+24:ip+40]
            proto,pos=frame[ip+6],ip+40
            end=pos+struct.unpack_from('!H',frame,ip+4)[0]
            for _ in range(8):
                if proto not in (0,43,51,60):break
                nxt,length=frame[pos:pos+2]
                pos+=(length+(2 if proto==51 else 1))*(4 if proto==51 else 8)
                proto=nxt
        else:return None
        if end>len(frame) or pos+8>end:return None
        sport,dport=struct.unpack_from('!HH',frame,pos)
        if proto==17:
            n=struct.unpack_from('!H',frame,pos+4)[0]
            if n<8 or pos+n>end:return None
            return Wire(src,dst,proto,sport,dport,0,pos+8,pos+n)
        if proto==6 and pos+20<=end:
            n=(frame[pos+12]>>4)*4
            if 20<=n<=end-pos:return Wire(src,dst,proto,sport,dport,frame[pos+13],pos+n,end)
    except (ValueError,IndexError,struct.error):
        pass
    return None


def dns_name(data,pos, *, preserve_case=False):
    labels=[]; resume=None; size=0
    for _ in range(96):
        n=data[pos]; pos+=1
        if not n:
            value = '.'.join(labels)
            return (value if preserve_case else value.lower()), pos if resume is None else resume
        if n&0xc0==0xc0:
            ptr=((n&63)<<8)|data[pos]
            if ptr>=pos-1:raise ValueError('Invalid DNS pointer')
            if resume is None:resume=pos+1
            pos=ptr;continue
        if n>63 or pos+n>len(data):raise ValueError('Invalid DNS label')
        size+=n+1
        if size>255:raise ValueError('DNS name too long')
        labels.append(data[pos:pos+n].decode('utf-8' if preserve_case else 'ascii','replace'));pos+=n
    raise ValueError('DNS name exceeded depth limit')


def dns_message(data, *, preserve_case=False, include_additional=False):
    """Read answers, optionally including additional discovery records, without exposing TXT contents."""
    try:
        tx,flags,qn,an,authority,extra=struct.unpack_from('!6H',data)
        if qn>16 or an+authority+extra>128 or flags&0x7800:return None
        pos=12;questions=[];answers=[]
        for _ in range(qn):
            name,pos=dns_name(data,pos,preserve_case=preserve_case)
            kind,cls=struct.unpack_from('!HH',data,pos);pos+=4
            if cls&0x7fff==1:questions.append((name,kind))
        count = an + authority + extra if include_additional else an
        for index in range(count):
            owner,pos=dns_name(data,pos,preserve_case=preserve_case)
            kind,cls,ttl,size=struct.unpack_from('!HHIH',data,pos);pos+=10
            if pos+size>len(data):return None
            value=None
            if kind in (5,12):
                value,after=dns_name(data,pos,preserve_case=preserve_case)
                if after!=pos+size:return None
            elif (kind,size) in ((1,4),(28,16)):value=data[pos:pos+size]
            if cls&0x7fff==1 and (index < an or index >= an+authority):
                answers.append((owner,kind,ttl,value))
            pos+=size
        return tx,bool(flags&0x8000),flags&15,bool(flags&0x200),tuple(questions),answers
    except (IndexError,ValueError,struct.error):
        return None


def dns_messages(frame,w, *, preserve_case=False, include_additional=False):
    data=frame[w.body:w.end]
    if w.proto==17:
        message=dns_message(data,preserve_case=preserve_case,include_additional=include_additional)
        if message:yield message
    else:
        pos=0
        for _ in range(8):
            if pos+2>len(data):return
            n=int.from_bytes(data[pos:pos+2],'big');pos+=2
            if n<12 or pos+n>len(data):return
            message=dns_message(data[pos:pos+n],preserve_case=preserve_case,include_additional=include_additional)
            if not message:return
            yield message
            pos+=n


TYPES={'_ipp._tcp':'Printer','_ipps._tcp':'Secure printer','_printer._tcp':'Printer',
       '_airplay._tcp':'AirPlay','_raop._tcp':'AirPlay audio','_googlecast._tcp':'Google Cast',
       '_scanner._tcp':'Scanner','_uscan._tcp':'Scanner','_hap._tcp':'HomeKit',
       '_companion-link._tcp':'Apple companion service','_airdrop._tcp':'AirDrop'}


def discovery_type(name):
    parts=name.lower().split('.')
    if parts[-1:]!=['local'] or len(parts)<3:return None
    service,proto=parts[-3:-1]
    if not (2<=len(service)<=16 and service[0]=='_' and
            all(c in 'abcdefghijklmnopqrstuvwxyz0123456789-' for c in service[1:]) and proto in ('_tcp','_udp')):return None
    kind=service+'.'+proto
    return TYPES.get(kind,kind)


def lease_facts(data,mac):
    if len(data)<240 or data[1:3]!=b'\x01\x06' or data[28:34]!=mac or data[236:240]!=b'\x63\x82\x53\x63':return None
    options={};pos=240
    while pos<len(data) and len(options)<64:
        code=data[pos];pos+=1
        if code==255:break
        if code==0:continue
        if pos>=len(data):return None
        n=data[pos];pos+=1
        if pos+n>len(data):return None
        # Keep lengths and lease duration only. Discard all volunteered names/IDs.
        options[code]=int.from_bytes(data[pos:pos+n],'big') if code==51 and n==4 else n
        pos+=n
    return {'hostname':bool(options.get(12) or options.get(81)),'vendor':bool(options.get(60)),
            'requested_options':options.get(55,0),'lease_seconds':options.get(51,0)}
