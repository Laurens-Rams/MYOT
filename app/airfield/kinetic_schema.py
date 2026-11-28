"""Original Kinetic lab material; traffic timing is independent of app guesses."""
def catalog(number, port):
    enum = lambda default, options: dict(type='enum', default=default, options=options)
    params = {
        'enabled': dict(type='boolean', default=True),
        'input': enum('traffic', ['traffic', 'test_only']),
        'volume': number(.65, 0, 1), 'echo': number(.45, 0, .55),
        'echo_time': {**number(.13, .06, .65), 'unit':' s'},
        'tuned': dict(type='boolean', default=True),
        'root': {**number(60, 24, 72), 'type':'integer'},
        'scale': enum('pentatonic', ['minor','dorian','pentatonic','major']),
        'distance_amount': number(1, 0, 1),
        'min_bytes': {**number(64, 1, 4096), 'type':'integer', 'unit':' bytes'},
        'reference_bytes': {**number(12000, 256, 100000), 'type':'integer', 'unit':' bytes'},
        'spacing_ms': {**number(70, 25, 250), 'type':'integer', 'unit':' ms'},
        'reset_ms': {**number(350, 150, 2000), 'type':'integer', 'unit':' ms'},
        'detail': number(.45, 0, 1), 'dynamics': number(.55, 0, 1),
    }
    for part, values in {
        'rubber':(.74,.02,.179,.13), 'motor':(.36,1,.093,.03),
        'actuator':(1,1,.333,1), 'switch':(.81,.97,.402,.7),
    }.items():
        for key, value in zip(('level','hard','decay','colour'),values):
            params[part+'_'+key] = number(value, .008 if key=='decay' else 0, 1.2 if key=='decay' else 1)
            if key=='decay': params[part+'_'+key]['unit']=' s'
    params['rubber_bend'] = {**number(11,0,24), 'unit':' st'}
    return dict(title='Kinetic bursts', fixed=True, inputs={'track':port('track',multiple=True)}, outputs={},params=params)
