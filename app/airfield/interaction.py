"""Installation mapping, downstream of (and separate from) activity inference.

No training, confidence recalibration or inferred application contents live here.
The short traffic envelope is received Internet packet metadata, not RF power.
"""
from copy import deepcopy
import math
from .activity_quiet import WhatsAppQuiet

ACTIVITY_MAP = {
    'vpn': 'piano',
    'spotify': 'bows',
    'instagram_scroll': 'drums', 'video_playback': 'dub',
    'voice_call': 'bass', 'video_call': 'string', 'webpage_load': 'piano',
    'photo_send': 'direct', 'video_send': 'direct',
    'voice_note_send': 'string', 'text_send': 'piano',
}


def distance_profile(graph):
    graph = deepcopy(graph)
    studio = graph['studio']
    studio.update(interaction_mode='distance-led', activity_voice=False, network_bursts=True,
                  movement_expression=True, horizontal_centered=False, horizontal_near_only=True,
                  assignments=['auto'] * 5, piano_style='genie')
    nodes = {n['id']: n['params'] for n in graph['nodes']}
    for name in ('string', 'bass', 'dub', 'drums', 'beat'):
        nodes[name]['movement_mode'] = 'distance'
    nodes['bass']['pitch_range'] = 7
    nodes['direct'].update(continuous=True, pitch_source='closeness',
                           expression_source='fixed', motion_source='closeness')
    nodes['rhythm'].update(mode='fixed', division='4n', close_build=False,
                           change_hits=False, travel_notes=False)
    nodes['genie'].update(pitch_span=3, chord_amount=0, intensity=0, motion_harmony='standard')
    nodes['orbits'].update(distance_mode='pitch', distance_pacing='steady', pitch_steps=5)
    nodes['drums'].update(style='techno', distance_amount=1, auto_sound=True, level_mode='movement')
    # Keep the selected timbres, envelopes, scale and tempo; these are mapping edits.
    for controls in studio['macros'].values():
        controls.pop('energy', None)
    return graph


class ActivityRoutes:
    """Small stable selection latch; repeated polling is not fresh evidence."""
    def __init__(self):
        self.slots = {}

    def update(self, state, now, graph=None):
        if graph is None:
            graph = state['graph']['graph']
        studio = graph.get('studio', {})
        enabled = studio.get('interaction_mode') == 'distance-led'
        mapping = studio.get('activity_map', ACTIVITY_MAP)
        # Reuse the visitor's chosen instruments without claiming a particular
        # screen action. The shared selector has already confirmed these services.
        mapping = {**mapping, 'instagram': mapping.get('instagram_scroll', 'drums'),
                   'google_maps': mapping.get('webpage_load', 'piano'),
                   'whatsapp': mapping.get('text_send', 'piano'),
                   'spotify': mapping.get('spotify', 'bows'), 'neutral': 'neutral'}
        rows = {r['track']: r for r in state['graph']['tracks']}
        phones = {p['id']:p for p in state.get('wifi', {}).get('phones', [])}
        devices = {d['track'] + 1: d for d in state.get('devices', [])
                   if d.get('admitted') and type(d.get('track')) is int}
        result = []
        for track, assignment in enumerate(studio.get('assignments', []), 1):
            row, device = rows.get(track, {}), devices.get(track, {})
            wifi = device.get('wifi', {})
            activity = wifi.get('activity') or row.get('activity') or {}
            identity = (device.get('id'), row.get('generation'), wifi.get('association_epoch'), state['graph'].get('session'))
            old = self.slots.get(track)
            if not old or old['identity'] != identity:
                old = dict(identity=identity, label='unknown', candidate=None, since=None, stamp=None,
                           quiet=WhatsAppQuiet())
                self.slots[track] = old
            node = next((n for n in graph.get('nodes', []) if n['id'] == f'track-{track}'), {})
            valid = bool(enabled and device and row.get('fresh') and state.get('running')
                         and not state.get('connection_lost') and not state['output'].get('panic')
                         and state.get('source', {}).get('state') != 'error'
                         and not device.get('muted') and not node.get('params', {}).get('muted')
                         and wifi.get('associated', True))
            age = activity.get('age_s')
            classification_fresh = age is None or (type(age) in (int, float) and math.isfinite(age) and 0 <= age <= 2)
            label = activity.get('label', 'unknown') if valid and classification_fresh else 'unknown'
            if label not in mapping: label = 'unknown'
            # Cursor polls omit bins on the device copy. Use the latest completed
            # bin supplied for routing, independently of what the browser already has.
            evidence = phones.get(device.get('id'), wifi).get('phone_activity')
            quiet = old['quiet'].update(evidence, label)
            if quiet is not None:label=quiet['selected']
            stamp = activity.get('input_end', activity.get('at'))
            new_evidence = type(stamp) in (int, float) and math.isfinite(stamp) and (old['stamp'] is None or stamp > old['stamp'])
            if activity.get('shared'):
                old.update(label=label, candidate=None, since=None)
            elif label == 'unknown':
                old.update(label='unknown', candidate=None, since=None)
            elif new_evidence:
                if label != old['candidate']:
                    old.update(candidate=label, since=stamp)
                # Source-window time supplies the stability interval. Cached
                # HTTP polls and older/out-of-order results cannot promote it.
                event = bool(activity.get('action_event') and label == activity.get('event_label'))
                if event or stamp-old['since'] >= .6:
                    old['label'] = label
            if new_evidence: old['stamp'] = stamp
            traffic = wifi.get('traffic', {})
            raw = traffic.get('burst_bytes', 0)
            raw = max(0., raw) if type(raw) in (int, float) and math.isfinite(raw) else 0
            burst = min(1., math.log1p(max(0., raw)/256)/math.log1p(65536/256)) if valid and studio.get('network_bursts') else 0.
            instrument = mapping.get(old['label'], 'neutral') if assignment == 'auto' and enabled else assignment
            result.append(dict(track=track, instrument=instrument, label=old['label'],
                               inactivity=quiet if quiet is not None else (wifi.get('phone_activity') or {}).get('inactivity'),
                               experimental=True, reason=(quiet['reason'] if quiet is not None else activity.get('reason', 'No activity classification available')) if classification_fresh else 'Waiting for fresh activity classification',
                               network_burst=burst, traffic_bytes=raw, valid=valid,
                               automatic=assignment == 'auto'))
        return {'enabled': enabled, 'routes': result}
