"""Volunteered device facts, only from an explicitly started, scoped local check.

No probing, arbitrary TXT dump, identifiers, application content or remote lookup.
Values are device claims, not verified owner/model identities.
"""
import re
import struct
from .network_wire import discovery_type, dns_name, transport


def text(data):
    value=data.decode('utf-8','replace') if isinstance(data,bytes) else str(data)
    return re.sub(r'[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]','',value).strip()[:100]


def display_hostname(value):
    """One DNS host label suitable for a temporary phone name."""
    label = value.removesuffix('.local')
    return label if re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?', label) else None


def phone_hostname(frame, mac):
    """A waiting station can supply its own name without opening an activity stream."""
    if frame[6:12] != mac:
        return None
    wire = transport(frame)
    if not wire or wire.proto != 17:
        return None
    if wire.sport == 68 and wire.dport == 67:
        return dhcp_announcement(frame[wire.body:wire.end], mac)[1]
    if 5353 in (wire.sport, wire.dport):
        return mdns_announcement(frame[wire.body:wire.end], wire.src)[1]
    return None


def mdns_details(data):
    return mdns_announcement(data)[0]


def mdns_announcement(data, source_ip=None):
    """Read bounded announcements including additional records; ignore questions."""
    result=[]
    own_names = set()
    try:
        _,flags,qn,an,ns,ar=struct.unpack_from('!6H',data)
        if not flags&0x8000 or flags&0x7800 or qn>16 or an+ns+ar>64:return [], None
        pos=12
        for _ in range(qn):
            _,pos=dns_name(data,pos);pos+=4
        for _ in range(an+ns+ar):
            owner,pos=dns_name(data,pos)
            kind,cls,ttl,n=struct.unpack_from('!HHIH',data,pos);pos+=10
            end=pos+n
            if end>len(data):return [], None
            if cls&0x7fff==1 and ttl>0 and owner.endswith('.local'):
                if kind==12:
                    target,after=dns_name(data,pos)
                    if after!=end:return [], None
                    if owner == '_services._dns-sd._udp.local':
                        service = discovery_type(target)
                        if service:
                            result.append(('Advertised service', service))
                    elif target.endswith('.local') and '._' in target and not target.startswith('_'):
                        result.append(('Advertised name',text(target.split('._',1)[0])))
                elif kind==33 and n>=7:
                    target,after=dns_name(data,pos+6)
                    if after!=end:return [], None
                    if target.endswith('.local'):result.append(('Local hostname',text(target)))
                elif kind in (1,28) and n==(4 if kind==1 else 16) and '._' not in owner:
                    result.append(('Local hostname',text(owner)))
                    if data[pos:end] == source_ip and flags & 0x0400 and not flags & 0x020f:
                        label = display_hostname(owner)
                        if label:
                            own_names.add(label)
                elif kind==16:
                    at=pos
                    while at<end:
                        size=data[at];at+=1
                        if at+size>end:return [], None
                        field=data[at:at+size];at+=size
                        key,sep,value=field.partition(b'=')
                        labels={b'model':'Advertised model',b'am':'Advertised model',b'osversion':'Advertised OS',b'fn':'Advertised name'}
                        if sep and key.lower() in labels:result.append((labels[key.lower()],text(value)))
            pos=end
    except (ValueError,IndexError,struct.error):return [], None
    details = list(dict.fromkeys((k,v) for k,v in result if v))[:8]
    return details, next(iter(own_names)) if len(own_names) == 1 else None


HOST_LABEL = re.compile(rb'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?')


def dhcp_host_label(code, raw):
    """Return only the device label from a valid client-supplied DNS name."""
    flags = 0
    if code == 81:
        if len(raw) < 4:
            return None
        flags, raw = raw[0], raw[3:]
    if flags & 4:  # RFC 4702 canonical labels, without compression
        labels = []
        while raw:
            size, raw = raw[0], raw[1:]
            if size == 0:
                if raw:
                    return None
                break
            if size > 63 or size > len(raw):
                return None
            labels.append(raw[:size])
            raw = raw[size:]
    else:
        labels = raw.removesuffix(b'.').split(b'.')
    if not labels or not all(HOST_LABEL.fullmatch(label) for label in labels):
        return None
    return labels[0].decode('ascii')


def dhcp_announcement(data, mac):
    if (len(data) < 240 or data[:3] != b'\x01\x01\x06' or data[28:34] != mac
            or data[236:240] != bytes.fromhex('63825363')):
        return [], None
    details = []
    names = {}
    message_types = []
    pos = 240
    while pos < len(data):
        code = data[pos]
        pos += 1
        if code == 255:
            break
        if code == 0:
            continue
        if pos >= len(data):
            return [], None
        size = data[pos]
        pos += 1
        if pos + size > len(data):
            return [], None
        raw = data[pos:pos + size]
        pos += size
        if code in (12, 81):
            label = dhcp_host_label(code, raw)
            names[label.lower() if label else None] = label
            if code == 12:
                details.append(('DHCP hostname', text(raw)))
            elif label:
                details.append(('DHCP client hostname', label))
        elif code == 53:
            message_types.append(raw)
        elif code == 60:
            details.append(('DHCP vendor class', text(raw)))
        elif code == 55:
            details.append(('DHCP option pattern', ','.join(map(str, raw[:32]))))
    else:
        return [], None
    name = None
    if len(names) == 1 and message_types in ([b'\x01'], [b'\x03'], [b'\x08']):
        name = next(iter(names.values()))
    return [(k, v) for k, v in details if v][:8], name


def dhcp_details(data, mac):
    return dhcp_announcement(data, mac)[0]
