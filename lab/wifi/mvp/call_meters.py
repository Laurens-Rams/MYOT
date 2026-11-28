"""One optional meter adapter for Lab, Exhibition and Air/Field. No app input."""
from .video_evidence import VideoTraffic
from .audio_evidence import AudioTraffic


class CallMeters:
    def __init__(self):
        self.readers={'video':VideoTraffic(), 'audio':AudioTraffic()}
        self.errors={}

    def update(self, packets, end_ms, call_flows, *, available=True):
        result={}
        for kind, reader in self.readers.items():
            try:
                result[kind]=(reader.missing(self.errors[kind]) if kind in self.errors else
                    reader.update(packets,end_ms,call_flows,available=available))
            except Exception:
                self.errors[kind]=f'{kind.title()} reader unavailable; traffic graphs continue'
                reader.reset();result[kind]=reader.missing(self.errors[kind])
        return result
