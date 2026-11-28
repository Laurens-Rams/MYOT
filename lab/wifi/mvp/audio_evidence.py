"""Experimental outgoing call-audio rate, not microphone level or speech content.

Same-flow fresh call evidence plus a continuous observed audio-like RTP stream.
PT121/122 and a 16kHz clock are supported by the saved consenting-phone calls;
dynamic payload types alone do not establish a codec or work for every phone.
"""
from .video_evidence import VideoTraffic, video_header


def audio_header(frame):
    return video_header(frame, (121, 122))


class AudioTraffic(VideoTraffic):
    schema = 'outgoing-audio-traffic-v2'
    source = 'outgoing_audio_candidate'
    kind = 'audio'
    calibration_field = 'loudness_calibrated'
    header = staticmethod(audio_header)

    def update(self, packets, end_ms, call_flows, *, available=True):
        previous_end = self.last_end
        result = super().update(packets, end_ms, call_flows, available=available)
        if not result['valid']:
            return result
        # Keep the original 1s rate and all call/continuity gates. The red display
        # also gets short windows from this same selected stream, not all UDP.
        # Samples become available together at this decision, not at their plot t.
        router_now = self.router_anchor + max(0, end_ms-self.receipt_anchor)*1e6
        q = self.streams[self.selected]
        span = min(250, end_ms-previous_end) if previous_end is not None else 250
        samples = []
        for offset in (200, 150, 100, 50, 0):
            if offset >= span:
                continue
            stop = router_now-offset*1e6
            value = sum(x['size'] for x in q if stop-100e6 < x['t'] <= stop)*8/.1/1e6
            samples.append(dict(t=end_ms-offset, mbps=value))
        return dict(result, pulse_window_ms=100, pulse_step_ms=50,
                    pulse_available_at_ms=end_ms, pulse_samples=samples)

    def qualifies(self, q):
        duration=(q[-1]['t']-q[0]['t'])/1e9
        if duration<1.5 or len(q)<6:return False
        cadence=len(q)/duration
        ticks=((q[-1]['stamp']-q[0]['stamp'])&0xffffffff)/duration
        return (2<=cadence<=60 and 14400<=ticks<=17600 and
                len({x['stamp'] for x in q})==len(q) and
                sum(x['size']<=512 for x in q)>=.95*len(q))
