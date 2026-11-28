"""Immutable public directories shared across phones. No network requests."""
from functools import lru_cache
import gzip
import json
from pathlib import Path
import re
import struct

DATA=Path(__file__).with_name('network_data')
LABEL=re.compile(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?')
SHORT={32934:'Meta',54113:'Fastly',15169:'Google',396982:'Google Cloud',714:'Apple',
       20940:'Akamai',16625:'Akamai',16509:'Amazon',14618:'Amazon',13335:'Cloudflare',8075:'Microsoft'}


def hostname(raw):
    h=raw.lower().rstrip('.')
    labels=h.split('.')
    if len(h)>253 or len(labels)<2 or not all(LABEL.fullmatch(v) for v in labels):return ''
    if labels[-1] in {'local','localhost','internal','lan','home','arpa','invalid','test','onion'}:return ''
    if labels[-1].isdigit():return ''
    return h


class Catalogue:
    def __init__(self):
        self.routes=gzip.decompress((DATA/'routing.bin.gz').read_bytes())
        magic,n4,n6=struct.unpack_from('>4sII',self.routes)
        if magic!=b'ASN1':raise ValueError('Invalid routing directory.')
        self.ranges={4:(12,n4),16:(12+n4*12,n6)}
        self.orgs=json.loads(self.routes[12+n4*12+n6*36:])
        self.trackers=json.loads(gzip.decompress((DATA/'catalogue.json.gz').read_bytes()))
        self.suffixes=set()
        for line in gzip.decompress((DATA/'suffixes.dat.gz').read_bytes()).decode().splitlines():
            if line and not line.startswith('//'):
                self.suffixes.add(line.strip().encode('idna').decode().lower())

    def network(self, packed):
        size=len(packed); offset,count=self.ranges[size]; stride=2*size+4
        low,high=0,count
        while low<high:
            mid=(low+high)//2; pos=offset+mid*stride
            if self.routes[pos:pos+size]<=packed:low=mid+1
            else:high=mid
        pos=offset+(low-1)*stride
        if not low or self.routes[pos+size:pos+size*2]<packed:return None
        asn=struct.unpack_from('>I',self.routes,pos+size*2)[0]
        org=self.orgs.get(str(asn),'AS '+str(asn))
        return asn,SHORT.get(asn,org.split(' - ',1)[-1])

    def public_domain(self,h):
        if not hostname(h):return ''
        parts=h.split('.')
        for i in range(len(parts)):
            suffix='.'.join(parts[i:])
            if '!'+suffix in self.suffixes:return suffix
            if suffix in self.suffixes or (i+1<len(parts) and '*.'+'.'.join(parts[i+1:]) in self.suffixes):
                return '.'.join(parts[i-1:]) if i else ''
        return ''

    def tracker(self,h):
        # The mobile directory lists particular hosts; never label their entire parent.
        owner=self.trackers['mobile'].get(h)
        if owner:return owner,'Listed mobile tracker endpoint'
        parts=h.split('.')
        for i in range(len(parts)-1):
            item=self.trackers['web'].get('.'.join(parts[i:]))
            if item:return tuple(item)
        return None


@lru_cache(maxsize=1)
def catalogue():
    return Catalogue()


def system_service(h):
    if h=='gdmf.apple.com':return 'Apple software-update catalogue'
    if h.endswith('.push.apple.com'):return 'Apple push service'
    if h in ('mask.icloud.com','mask-h2.icloud.com'):return 'Apple Private Relay'
    if re.fullmatch(r'(?:mtalk4?|alt[1-8]-mtalk)\.google\.com',h):return 'Firebase Cloud Messaging'
    return None
