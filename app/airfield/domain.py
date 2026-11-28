"""Deterministic Bluetooth signal-space policy; no receiver or output I/O.

The caller supplies session-local identifiers and monotonic receipt times, and
owns synchronization. RSSI trend is a fitted change in received dB/second, not
physical speed. Mapping is authored control, not a second measurement.

Manual release holds a device out until fresh evidence crosses below the exit
threshold and subsequently satisfies entry dwell again. Automatic stale release
occurs after stale_s + release_s without a reading. Manual retention preserves a
voice but cannot preserve live output. Histories and tracked records are bounded.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
import hashlib
import math
import re
from statistics import median
import unicodedata


DEFAULT_CONFIG = {
    "weak_dbm": -90, "strong_dbm": -38, "entry_dbm": -67,
    "exit_margin_db": 5, "entry_dwell_s": 0.6, "release_s": 3,
    "stale_s": 8, "candidate_limit": 6, "candidate_floor_dbm": -85,
    "release_mode": "automatic",
}
DEFAULT_MAPPING = {
    "source": "strength", "curve": "linear", "invert": False, "target": "texture",
}
APPROACH_MARGIN_DB = 8
RESERVATION_SECONDS = 4.0
TRACK_LIMIT = 5
MAX_RECORDS = 2048
HISTORY_LIMIT = 120
HISTORY_SECONDS = 30.0
STATS_SECONDS = 2.0
SAMPLE_GAP = 0.025
CANDIDATE_TENURE = 1.5
CANDIDATE_MARGIN = 4.0
_ADDRESS = re.compile(r"(?i)(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}")
_ID = re.compile(r"[A-Za-z0-9_.:-]{1,96}\Z")


def _number(value, low, high, message):
    if type(value) not in (int, float):
        raise ValueError(message)
    try:
        valid = math.isfinite(value) and low <= value <= high
    except (OverflowError, TypeError):
        valid = False
    if not valid:
        raise ValueError(message)
    return float(value)


def _label(number):
    result = ""
    while number:
        number, digit = divmod(number - 1, 26)
        result = chr(65 + digit) + result
    return result


def _mapping(patch, previous):
    if not isinstance(patch, dict) or set(patch) - set(DEFAULT_MAPPING):
        raise ValueError("Use the available mapping controls.")
    result = {**previous, **patch}
    choices = {
        "source": ("strength", "trend", "variation"),
        "curve": ("linear", "smooth", "steps"),
        "target": ("texture", "brightness", "density", "pitch"),
    }
    for key, options in choices.items():
        if not isinstance(result[key], str) or result[key] not in options:
            raise ValueError("Choose an available mapping source, curve and target.")
    if type(result["invert"]) is not bool:
        raise ValueError("Choose whether to invert the mapping.")
    return result


@dataclass
class _Device:
    id: str
    label: str
    name: str
    shape_seed: int
    order: int
    last_seen: float
    raw: float
    smooth: float
    connectable: bool = False
    admitted: bool = False
    track: int | None = None
    ready_since: float | None = None
    reserved_since: float | None = None
    reserve_after: float = 0.0
    pinned: bool = False
    muted: bool = False
    ignored: bool = False
    entry_serial: int = 0
    pin_serial: int = 0
    holdoff: bool = False
    above_since: float | None = None
    above_count: int = 0
    above_last: float | None = None
    below_since: float | None = None
    release_resumed_at: float = 0.0
    last_processed: float | None = None
    mapping: dict = field(default_factory=lambda: dict(DEFAULT_MAPPING))
    median_values: deque = field(default_factory=lambda: deque(maxlen=3))
    samples: deque = field(default_factory=lambda: deque(maxlen=64))
    history: deque = field(default_factory=lambda: deque(maxlen=HISTORY_LIMIT))
    calibrated_signal: dict | None = None


class FieldEngine:
    def __init__(self, config=None, *, track_limit=TRACK_LIMIT):
        if type(track_limit) is not int or not 1 <= track_limit <= TRACK_LIMIT:
            raise ValueError("Choose between one and five participating phones.")
        self.track_limit = track_limit
        self._config = dict(DEFAULT_CONFIG)
        self.track_one_reserved = False
        self.reset()
        if config is not None:
            self.configure(config)

    @property
    def config(self):
        """A detached view: settings changes must pass configure validation."""
        return dict(self._config)

    def reset(self):
        self._retained_wifi_ids = set()
        self.track_one_id = None
        self._devices = {}
        self._now = 0.0
        self._sequence = self._entry_sequence = self._pin_sequence = 0
        self._capacity_dropped = 0
        self._candidates = []
        self._candidate_since = {}

    def _time(self, now):
        now = _number(now, 0, float("inf"), "Use a finite, nonnegative monotonic time.")
        if now < self._now:
            raise ValueError("Signal time must not move backward.")
        return now

    def configure(self, patch):
        if not isinstance(patch, dict) or set(patch) - set(DEFAULT_CONFIG):
            raise ValueError("Use the available receiver settings.")
        result = {**self._config, **patch}
        bounds = {
            "weak_dbm": (-127, -11), "strong_dbm": (-117, -1),
            "entry_dbm": (-127, -1), "exit_margin_db": (0, 30),
            "entry_dwell_s": (0, 30), "release_s": (0, 120),
            "stale_s": (0.1, 120), "candidate_floor_dbm": (-127, -1),
        }
        for key, (low, high) in bounds.items():
            result[key] = _number(result[key], low, high,
                                 "Receiver settings must be finite and within their supported range.")
        if result["strong_dbm"] - result["weak_dbm"] < 10:
            raise ValueError("Keep the strong and weak references at least 10 dB apart.")
        if not result["weak_dbm"] <= result["entry_dbm"] <= result["strong_dbm"]:
            raise ValueError("Keep the entry threshold between the weak and strong references.")
        if result["candidate_floor_dbm"] > result["entry_dbm"]:
            raise ValueError("The candidate floor cannot be stronger than the entry threshold.")
        if type(result["candidate_limit"]) is not int or not 0 <= result["candidate_limit"] <= 128:
            raise ValueError("Choose between 0 and 128 outside candidates.")
        if result["release_mode"] not in ("automatic", "manual"):
            raise ValueError("Choose automatic or manual release.")
        # Commit only after every field and relation has passed validation.
        self._config = result
        for device in self._devices.values():
            self._clear_entry(device)
            device.below_since = None
        self._refresh_candidates(self._now)
        return self.config

    @staticmethod
    def _clear_entry(device):
        device.ready_since = None
        device.above_since = device.above_last = None
        device.above_count = 0

    def _fresh(self, device, now):
        return now - device.last_seen < self._device_config(device)["stale_s"]

    def retain_wifi_tracks(self, ids, now):
        # A weak or quiet associated phone can keep its place. Losing association
        # resumes the ordinary timeout, allowing a brief Wi-Fi dropout to recover.
        for identity in self._retained_wifi_ids - ids:
            device = self._devices.get(identity)
            if device is not None:
                device.below_since = None
                device.release_resumed_at = now
        self._retained_wifi_ids = ids

    def _device_config(self, device):
        """Wi-Fi references are per phone; shared Bluetooth tuning stays intact."""
        reference = device.calibrated_signal
        if reference is None:
            return self._config
        edge, margin = reference["boundary_dbm"], reference["margin_db"]
        automatic = reference.get('automatic', False)
        return {**self._config, "weak_dbm": max(-127., edge - 20),
                "strong_dbm": reference["near_dbm"], "entry_dbm": edge - margin if automatic else edge + margin,
                "exit_margin_db": margin if automatic else margin * 2, "entry_dwell_s": 0 if automatic else .2,
                "release_s": 3., "stale_s": 2.5, "release_mode": "manual" if device.id in self._retained_wifi_ids else "automatic",
                "candidate_floor_dbm": max(-127., edge - 20)}

    @staticmethod
    def _calibrated_signal(value):
        if value is None:
            return None
        required = {"near_dbm", "boundary_dbm", "margin_db", "filtered_dbm", "closeness"}
        if not isinstance(value, dict) or not required <= set(value) or set(value) - required - {'automatic'}:
            raise ValueError("Use complete calibrated signal references.")
        if 'automatic' in value and type(value['automatic']) is not bool:
            raise ValueError("Use a valid calibration mode.")
        result = {key: _number(value[key], *bounds, "Invalid calibrated signal.")
                  for key, bounds in {"near_dbm": (-120, -1), "boundary_dbm": (-120, -1),
                     "margin_db": (0, 20), "filtered_dbm": (-127, -1), "closeness": (0, 1)}.items()}
        if result["near_dbm"] - result["boundary_dbm"] < max(6, result["margin_db"]):
            raise ValueError("The close and boundary references overlap.")
        if value.get('automatic'):
            result['automatic'] = True
        return result

    def _entry_signal_ok(self, device):
        config = self._device_config(device)
        if device.calibrated_signal and device.calibrated_signal.get('automatic'):
            # Calibration already qualifies this visitor. Keep a waiting place
            # through the same edge buffer used by an admitted visitor.
            threshold = config['entry_dbm'] - (config['exit_margin_db'] if device.ready_since is not None else 0)
            return device.smooth >= threshold
        return min(device.smooth, device.raw) >= config['entry_dbm']

    @staticmethod
    def _name(name):
        if name is None:
            return "Unnamed device"
        if not isinstance(name, str):
            raise ValueError("Use a text Bluetooth name.")
        name = " ".join(name.split())
        name = "".join(c for c in name if not unicodedata.category(c).startswith("C"))
        return _ADDRESS.sub("[address]", name)[:60] or "Unnamed device"

    def observe(self, id, name, rssi, now, connectable=False, calibrated_signal=None):
        if not isinstance(id, str) or _ID.fullmatch(id) is None:
            raise ValueError("Use a valid session-local device identifier.")
        name = self._name(name)
        rssi = _number(rssi, -127, -1, "Use a valid Bluetooth signal reading between −127 and −1 dBm.")
        now = self._time(now)
        calibrated_signal = self._calibrated_signal(calibrated_signal)
        if type(connectable) is not bool:
            raise ValueError("Connectable must be true or false.")
        self._now = now
        device = self._devices.get(id)
        if device is None:
            if len(self._devices) >= MAX_RECORDS:
                # A caller may provide a new observation before its next worker
                # tick. Expired admissions must not monopolize the registry.
                self.tick(now)
            if len(self._devices) >= MAX_RECORDS:
                possible = [d for d in self._devices.values()
                            if not (d.admitted or d.pinned or d.ignored)]
                self._capacity_dropped += 1
                if not possible:
                    return
                victim = min(possible, key=lambda d: (self._fresh(d, now), d.smooth, d.last_seen, d.order))
                # Keep better fresh evidence when the registry is already full.
                if self._fresh(victim, now) and victim.smooth >= rssi:
                    return
                self._remove(victim.id)
            self._sequence += 1
            device = _Device(id, _label(self._sequence), name,
                             int.from_bytes(hashlib.blake2s(id.encode(), digest_size=4).digest(), "big"),
                             self._sequence, now, rssi, rssi)
            self._devices[id] = device
        else:
            self._expire_membership(device, now)
        if not self._fresh(device, now):
            # A returning stream must not join old and new readings into a trend
            # or an entry dwell. A manually released identity remains held out.
            device.samples.clear()
            device.median_values.clear()
            device.last_processed = None
            device.smooth = rssi
            self._clear_entry(device)
        device.name, device.raw, device.last_seen = name, rssi, now
        device.calibrated_signal = calibrated_signal
        device.connectable = connectable
        if device.last_processed is not None and now - device.last_processed < SAMPLE_GAP - 1e-9:
            return
        dt = SAMPLE_GAP if device.last_processed is None else now - device.last_processed
        device.last_processed = now
        device.median_values.append(rssi)
        clean = device.median_values[0] if len(device.median_values) == 2 else median(device.median_values)
        tau = 0.15 if abs(clean - device.smooth) >= 5 else 0.45
        if calibrated_signal is None:
            device.smooth += (1 - math.exp(-dt / tau)) * (clean - device.smooth)
        else:
            # The Wi-Fi adapter already filters actual reception observations.
            # Do not add the Bluetooth filter's lag or manufacture dBm values.
            device.smooth = calibrated_signal["filtered_dbm"]
        device.samples.append((now, rssi))
        self._trim(device, now)
        row = (now, rssi, device.smooth)
        if not device.history or now - device.history[-1][0] >= 0.25:
            device.history.append(row)
        self._observe_membership(device, now)

    def _trim(self, device, now):
        while device.samples and now - device.samples[0][0] > STATS_SECONDS:
            device.samples.popleft()
        while device.history and now - device.history[0][0] > HISTORY_SECONDS:
            device.history.popleft()

    def _observe_membership(self, device, now):
        config = self._device_config(device)
        exit_level = config["entry_dbm"] - config["exit_margin_db"]
        if device.holdoff and device.smooth < exit_level:
            device.holdoff = False
            self._clear_entry(device)
        if device.ignored or device.holdoff:
            self._clear_entry(device)
            return
        if device.admitted:
            if device.smooth >= exit_level:
                device.below_since = None
            elif device.below_since is None:
                device.below_since = now
            return
        if not self._entry_signal_ok(device):
            self._clear_entry(device)
            return
        if device.above_since is None:
            device.above_since = now
        if device.above_last != now:
            device.above_count += 1
            device.above_last = now
        # Waiting in tick() alone is not new evidence of sustained signal.
        required_count = 1 if device.calibrated_signal and device.calibrated_signal.get('automatic') else 2
        if device.above_count >= required_count and now - device.above_since >= config["entry_dwell_s"]:
            if device.ready_since is None:
                device.ready_since = now
            self._admit_waiting(now)

    def _reserve_tracks(self, now):
        for device in self._devices.values():
            if device.admitted or device.track is None:
                continue
            expired = (device.ready_since is None and device.reserved_since is not None
                       and now - device.reserved_since >= RESERVATION_SECONDS)
            if (device.ignored or device.holdoff or not self._fresh(device, now)
                    or (device.calibrated_signal is not None and device.ready_since is None)
                    or device.smooth < self._device_config(device)["entry_dbm"] - APPROACH_MARGIN_DB - 2
                    or expired):
                device.track = device.reserved_since = None
                device.reserve_after = now + 2 if expired else now
        occupied = {d.track for d in self._devices.values() if d.track is not None}
        free = [track for track in range(1 if self.track_one_reserved else 0, self.track_limit) if track not in occupied]
        visible = set(self._candidates)
        approaching = sorted((d for d in self._devices.values()
                              if d.track is None and not d.admitted and not d.ignored and not d.holdoff
                              and self._fresh(d, now) and now >= d.reserve_after
                              and (d.ready_since is not None or d.id in visible)
                              # Wi-Fi gets a track only after actual entry dwell;
                              # merely approaching/being associated never reserves one.
                              and (d.calibrated_signal is None or d.ready_since is not None)
                              and (self._entry_signal_ok(d) if d.calibrated_signal else
                                   min(d.smooth, d.raw) >= self._device_config(d)["entry_dbm"] - APPROACH_MARGIN_DB)),
                             key=lambda d: (0, d.ready_since, d.order) if d.ready_since is not None
                             else (1, -self._rank(d, now), d.order))
        for track, device in zip(free, approaching):
            device.track = track
            device.reserved_since = now


    def _admit_waiting(self, now):
        self._reserve_tracks(now)
        waiting = sorted((d for d in self._devices.values()
                          if not d.admitted and d.track is not None and not d.ignored and not d.holdoff
                          and d.ready_since is not None and self._fresh(d, now)
                          and self._entry_signal_ok(d)),
                         key=lambda d: (d.ready_since, d.order))
        for device in waiting:
            self._entry_sequence += 1
            device.entry_serial = self._entry_sequence
            device.admitted = True
            device.reserved_since = None
            device.below_since = None
            self._clear_entry(device)

    def _release(self, device, holdoff=False):
        device.admitted = False
        device.track = None
        device.reserved_since = None
        device.below_since = None
        device.holdoff = holdoff
        self._clear_entry(device)

    def _remove(self, id):
        self._devices.pop(id, None)
        if id in self._candidates:
            self._candidates.remove(id)
        self._candidate_since.pop(id, None)

    def _expire_membership(self, device, now):
        config = self._device_config(device)
        if not device.admitted or config["release_mode"] != "automatic":
            return
        since = self._release_since(device, now, config)
        if since is not None and now - since >= config["release_s"]:
            self._release(device)

    def _release_since(self, device, now, config):
        since = device.below_since
        stale_at = device.last_seen + config["stale_s"]
        if now >= stale_at:
            since = stale_at if since is None else min(since, stale_at)
        if since is not None and device.calibrated_signal is not None:
            since = max(since, device.release_resumed_at)
        return since

    def tick(self, now):
        now = self._time(now)
        self._now = now
        for device in list(self._devices.values()):
            self._trim(device, now)
            if not self._fresh(device, now):
                self._clear_entry(device)
            self._expire_membership(device, now)
            if not (device.admitted or device.pinned or device.ignored):
                if now - device.last_seen > max(60, self._config["stale_s"] + self._config["release_s"]):
                    self._remove(device.id)
        self._refresh_candidates(now)
        self._admit_waiting(now)
        self._refresh_candidates(now)

    @staticmethod
    def _stats(device):
        samples = device.samples
        if len(samples) < 2:
            return 0.0, 0.0
        mean = sum(value for _, value in samples) / len(samples)
        variation = math.sqrt(sum((value - mean) ** 2 for _, value in samples) / len(samples))
        relative = [(time - samples[0][0], value) for time, value in samples]
        average_t = sum(time for time, _ in relative) / len(relative)
        variance_t = sum((time - average_t) ** 2 for time, _ in relative)
        trend = 0.0
        if relative[-1][0] >= 0.1 and variance_t > 0:
            trend = sum((time - average_t) * (value - mean) for time, value in relative) / variance_t
        return trend, variation

    def _rank(self, device, now):
        trend, _ = self._stats(device)
        # A modest trend bonus must not overwhelm received strength; age matters
        # even while two candidates both meet the freshness cutoff.
        return device.smooth + min(4.0, max(0.0, trend) * 0.35) - min(8.0, now - device.last_seen)

    def _refresh_candidates(self, now):
        eligible = {d.id: d for d in self._devices.values()
                    if not (d.admitted or d.pinned or d.ignored)
                    and self._fresh(d, now) and d.smooth >= self._device_config(d)["candidate_floor_dbm"]}
        limit = self._config["candidate_limit"]
        reserved = [id for id in self._candidates if id in eligible and eligible[id].track is not None]
        held = (reserved + [id for id in self._candidates if id in eligible and id not in reserved])[:limit]
        # A device's rank is unchanged throughout this refresh. Compute it once:
        # crowded input must not repeatedly regress the held devices' histories
        # for every outside candidate considered below.
        ranks = {id: self._rank(device, now) for id, device in eligible.items()} if limit else {}
        ranked = sorted(ranks, key=lambda id: (-ranks[id], eligible[id].order))
        for id in ranked:
            if id in held:
                continue
            if len(held) < limit:
                held.append(id)
                self._candidate_since[id] = now
            elif held:
                replaceable = [old for old in held if eligible[old].track is None and now - self._candidate_since.get(old, now) >= CANDIDATE_TENURE]
                if not replaceable:
                    continue
                old = min(replaceable, key=lambda key: (ranks[key], -eligible[key].order))
                if ranks[id] > ranks[old] + CANDIDATE_MARGIN:
                    held[held.index(old)] = id
                    self._candidate_since[id] = now
        self._candidates = held
        self._candidate_since = {id: self._candidate_since.get(id, now) for id in held}


    def _summary(self, device, now):
        config = self._device_config(device)
        fresh = self._fresh(device, now)
        strength = (device.calibrated_signal["closeness"] if device.calibrated_signal else
                    max(0.0, min(1.0, (device.smooth - config["weak_dbm"]) /
                                 (config["strong_dbm"] - config["weak_dbm"]))))
        trend, variation = self._stats(device)
        source = {"strength": strength, "trend": max(0.0, min(1.0, 0.5 + trend / 24)),
                  "variation": min(1.0, variation / 12)}[device.mapping["source"]]
        if device.mapping["invert"]:
            source = 1 - source
        if device.mapping["curve"] == "smooth":
            source = source * source * (3 - 2 * source)
        elif device.mapping["curve"] == "steps":
            source = math.floor(source * 4 + 0.5) / 4
        value = source if fresh and device.admitted and not (device.muted or device.ignored) else 0.0
        # Admission progress uses confirmed observation span, never a percentage
        # invented from RSSI or time spent repainting the interface.
        entry_progress = 1.0 if device.admitted else 0.0
        if not device.admitted and fresh and not (device.ignored or device.holdoff):
            if device.ready_since is not None:
                entry_progress = 1.0
            elif device.above_count >= 2 and device.above_since is not None and device.above_last is not None:
                dwell = config["entry_dwell_s"]
                entry_progress = min(1.0, max(0.0, (device.above_last - device.above_since) / dwell)) if dwell > 0 else 1.0
        waiting_for_slot = self._waiting_for_slot(device, fresh)
        release_remaining = None
        if device.admitted and config["release_mode"] == "automatic":
            since = self._release_since(device, now, config)
            if since is not None:
                release_remaining = max(0.0, config["release_s"] - (now - since))
        return {
            "id": device.id, "label": device.label, "name": device.name,
            "primary": device.id == self.track_one_id,
            "raw_dbm": device.raw, "smoothed_dbm": device.smooth, "strength": strength,
            "trend_db_s": trend, "variation_db": variation, "age_s": now - device.last_seen,
            "fresh": fresh, "admitted": device.admitted, "candidate": device.id in self._candidates,
            "track": device.track, "reserved": device.track is not None and not device.admitted, "waiting": device.ready_since is not None and not device.admitted,
            "pinned": device.pinned, "muted": device.muted, "ignored": device.ignored,
            "connectable": device.connectable, "shape_seed": device.shape_seed,
            "entry_serial": device.entry_serial, "mapping": dict(device.mapping), "value": value,
            "entry_progress": entry_progress, "waiting_for_slot": waiting_for_slot,
            "release_remaining_s": release_remaining,
            **({"closeness": strength, "signal_config": {
                **config, "entry_dbm": device.calibrated_signal["boundary_dbm"]}}
               if device.calibrated_signal else {}),
        }

    def forget(self, identifier):
        """Drop invalidated source calibration without affecting other phones."""
        self._remove(identifier)

    @staticmethod
    def _waiting_for_slot(device, fresh):
        return (not device.admitted and device.ready_since is not None and device.track is None
                and fresh and not (device.ignored or device.holdoff))

    def track_membership(self, identifier, now):
        # The caller has just taken a snapshot at this same observation time.
        device = self._devices.get(identifier)
        if device is None:
            return None, False
        return (device.track if device.admitted else None,
                self._waiting_for_slot(device, self._fresh(device, now)))

    def occupied_tracks(self):
        return sum(device.track is not None for device in self._devices.values())

    def snapshot(self, now, include_all=False):
        if type(include_all) is not bool:
            raise ValueError("Choose whether to include the full scanner list.")
        self.tick(now)
        shown = [d for d in self._devices.values() if not d.ignored and (d.admitted or d.pinned)]
        shown.sort(key=lambda d: (0, d.pin_serial) if d.pinned else (1, d.entry_serial))
        shown += [self._devices[id] for id in self._candidates]
        counts = {
            "observed": len(self._devices),
            "admitted": sum(d.admitted for d in self._devices.values()),
            "candidates": len(self._candidates), "hidden": len(self._devices) - len(shown),
            "capacity_dropped": self._capacity_dropped,
        }
        devices = sorted(self._devices.values(), key=lambda d: d.order) if include_all else shown
        return {"config": self.config, "devices": [self._summary(d, now) for d in devices], "counts": counts}

    def detail(self, id, now):
        if not isinstance(id, str) or id not in self._devices:
            raise ValueError("Choose a device from this listening session.")
        self.tick(now)
        device = self._devices.get(id)
        if device is None:
            raise ValueError("That device has expired from this listening session.")
        return {**self._summary(device, now), "history": [
            {"time": time, "raw_dbm": raw, "smoothed_dbm": smooth}
            for time, raw, smooth in device.history]}
