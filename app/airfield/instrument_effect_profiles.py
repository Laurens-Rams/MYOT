"""Shared profile addresses for graph controls, MIDI and the native rack builder.

Add a registered instrument's profile to the JSON asset, then rebuild the added
native output racks. Existing selector addresses must remain stable.
"""
import json
from pathlib import Path
import re

REGISTRY_PATH = Path(__file__).resolve().parents[1] / 'web' / 'instrument-effect-profiles.json'


def parse_registry(data):
    if not isinstance(data, dict) or type(data.get('version')) is not int or data['version'] != 1 or not isinstance(data.get('profiles'), list):
        raise ValueError('Invalid instrument effect registry.')
    profiles, instruments, selectors = {}, {}, set()
    for entry in data['profiles']:
        if not isinstance(entry, dict):
            raise ValueError('Invalid instrument effect profile.')
        for key in ('id', 'instrument'):
            if not isinstance(entry.get(key), str) or not re.fullmatch(r'[a-z][a-z0-9_]*', entry[key]):
                raise ValueError('Invalid instrument effect identifier.')
        if any(not isinstance(entry.get(key), str) or not entry[key].strip()
               for key in ('label', 'instrument_label', 'recipe')):
            raise ValueError('Instrument effect labels and recipe are required.')
        selector = entry.get('selector')
        if type(selector) is not int or not 0 <= selector <= 127 or selector in selectors or entry['id'] in profiles:
            raise ValueError('Instrument effect IDs and MIDI selectors must be unique.')
        peers = instruments.setdefault(entry['instrument'], [])
        if peers and profiles[peers[0]]['instrument_label'] != entry['instrument_label']:
            raise ValueError('Instrument effect labels must agree for one instrument.')
        profiles[entry['id']] = dict(entry)
        peers.append(entry['id'])
        selectors.add(selector)
    if not profiles:
        raise ValueError('At least one instrument effect profile is required.')
    return profiles, {name: tuple(ids) for name, ids in instruments.items()}


PROFILE_REGISTRY, INSTRUMENT_PROFILES = parse_registry(json.loads(REGISTRY_PATH.read_text()))
PROFILE_SELECTORS = {name: entry['selector'] for name, entry in PROFILE_REGISTRY.items()}
INSTRUMENT_LABELS = {name: PROFILE_REGISTRY[ids[0]]['instrument_label'] for name, ids in INSTRUMENT_PROFILES.items()}


def selector_zones(profiles=PROFILE_REGISTRY):
    """Nearest-address chain zones cover 0–127 exactly, with no crossfades."""
    ordered = sorted(profiles.items(), key=lambda item: item[1]['selector'])
    return {name: (0 if i == 0 else (ordered[i-1][1]['selector'] + entry['selector']) // 2 + 1,
                   127 if i == len(ordered)-1 else (entry['selector'] + ordered[i+1][1]['selector']) // 2)
            for i, (name, entry) in enumerate(ordered)}


PROFILE_ZONES = selector_zones()
