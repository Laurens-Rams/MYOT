"""Shared state for a local, memory-only Wi-Fi capture adapter."""
import copy
import threading
import time


class WifiRouterAdapter:
    def __init__(self, store_directory=None, preset=None, clock=time.monotonic, wall_clock=time.time):
        self.clock, self.wall_clock = clock, wall_clock
        self.config = {"activity_enabled": True, "local_announcements": False}
        self._lock = threading.RLock()
        self._stop = threading.Event()
        self._stop.set()
        self._threads = []
        self._process = None
        self._bursts = None
        self._intake = None
        self._state = {"state": "idle", "message": "Shared Wi-Fi capture is stopped.",
                       "connection": {"state": "disconnected", "message": "No connection requested."}}

    def snapshot(self, *, include_history=True, history_cursors=None, purpose=None):
        with self._lock:
            return {"config": dict(self.config), "checked": None, "phones": [],
                    "recognition": {"schema": "phone-activity-v1", "capture_streams": int(self._process is not None), "window_s": 10},
                    "status": copy.deepcopy(self._state), "activity_error": None}
