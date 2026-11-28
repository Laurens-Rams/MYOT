"""Saved traffic-only mapping; older setups retain the liked original engine."""
from copy import deepcopy
import math

VOICES = ('off', 'kick', 'snare', 'clap', 'hat', 'openhat', 'rim', 'lowtom', 'tom', 'bass')
DEFAULTS = dict(engine='legacy', timing='sixteenth', minimum=128, reference=24000, up_reference=8000, curve=.7,
                retrigger_ms=160, down_gain=1., up_gain=.8, kick_gain=1., snare_gain=.85,
                hat_gain=.65, tom_gain=.7, bass_gain=.18, tom_base=48, tom_span=12,
                tom_tail=.32, bass_tail=.28, down_map=['rim', 'tom', 'snare', 'kick'],
                up_map=['hat', 'tom', 'clap', 'openhat'])
RANGES = dict(minimum=(64,8192), reference=(1024,200000), up_reference=(1024,200000), curve=(.25,2), retrigger_ms=(50,500),
              down_gain=(0,1.5), up_gain=(0,1.5), kick_gain=(0,1.5), snare_gain=(0,1.5),
              hat_gain=(0,1.5), tom_gain=(0,1.5), bass_gain=(0,1), tom_base=(48,60),
              tom_span=(0,24), tom_tail=(.06,1.2), bass_tail=(.06,1))

COMBINED = dict(combined_build_s=12, combined_max_level=4, combined_accent_gain=.7, combined_pulse_gain=1.,
                combined_response='mapped', answer_fill_threshold=.65, answer_gap_beats=2.)
PROBABILITY = dict(probability_idle_beats=2, probability_idle_skip=.2, probability_variation=.35,
                   probability_hold_bars=2, probability_lock=False, probability_seed=1701,
                   probability_pulse_gain=1., probability_accent_gain=.85)
DROP = dict(intro_layer_auto=False,intro_layer_engine='vrac',intro_reveal_beats=12,intro_reveal_pitch=0.,intro_reveal_uncertainty=.7,intro_reveal_spacing=.5,intro_reveal_fragment=.58,intro_reveal_space=.18,intro_mode='layer', intro_layer_drumify=0., intro_layer_pitch=0., intro_pattern=[96,96,98,96,97,96,98,96], intro_repeat_start=4., intro_repeat_end=.25,
            intro_speed_start=.2, intro_speed_end=.85, intro_sample_start=0., intro_sample_end=.5,
            intro_sample_from=.15, intro_sample_until=.75, intro_pitch_start=1., intro_pitch_end=-2.,
            intro_morph_from=.2, intro_morph_until=.85, intro_beat_from=.12, intro_beat_until=.65,
            intro_velocity=90, intro_gate=.9)
INTRO = dict(intro_enabled=False, intro_beats=8, intro_gain=.55, intro_seed=1, intro_morph=True, intro_drumify_start=0., intro_drumify_end=1., intro_kick_focus=.85)
EXPRESSIVE = {'expressive_progression':'original','expressive_reference_gain':1.,'expressive_reference_width':1.,'expressive_reference_backing':.28,'expressive_reference_depth':.75,'expressive_palette':'colours','expressive_upper_step_s':2,'expressive_colour':.85,'expressive_contrast':.75,'expressive_build_s':7,'expressive_max_level':4,'expressive_minimum': 128, 'expressive_reference': 16000, 'expressive_up_reference': 6000, 'expressive_curve': 0.8, 'expressive_spacing_ms': 180, 'expressive_dense_spacing_ms': 320, 'expressive_presence': 0.75, 'expressive_accent_gain': 0.95, 'expressive_groove_gain': 1, 'expressive_bell_gain': 0.8, 'expressive_tom_gain': 0.72, 'expressive_hat_gain': 0.9, 'expressive_snare_gain': 0.85, 'expressive_tom_tail': 0.18, 'expressive_memory_s': 3, 'expressive_release': 'phrase'}
PACKET = dict(packet_arrangement='percussion', packet_foundation='packets', packet_pulse_hold_s=1.4, packet_pulse_gain=.9, packet_max_level=8,
              maps_family='evolve', maps_intensity=.65, maps_accents=.65, maps_variation=.6, maps_cues=True,
              packet_mode='grid', packet_palette='percussion', packet_minimum=128,
              packet_reference=16000, packet_up_reference=6000, packet_curve=1., packet_space_ms=75,
              packet_swing=.18, packet_detail=.65, packet_gain=.85, packet_width=.85,
              packet_down_map=['skin','wood','hollow','low'], packet_up_map=['tick','metal','wood','snare'])
PACKET_VOICES = ('off','low','skin','wood','snare','metal','tick','hollow')
DEFAULTS.update(PACKET)
RANGES.update(maps_intensity=(0,1),maps_accents=(0,1),maps_variation=(0,1),packet_pulse_hold_s=(.25,3), packet_pulse_gain=(0,1.2), packet_max_level=(1,8), packet_minimum=(16,8192), packet_reference=(256,200000), packet_up_reference=(256,200000),
              packet_curve=(.25,2), packet_space_ms=(50,300), packet_swing=(0,.45), packet_detail=(0,1),
              packet_gain=(0,1.2), packet_width=(0,1))
DEFAULTS.update(EXPRESSIVE)
DEFAULTS.update(COMBINED)
DEFAULTS.update(PROBABILITY)
VOICE_EFFECTS = dict(intro_fx_grain=0.,intro_fx_glitch=0.,intro_fx_warmth=0.,intro_fx_echo=0.,intro_fx_grain_ms=65,intro_fx_slice=.25)
VOICE_PATTERN = dict(intro_voice_style='search',intro_voice_phrases=1,intro_voice_build_bars=2,
                     intro_voice_end_bars=4,intro_voice_slice_s=.55,intro_voice_build_rate=.25,
                     intro_voice_steps=[1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0],intro_pitch_auto=False,intro_pitch_take=[])
INTRO.update(VOICE_PATTERN)
INTRO.update(VOICE_EFFECTS)
INTRO.update(DROP)
DEFAULTS.update(INTRO)
RANGES.update(combined_build_s=(4,24), combined_max_level=(2,4), combined_accent_gain=(0,1.5), combined_pulse_gain=(0,1.5))
RANGES.update(answer_fill_threshold=(.3,1), answer_gap_beats=(.5,4))
RANGES.update(probability_idle_skip=(0,.75), probability_variation=(0,1), probability_seed=(1,2147483647),
              probability_pulse_gain=(0,1.5), probability_accent_gain=(0,1.5))
RANGES.update(intro_voice_slice_s=(.15,1.5))
RANGES.update(intro_fx_grain=(0,1),intro_fx_glitch=(0,1),intro_fx_warmth=(0,1),intro_fx_echo=(0,1),intro_fx_grain_ms=(20,120))
RANGES.update(intro_reveal_pitch=(-12,12),intro_reveal_uncertainty=(0,1),intro_reveal_fragment=(0,1),intro_reveal_space=(0,.5))
RANGES.update(intro_layer_drumify=(0,1),intro_layer_pitch=(-12,12))
RANGES.update(intro_gain=(0,1), intro_seed=(1,2147483647), intro_drumify_start=(0,1), intro_drumify_end=(0,1), intro_kick_focus=(.5,1))

RANGES.update({k:(0,1) for k in ('intro_speed_start','intro_speed_end','intro_sample_start','intro_sample_end','intro_sample_from','intro_sample_until','intro_morph_from','intro_morph_until','intro_beat_from','intro_beat_until')})
RANGES.update(intro_repeat_start=(.125,8),intro_repeat_end=(.125,8),intro_pitch_start=(-12,12),intro_pitch_end=(-12,12),intro_velocity=(1,120),intro_gate=(.1,1))

RANGES.update({'expressive_reference_gain':(0,1.2),'expressive_reference_width':(0,1),'expressive_reference_backing':(0,.65),'expressive_reference_depth':(0,1),'expressive_build_s':(4,24),'expressive_max_level':(2,8),'expressive_upper_step_s':(1,6),'expressive_colour':(0,1),'expressive_contrast':(0,1),'expressive_accent_gain': (0, 1.5), 'expressive_groove_gain': (0, 1.5), 'expressive_bell_gain': (0, 1.5), 'expressive_tom_gain': (0, 1.5), 'expressive_hat_gain': (0, 1.5), 'expressive_snare_gain': (0, 1.5), 'expressive_minimum': (64, 8192), 'expressive_reference': (1024, 200000), 'expressive_up_reference': (1024, 200000), 'expressive_curve': (0.25, 2), 'expressive_spacing_ms': (140, 500), 'expressive_dense_spacing_ms': (180, 600), 'expressive_presence': (0, 1), 'expressive_tom_tail': (0.06, 0.3), 'expressive_memory_s': (1, 4)})

def defaults(): return deepcopy(DEFAULTS)

def validate(value):
    if isinstance(value,dict): value = {**COMBINED, **PROBABILITY, **INTRO, **EXPRESSIVE, **PACKET, **value}
    if not isinstance(value,dict) or set(value)!=set(DEFAULTS): raise ValueError('Invalid traffic kit settings.')
    if value['intro_voice_style'] not in ('search','dj'): raise ValueError('Choose a voice arrangement.')
    for key,choices in [('intro_voice_phrases',(1,2,3,4)),('intro_voice_build_bars',(1,2,4)),('intro_voice_end_bars',(1,2,4,8))]:
        if type(value[key]) is not int or value[key] not in choices: raise ValueError('Choose a voice length.')
    if type(value['intro_voice_build_rate']) not in (int,float) or value['intro_voice_build_rate'] not in (.25,.5,1): raise ValueError('Choose a voice build speed.')
    steps=value['intro_voice_steps']
    if not isinstance(steps,list) or len(steps)!=16 or any(type(v) is not int or v not in (0,1) for v in steps): raise ValueError('Choose sixteen voice steps.')
    if type(value['intro_pitch_auto']) is not bool: raise ValueError('Use on or off for recorded pitch.')
    take=value['intro_pitch_take']
    if not isinstance(take,list) or len(take)>4096: raise ValueError('Invalid pitch recording.')
    previous=-1
    for i,point in enumerate(take):
        if not isinstance(point,list) or len(point)!=2: raise ValueError('Invalid pitch point.')
        at,pitch=point
        if any(type(v) not in (int,float) or not math.isfinite(v) for v in point) or not 0<=at<=600 or not -12<=pitch<=12 or at<previous or i==0 and at!=0: raise ValueError('Invalid pitch timing or value.')
        previous=at
    if value['engine'] not in ('legacy','mapped') or value['timing'] not in ('arrival','sixteenth','eighth'): raise ValueError('Choose a traffic kit and timing.')
    if value['combined_response'] not in ('mapped','answers','fills','pocket','probability','responsive','arrival','expressive','packets'): raise ValueError('Choose a combined burst response.')
    for k,(lo,hi) in RANGES.items():
        v=value[k]
        if type(v) not in (float,int) or not math.isfinite(v) or not lo<=v<=hi: raise ValueError('Invalid traffic kit '+k)
    for k in ('expressive_max_level','expressive_minimum','expressive_reference','expressive_up_reference','expressive_spacing_ms','expressive_dense_spacing_ms','minimum','reference','up_reference','retrigger_ms','tom_base','tom_span','combined_max_level','probability_seed','intro_seed'):
        if type(value[k]) is not int: raise ValueError('Use a whole number for '+k)
    for k,choices in (('intro_reveal_beats',(8,12,16)),('probability_idle_beats',(2,4)),('probability_hold_bars',(1,2,4,8)),('intro_beats',(4,8,16))):
        if type(value[k]) is not int or value[k] not in choices: raise ValueError('Choose a valid interval for '+k)
    if type(value['probability_lock']) is not bool: raise ValueError('Use on or off for probability_lock.')
    if type(value['intro_enabled']) is not bool: raise ValueError('Use on or off for intro_enabled.')
    if type(value['intro_layer_auto']) is not bool: raise ValueError('Use on or off for automatic voice.')
    if value['intro_layer_engine'] not in ('vrac','string'): raise ValueError('Choose a voice layer.');
    if type(value['intro_fx_slice']) not in (int,float) or value['intro_fx_slice'] not in (.125,.25,.5): raise ValueError('Choose the voice stutter speed.')
    if type(value['intro_reveal_spacing']) not in (int,float) or value['intro_reveal_spacing'] not in (.5,1): raise ValueError('Choose the voice repeat spacing.')
    if value['intro_mode'] not in ('layer','earlier','drop'): raise ValueError('Choose a voice transition.')
    if not isinstance(value['intro_pattern'],list) or len(value['intro_pattern'])!=8 or any(type(n) is not int or n not in (0,*range(96,104)) for n in value['intro_pattern']): raise ValueError('Choose eight voice pads or rests.')
    if type(value['intro_morph']) is not bool: raise ValueError('Use on or off for intro_morph.')
    if min(value['reference'],value['up_reference'])<=value['minimum']: raise ValueError('Full-strength burst must exceed minimum burst.')
    if value['expressive_progression'] not in ('original','reference'): raise ValueError('Choose a drum level progression.')
    if value['expressive_palette'] not in ('colours','focused'): raise ValueError('Choose a burst palette.')
    if value['expressive_release'] not in ('short','phrase'): raise ValueError('Choose a burst release.')
    if min(value['expressive_reference'],value['expressive_up_reference'])<=value['expressive_minimum']: raise ValueError('Full-strength burst must exceed minimum burst.')
    if value['packet_arrangement'] not in ('percussion','groove'): raise ValueError('Choose a packet arrangement.')
    if value['packet_foundation'] not in ('steady','packets','off'): raise ValueError('Choose a kick foundation.')
    if type(value['packet_max_level']) is not int: raise ValueError('Use a whole maximum rhythm level.')
    if value['maps_family'] not in ('evolve','pulse','broken','half'): raise ValueError('Choose a Maps groove family.')
    if type(value['maps_cues']) is not bool: raise ValueError('Maps cue inference must be on or off.')
    if value['packet_mode'] not in ('direct','grid','fragments','maps'): raise ValueError('Choose a packet rhythm.')
    if value['packet_palette'] not in ('percussion','full','low'): raise ValueError('Choose a packet percussion palette.')
    for key in ('packet_minimum','packet_reference','packet_up_reference','packet_space_ms'):
        if type(value[key]) is not int: raise ValueError('Use a whole number for '+key)
    if min(value['packet_reference'],value['packet_up_reference'])<=value['packet_minimum']: raise ValueError('Packet full strength must exceed minimum.')
    for key in ('packet_down_map','packet_up_map'):
        if not isinstance(value[key],list) or len(value[key])!=4 or any(v not in PACKET_VOICES for v in value[key]): raise ValueError('Choose four packet percussion sounds per direction.')
    for k in ('down_map','up_map'):
        if not isinstance(value[k],list) or len(value[k])!=4 or any(v not in VOICES for v in value[k]): raise ValueError('Choose four traffic drum voices per direction.')
    return deepcopy(value)
