"""Observed cleartext HTTP request fields.

Bodies are not collected by this reader. Control characters are shown as escapes.
"""
import re
from urllib.parse import urlsplit

from .network_catalogue import hostname

HTTP_FIELDS=('frame.protocols','http.request.method','http.host','http.request.uri',
             'http.user_agent','http.accept_language','http.cookie','http.authorization',
             'http.proxy_authorization','http.content_length','http.referer','http.content_type')


def reported_platform(agent):
    """Copy only known platform tokens and numeric versions, never arbitrary comments."""
    agent=agent[:2048]
    if any(c in agent for c in ('|','\r','\n')):return ''
    version=r'([0-9]{1,3}(?:[._][0-9]{1,3}){0,3})(?=[; )]|$)'
    apple=re.search(r'\b(?:CPU (?:iPhone )?OS|iPhone OS) '+version,agent)
    device='iPhone' if re.search(r'\biPhone\b',agent) else 'iPad' if re.search(r'\biPad\b',agent) else ''
    if device:return device+(' · OS '+apple[1].replace('_','.') if apple else '')+' · reported'
    for pattern,title in [(r'\bAndroid '+version,'Android'),(r'\bWindows NT '+version,'Windows NT'),(r'\bMac OS X '+version,'Mac OS X')]:
        m=re.search(pattern,agent)
        if m:return title+' '+m[1].replace('_','.')+' · reported'
    return ''


def display_text(value):
    """Keep captured values readable without allowing invisible display controls."""
    return ''.join('\\u%04x' % ord(c) if ord(c)<32 or 127<=ord(c)<=159 or
                   0x202a<=ord(c)<=0x202e or 0x2066<=ord(c)<=0x2069 else c for c in value)


def disclosure(fields):
    if len(fields)!=len(HTTP_FIELDS):return None
    protocols,method,host,uri,agent,language,cookie,auth,proxy,length,referer,content_type=fields
    layers=protocols.split(':')
    # HTTP offers inside TLS handshakes are not readable HTTP requests.
    if 'http' not in layers or any(p in layers for p in ('tls','ssl','quic','http2')):return None
    if method not in ('GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS','CONNECT','TRACE'):return None
    if any('|' in s or '\n' in s or '\r' in s for s in (method,host,uri)):return None
    try:
        authority=urlsplit('//'+host)
        if authority.username or authority.password or authority.path or authority.query or authority.fragment:return None
        h=hostname(authority.hostname or '')
    except ValueError:return None
    if not h:return None
    target=display_text(uri)
    query='?' in uri
    details=[method+' '+target]
    platform=reported_platform(agent)
    if platform:details.append(platform)
    headers={name:display_text(value) for name,value in (
        ('Host',host),('User-Agent',agent),('Accept-Language',language),
        ('Referer',referer),('Content-Type',content_type),('Content-Length',length),
        ('Cookie',cookie),('Authorization',auth),('Proxy-Authorization',proxy)) if value}
    details.extend(name+' · '+value for name,value in headers.items() if name!='Host')
    return dict(host=h,details=details,request_target=target,headers=headers,
                sensitive=bool(cookie or auth or proxy),query_present=query,
                method=method,source='Cleartext HTTP request')
