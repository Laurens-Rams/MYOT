"""Qualify short TCP byte bursts without relying on individual segment size.

Input bytes have already passed NamedConnections' identity and retransmission
checks. A bounded window, same direction and same connection generation are
required. Sparse small control traffic cannot accumulate indefinitely. This
does not decode TLS records or establish application-message boundaries.
"""


class MapsPayload:
    def __init__(self, minimum=256, window_ms=60):
        self.minimum, self.window_ms = minimum, window_ms
        self.windows = {}

    def qualify(self, key, now, direction, size):
        if key[0] != 'tcp':
            # QUIC has encrypted control frames: do not treat a sequence of
            # small UDP datagrams as a split TCP byte stream.
            return size if size >= self.minimum else 0
        window = self.windows.get(key)
        if window is None or window[0] != direction or not 0 <= now-window[1] <= self.window_ms:
            window = self.windows[key] = [direction, now, 0, 0]
        window[2] += size
        if window[2] < self.minimum:
            return 0
        fresh = window[2]-window[3]
        window[3] = window[2]
        return fresh

    def advance(self, now, valid):
        self.windows = {k:w for k,w in self.windows.items()
                        if k in valid and 0 <= now-w[1] <= self.window_ms}
