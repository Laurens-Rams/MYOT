"""Validate instrument settings and derive browser audio routes."""
from copy import deepcopy
import math
from .interaction import ACTIVITY_MAP, distance_profile
from .traffic_kit import defaults as kit_defaults, validate as validate_kit

INSTRUMENTS = ('piano', 'direct', 'orbits', 'drums', 'string', 'bass', 'dub', 'beat', 'bursts', 'synth', 'chords', 'reeds', 'bows', 'stringbass', 'guitar', 'kinetic', 'narrator', 'jazzdrums')
ASSIGNMENTS = ('auto', 'none', 'neutral', *INSTRUMENTS)
METHODS = ('genie', 'jazz_solo', 'jazz_duet', 'movement', 'harmonic')
VOLUME_MAX = {'piano': 2, 'guitar': 2, 'drums': 1.2, 'jazzdrums': 2}


def defaults(graph):
    nodes = {n['id']: n['params'] for n in graph['nodes']}
    generator = next((e['source'] for e in graph['edges'] if e['target'] == 'piano'), 'genie')
    assignments = []
    for i in range(1, 6):
        targets = {e['target'] for e in graph['edges'] if e['source'] == f'track-{i}' and e['targetPort'] == 'track'}
        assignments.append('jazzdrums' if 'jazzdrums' in targets else 'narrator' if 'narrator' in targets else 'kinetic' if 'kinetic' in targets else 'guitar' if 'guitar' in targets else 'stringbass' if 'stringbass' in targets else 'bows' if 'bows' in targets else 'reeds' if 'reeds' in targets else 'synth' if 'synth' in targets else 'chords' if 'chords' in targets else 'bursts' if 'bursts' in targets else 'dub' if 'dub' in targets else 'beat' if 'beat' in targets else 'bass' if 'bass' in targets else 'string' if 'string' in targets else 'drums' if 'drums' in targets else 'direct' if 'direct' in targets else 'piano' if generator in targets else 'orbits' if 'orbits' in targets else 'auto')
    return {'version': 1, 'assignments': assignments, 'piano_style': 'genie' if generator != 'jazz' else 'jazz_duet' if any(e['target'] == 'blues' and e['targetPort'] == 'track' for e in graph['edges']) else 'jazz_solo',
            'shared': {'bpm': nodes['rhythm']['bpm'], 'root': nodes['genie']['root'], 'scale': nodes['genie']['scale']},
            'interaction_mode': 'legacy', 'activity_map': deepcopy(ACTIVITY_MAP), 'activity_voice': False, 'network_bursts': True,
            'traffic_playing': False, 'traffic_drum_levels': False, 'traffic_drum_response': 'build', 'traffic_burst_beats': 1, 'traffic_kit': kit_defaults(), 'movement_expression': False, 'horizontal_centered': False, 'horizontal_near_only': False, 'drum_distance_tempo': False, 'drum_tempo_far': 120, 'drum_tempo_close': 180,
            'overrides': [None] * 5, 'macros': {name: {} for name in INSTRUMENTS}}


def validate(value):
    from .graph import PIANO_SCALES
    value = deepcopy(value)
    if isinstance(value, dict) and isinstance(value.get('macros'), dict):
        names = set(value['macros'])
        if {'piano', 'direct', 'orbits'} <= names <= set(INSTRUMENTS):
            for name in ('drums', 'string', 'bass', 'dub', 'beat', 'bursts', 'synth', 'chords', 'reeds', 'bows', 'stringbass', 'guitar', 'kinetic', 'narrator', 'jazzdrums'): value['macros'].setdefault(name, {})
    if isinstance(value, dict):
        # Old setups may still name Shake drums. Use the existing Groove drum
        # settings rather than copying the retired instrument's zero mix over them.
        if isinstance(value.get('assignments'), list):
            value['assignments'] = ['drums' if x == 'beat' else x for x in value['assignments']]
        if isinstance(value.get('activity_map'), dict):
            value['activity_map'] = {k: 'drums' if v == 'beat' else v for k, v in value['activity_map'].items()}
            value['activity_map'].setdefault('spotify', ACTIVITY_MAP['spotify'])
            value['activity_map'].setdefault('vpn', ACTIVITY_MAP['vpn'])
        value.setdefault('interaction_mode', 'legacy')
        value.setdefault('activity_map', deepcopy(ACTIVITY_MAP))
        value.setdefault('activity_voice', False)
        value.setdefault('network_bursts', True)
        value.setdefault('traffic_playing', False)
        value.setdefault('traffic_drum_levels', False)
        value.setdefault('traffic_drum_response', 'build')
        value.setdefault('traffic_burst_beats', 1)
        value.setdefault('traffic_kit', kit_defaults())
        value.setdefault('movement_expression', False)
        value.setdefault('horizontal_centered', False)
        value.setdefault('horizontal_near_only', False)
        value.setdefault('drum_distance_tempo', False)
        value.setdefault('drum_tempo_far', 120)
        value.setdefault('drum_tempo_close', 180)
    expected = {'version', 'assignments', 'piano_style', 'shared', 'overrides', 'macros', 'interaction_mode', 'activity_map', 'activity_voice', 'network_bursts', 'traffic_playing', 'traffic_drum_levels', 'traffic_drum_response', 'traffic_burst_beats', 'traffic_kit', 'movement_expression', 'horizontal_centered', 'horizontal_near_only', 'drum_distance_tempo', 'drum_tempo_far', 'drum_tempo_close'}
    if not isinstance(value, dict) or set(value) != expected or type(value['version']) is not int or value['version'] != 1:
        raise ValueError('Invalid instrument workspace.')
    if value['interaction_mode'] not in ('legacy', 'distance-led'):
        raise ValueError('Choose Distance-led or Previous interaction.')
    if any(type(value[key]) is not bool for key in ('activity_voice', 'network_bursts', 'traffic_playing', 'traffic_drum_levels', 'movement_expression', 'horizontal_centered', 'horizontal_near_only', 'drum_distance_tempo')):
        raise ValueError('Choose whether movement, centring and traffic modulation are enabled.')
    for key in ('drum_tempo_far', 'drum_tempo_close'):
        if type(value[key]) not in (int, float) or not math.isfinite(value[key]) or not 20 <= value[key] <= 200:
            raise ValueError('Far and close tempos must be 20–200 BPM.')
    if value['traffic_drum_response'] not in ('build', 'burst', 'sustain', 'direct', 'combined'):
        raise ValueError('Choose combined beat, gradual bursts, traffic-only hits or a previous response.')
    if type(value['traffic_burst_beats']) is not int or value['traffic_burst_beats'] not in (1, 2):
        raise ValueError('Choose a one-beat or two-beat burst response.')
    value['traffic_kit'] = validate_kit(value['traffic_kit'])
    if not isinstance(value['activity_map'], dict) or set(value['activity_map']) != set(ACTIVITY_MAP) or any(v not in (*INSTRUMENTS, 'neutral', 'none') for v in value['activity_map'].values()):
        raise ValueError('Map the supported activity labels to an instrument, Neutral or Silent.')
    if not isinstance(value['assignments'], list) or len(value['assignments']) != 5 or any(not isinstance(x, str) or x not in ASSIGNMENTS for x in value['assignments']):
        raise ValueError('Choose one instrument or Auto for each of five phones.')
    if not isinstance(value['piano_style'], str) or value['piano_style'] not in METHODS:
        raise ValueError('Choose a Piano playing style.')
    def musical(settings):
        if not isinstance(settings, dict) or set(settings) != {'bpm', 'root', 'scale'}:
            raise ValueError('Include tempo, root and scale.')
        if type(settings['bpm']) not in (int, float) or not math.isfinite(settings['bpm']) or not 20 <= settings['bpm'] <= 200:
            raise ValueError('Tempo must be 20–200 BPM.')
        if type(settings['root']) is not int or not 0 <= settings['root'] <= 11 or not isinstance(settings['scale'], str) or settings['scale'] not in PIANO_SCALES:
            raise ValueError('Choose a musical key and scale.')
    musical(value['shared'])
    if not isinstance(value['overrides'], list) or len(value['overrides']) != 5:
        raise ValueError('Keep five optional phone overrides.')
    for override in value['overrides']:
        if override is not None: musical(override)
    if not isinstance(value['macros'], dict) or set(value['macros']) != set(INSTRUMENTS):
        raise ValueError('Invalid instrument controls.')
    for instrument, controls in value['macros'].items():
        if not isinstance(controls, dict) or set(controls) - {'energy', 'length', 'volume'}:
            raise ValueError('Unknown quick control.')
        if any(type(v) not in (int, float) or not math.isfinite(v) or not 0 <= v <= (VOLUME_MAX.get(instrument, 1) if k == 'volume' else 1) for k, v in controls.items()):
            raise ValueError('Quick control is outside its available range.')
    return deepcopy(value)


def ensure(graph):
    result = deepcopy(graph)
    if 'studio' not in result: result['studio'] = validate(defaults(result))
    else: result['studio'] = validate(result['studio'])
    return result


def route(graph):
    """Derive instrument routes from the saved playing style and assignments."""
    result = ensure(graph)
    studio = validate(result['studio'])
    result['studio'] = studio
    for node in result['nodes']:
        if node['id'] in INSTRUMENTS: node['params']['enabled'] = True
    generator = 'jazz' if studio['piano_style'] in ('jazz_solo', 'jazz_duet') else 'genie'
    result['edges'] = [e for e in result['edges'] if not (
        e['source'].startswith('track-') and e['target'] in ('genie', 'jazz', 'blues', 'direct', 'orbits', 'drums', 'string', 'bass', 'dub', 'beat', 'bursts', 'synth', 'chords', 'reeds', 'bows', 'stringbass', 'guitar', 'kinetic', 'narrator', 'jazzdrums') or
        e['target'] == 'piano' or e['source'] == 'rhythm' and e['target'] in ('genie', 'jazz') or
        e['source'] == 'jazz' and e['target'] == 'blues')]
    def edge(source, target, source_port='out', target_port='track'):
        result['edges'].append({'id': f'studio-{source}-{target}-{target_port}', 'source': source, 'sourcePort': source_port, 'target': target, 'targetPort': target_port})
    edge('rhythm', generator, 'clock', 'clock')
    edge(generator, 'piano', 'notes', 'notes')
    if studio['piano_style'] == 'jazz_duet': edge('jazz', 'blues', 'harmony', 'harmony')
    for i, instrument in enumerate(studio['assignments'], 1):
        if instrument in INSTRUMENTS:
            edge(f'track-{i}', generator if instrument == 'piano' else instrument)
            if instrument == 'piano' and studio['piano_style'] == 'jazz_duet': edge(f'track-{i}', 'blues')
    return result
