"""Service categories for exposed handshake hostnames."""
import re


def _name(value):
    if not isinstance(value,str):raise ValueError('Packet name must be text')
    value=value.rstrip('.').lower()
    if (not 1<=len(value)<=253 or not re.fullmatch(r'[a-z0-9_.-]+',value)
            or any(not 1<=len(part)<=63 for part in value.split('.'))):
        raise ValueError('Expected one exposed hostname, not a URL or multiple names')
    return value


def service_group(name, possible_outer_name=False):
    """Fixed evidence buckets, not an assertion about the foreground app."""
    n=_name(name)
    def suffix(*domains):return any(n==d or n.endswith('.'+d) for d in domains)
    if possible_outer_name:return 'possible_outer_name'
    if n in ('mobilemaps.googleapis.com','mobilemaps-pa-gz.googleapis.com','streetviewpixels-pa.googleapis.com'):
        return 'maps_endpoints'
    if suffix('instagram.com','cdninstagram.com'):return 'instagram_endpoints'
    if suffix('whatsapp.com','whatsapp.net'):return 'whatsapp_endpoints'
    if suffix('youtube.com') or n=='youtubei.googleapis.com':return 'youtube_endpoints'
    # These appeared during Maps too: never label them "YouTube app open".
    if suffix('googlevideo.com'):return 'google_video_delivery'
    if suffix('googleapis.com','google.com','gstatic.com','googleusercontent.com'):return 'shared_google'
    if suffix('facebook.com','fbcdn.net','facebook.net'):return 'shared_meta'
    if suffix('apple.com','icloud.com','apple-dns.net'):return 'apple_services'
    return 'other_service'

