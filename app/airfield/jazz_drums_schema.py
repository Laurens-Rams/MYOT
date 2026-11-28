"""Independent native Jazz/Funk drums; no Techno preset dependencies."""

def catalog(number, port):
    return {'title': 'Jazz drums', 'fixed': True,
            'inputs': {'track': port('track', multiple=True)}, 'outputs': {}, 'params': {
                'enabled': {'type': 'boolean', 'default': True},
                'style': {'type': 'enum', 'default': 'jazz', 'options': ['jazz', 'funk']},
                'swing': number(.85, 0, 1), 'variation': number(.7, 0, 1),
                'packet_amount': number(.75, 0, 1),
                'kick_response': number(.8, 0, 1),
                'release_s': {**number(.25, .08, 1), 'unit': ' s'},
                'build_s': {**number(8, 2, 24), 'unit': ' s'},
                'reset_s': {**number(2, .5, 8), 'unit': ' s'},
                'volume': number(.85, 0, 2), 'kick_level': number(1, 0, 1.5),
                'snare_level': number(.9, 0, 1.5), 'cymbal_level': number(.72, 0, 1.5),
                'tom_level': number(.85, 0, 1.5), 'length': number(.4, 0, 1),
                'distance_filter': number(.35, 0, 1)}}

STYLE = {'style', 'swing', 'variation', 'packet_amount', 'kick_response', 'release_s', 'build_s', 'reset_s'}
