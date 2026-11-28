"""Sensing, shared action routing and the browser piano's declarative graph.

Saved tracks have no device identities. Their live sensing values remain separate
from parameters and routing; no renderer interpolation enters this data path.
"""
from copy import deepcopy
import math
import json
from pathlib import Path
import re
import secrets
from .instrument_effect_profiles import INSTRUMENT_PROFILES

TRACKS = 5
MUSIC_TYPES = ("rhythm", "genie", "piano")
PIANO_DIVISIONS = {"1n": 4, "2n": 2, "4n": 1, "8n": .5, "16n": .25}
PIANO_SCALES = {"free": tuple(range(12)), "major": (0, 2, 4, 5, 7, 9, 11),
                "minor": (0, 2, 3, 5, 7, 8, 10), "major_pentatonic": (0, 2, 4, 7, 9),
                "minor_pentatonic": (0, 3, 5, 7, 10),
                "dorian": (0, 2, 3, 5, 7, 9, 10), "lydian": (0, 2, 4, 6, 7, 9, 11),
                "locrian": (0, 1, 3, 5, 6, 8, 10),
                "phrygian": (0, 1, 3, 5, 7, 8, 10), "harmonic_minor": (0, 2, 3, 5, 7, 8, 11),
                "whole_tone": (0, 2, 4, 6, 8, 10), "hirajoshi": (0, 2, 3, 7, 8),
                "minor_blues": (0, 3, 5, 6, 7, 10), "major_blues": (0, 2, 3, 4, 7, 9)}
_ID = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,63}$")


def number(default, low, high):
    return {"type": "number", "default": default, "min": low, "max": high}


def port(kind, **extra):
    return {"type": kind, **extra}


CATALOG = {
    "track": {"title": "Track", "fixed": True, "inputs": {}, "outputs": {
        "out": port("track"), "closeness": port("number", min=0, max=1),
        "trend": port("number", min=-1, max=1), "variation": port("number", min=0, max=1),
        "active": port("gate"), "fresh": port("gate")}, "params": {
            "response_s": {**number(.12, 0, 2), "label": "Legacy moving away", "unit": "s", "help": "Saved compatibility value only. All tracks now use Rhythm's shared Moving away control."},
            "approach_s": {**number(.12, 0, 2), "label": "Legacy coming closer", "unit": "s", "help": "Saved compatibility value only. All tracks now use Rhythm's shared Coming closer control."},
            "muted": {"type": "boolean", "default": False},
            "flip_left_right": {"type": "boolean", "default": False, "label": "Flip Wi-Fi left / right"}}},
    "rhythm": {"title": "Rhythm", "fixed": True, "inputs": {}, "outputs": {
        "clock": port("clock")}, "params": {
            "bpm": {**number(60, 20, 240), "label": "Tempo", "unit": "BPM"},
            "approach_s": {**number(.35, 0, 8), "label": "Coming closer", "unit": "s", "help": "Shared by all five tracks: time for a full 0-to-100 control approach. Smaller changes take proportionally less time; zero is immediate."},
            "response_s": {**number(2, 0, 8), "label": "Moving away", "unit": "s", "help": "Shared by all five tracks: time for a full 100-to-0 control retreat. This is a control glide, not extra radio measurements."},
            "mode": {"type": "enum", "options": ["fixed", "distance"], "default": "distance", "label": "Rhythm mode", "help": "Distance changes each line's rhythmic spacing; Fixed uses the regular interval."},
            "division": {"type": "enum", "options": list(PIANO_DIVISIONS), "default": "8n", "label": "Fixed interval"},
            "far_division": {"type": "enum", "options": list(PIANO_DIVISIONS), "default": "1n", "label": "Far interval"},
            "near_division": {"type": "enum", "options": list(PIANO_DIVISIONS), "default": "16n", "label": "Near interval"},
            "distance_floor": {**number(.3, .1, .9), "label": "Low end at", "help": "Closeness where the pitch window reaches its low register in either mode. Distance mode also reaches its slowest interval here, continuing below without extra distance-change attacks."},
            "rhythm_variation": {**number(.35, 0, 1), "label": "Rhythm variation", "help": "Variation around the distance-selected spacing, while keeping the shared tempo."},
            "phrase_contrast": {**number(.5, 0, 1), "label": "Phrase contrast", "help": "Contrast between active phrases and breathing pauses."},
            "close_build": {"type": "boolean", "default": True, "label": "Hold close to build"},
            "close_style": {"type": "enum", "options": ["free", "motifs"], "default": "free", "label": "Close solo style"},
            "close_build_s": {**number(12, 4, 40), "label": "Time to full solo", "unit": "s"},
            "close_max_hz": {**number(12, 4, 32), "label": "Solo speed limit", "unit": "notes/s"},
            "close_space": {**number(.55, 0, 1), "label": "Breathing room"},
            "close_reach": {**number(.25, 0, 1), "label": "Melody reach"},
            "max_hz": {**number(8, 1, 16), "label": "Maximum hits", "unit": "/s per phone"},
            "change_step": {**number(.5, .1, 5), "label": "Distance change", "unit": "0–10", "help": "Minimum change since the last distance hit. The regular beat keeps playing between measurements."},
            "change_hits": {"type": "boolean", "default": True, "label": "Immediate change hits"},
            "travel_notes": {"type": "boolean", "default": True, "label": "Travel notes", "help": "A large real change can start an authored run through intermediate control values. These notes are musical interpolation, not additional measurements."},
            "travel_style": {"type": "enum", "options": ["staircase", "musical", "free"], "default": "staircase", "label": "Travel style"},
            "travel_leaps": {**number(.45, 0, 1), "label": "Step → leap"},
            "travel_amount": {**number(.35, 0, 1), "label": "Travel amount"},
            "travel_rate": {**number(8, 1, 12), "label": "Travel notes per second", "unit": "/s", "help": "Rate of the authored travel run, also capped by Maximum hits."}}},
    "genie": {"title": "Piano Genie", "fixed": True, "inputs": {
        "track": port("track", multiple=True), "clock": port("clock")}, "outputs": {
        "notes": port("notes")}, "params": {
            "root": {**number(0, 0, 11), "type": "integer", "label": "Root note"},
            "scale": {"type": "enum", "options": list(PIANO_SCALES), "default": "minor_pentatonic", "label": "Shared scale"},
            "note_min": {**number(48, 21, 108), "type": "integer", "label": "Lowest note", "unit": "MIDI"},
            "note_max": {**number(84, 21, 108), "type": "integer", "label": "Highest note", "unit": "MIDI"},
            "motion_energy": {**number(.55, 0, 1), "label": "Movement energy", "help": "Note density from qualified radio movement. Does not lower the motion noise gate."},
            "pitch_span": {**number(24, 0, 48), "type": "integer", "label": "Pitch window", "unit": "semitones", "help": "Width of the allowed note window moving from the low-end boundary to high at 100% closeness. Zero restores the full chosen range. The model still chooses notes inside the window."},
            "temperature": {**number(.25, 0, 1), "label": "Variation", "help": "Sampling variation in the actual Piano Genie model; each phone keeps its own musical memory."},
            "intensity": {**number(.35, 0, 1), "label": "Closeness expression", "help": "How much coming closer increases note strength and variation. Zero distance still plays while inside."},
            "melody_motion": {**number(.6, 0, 1), "label": "Melody motion", "help": "Phrase movement around the current distance input; zero keeps the distance input steady."},
            "repeat_limit": {**number(2, 0, 8), "type": "integer", "label": "Repeat limit", "help": "Maximum consecutive identical notes where the selected scale/range offers alternatives. Zero disables the limit."},
            "chord_style": {"type": "enum", "options": ["model", "rooted"], "default": "model", "label": "Far harmony", "help": "Genie voices chooses each pitch separately. Original rooted chords builds a scale-matched chord around the generated note. Close phrases keep their current behaviour."},
            "chord_motion": {**number(.85, 0, 1), "label": "Chord movement", "help": "How much rooted far-chord voicings change and develop between hits."},
            "chord_amount": {**number(.7, 0, 1), "label": "Chord fullness", "help": "Far ordinary hits become balanced chords rooted on the model note. Higher values add extensions farther below the threshold. Zero keeps single notes; Travel remains single notes."},
            "chord_level": {**number(1.25, .5, 1.5), "label": "Chord level", "help": "Level of the whole balanced chord. 100% matches a single note in combined voice energy; 125% gives more presence. Near single notes are unchanged."},
            "chord_below": {**number(.3, .1, .9), "label": "Chords below", "help": "Closeness below which ordinary single-note hits become rooted chords."},
            "chord_register": {**number(48, 36, 72), "type": "integer", "label": "Chord register", "unit": "MIDI", "help": "Centre register for scale-matched harmony voices, independent of a very low lead note."}}},
    "piano": {"title": "Piano Sound", "fixed": True, "inputs": {
        "notes": port("notes")}, "outputs": {}, "params": {
            "colour": {"type": "enum", "options": ["original", "mix", "drift", "echo", "resonance", "bell", "metal", "tuning", "felt", "tremolo", "wide", "warm", "acid", "fm", "ring", "crush"], "default": "original", "label": "Track 1 piano colour"},
            **{f"mix_{name}": {**number(0, 0, 1), "label": f"Mix {name}"} for name in ("drift", "echo", "resonance", "bell", "metal", "tuning", "felt", "tremolo", "wide", "warm", "acid", "fm", "ring", "crush")},
            "colour_amount": {**number(.35, 0, 1), "label": "Colour amount", "help": "Track 1 only. Zero bypasses the colour without changing the original piano."},
            "fx_cutoff": {**number(1800, 120, 12000), "label": "Tone cutoff", "unit": "Hz"},
            "fx_resonance": {**number(.4, 0, 1), "label": "Resonance"},
            "fx_drive": {**number(.45, 0, 1), "label": "Drive"},
            "fx_motion": {**number(.45, 0, 1), "label": "Motion depth"},
            "fx_rate": {**number(2, .1, 12), "label": "Motion speed", "unit": "Hz"},
            "fx_decay": {**number(.45, .08, 2), "label": "Synth decay", "unit": "s"},
            "colour_movement": {**number(.3, 0, 1), "label": "Colour movement", "help": "Controls drift, echo spacing, ringing or tuning sweep for the selected colour."},
            "volume": {**number(.35, 0, 2), "label": "Volume"},
            "softness": {**number(.7, 0, 1), "label": "Softness", "help": "From a clear piano attack to a softer, blooming tone; changes the envelope and colour."},
            "note_length": {**number(.45, .05, 4), "label": "Note length", "unit": "s"},
            "release": {**number(2.5, .1, 8), "label": "Release", "unit": "s"},
            "phrase_gate": {**number(0, 0, 1), "label": "Phrase articulation", "help": "Limits note overlap relative to each musical interval so pauses stay audible. Zero preserves the full saved note length and release."},
            "reverb": {**number(.5, 0, 1), "label": "Reverb"},
            "change_accent": {**number(.6, 0, 1), "label": "Change accent", "help": "Expression added to notes responding to real movement and its authored travel run."},
            "phrase_accent": {**number(.35, 0, 1), "label": "Phrase accent", "help": "Variation in note attack and emphasis within the musical phrase."},
            "distance_space": {"type": "enum", "options": ["classic", "diffuse"], "default": "classic", "label": "Distance character"},
            "diffusion": {**number(1, 0, 1), "label": "Distance texture", "help": "Links stereo diffusion, direct strike, bloom, level and tail as the phone moves farther away."},
            "depth_amount": {**number(.85, 0, 1), "label": "Distance depth", "help": "How strongly distance changes direct sound, room balance and tone. Zero preserves the original mix."},
            "far_clarity": {**number(0, 0, 1), "label": "Far clarity", "help": "Separates distant notes with shorter holds/releases, clearer attacks and less room buildup. Close notes keep their selected sound. Zero restores the earlier far treatment."},
            "far_gain": {**number(.65, .1, 1), "label": "Far level", "help": "Relative piano level at the far end when Distance depth is fully applied."},
            "far_cutoff": {**number(2200, 500, 8000), "label": "Far tone cutoff", "unit": "Hz", "help": "Lower values make the far piano darker. The near tone and saved Reverb control remain available."}}},
}


# The four screenshot-selected OB-Xd lines belong to one reconnectable instrument.
CATALOG["orbits"] = {"title": "Currents + Orbits", "fixed": True,
    "inputs": {"track": port("track", multiple=True), "harmony": port("notes")}, "outputs": {}, "params": {
        "enabled": {"type": "boolean", "default": True},
        "bpm": number(125, 20, 200),
        "echo": number(.12, 0, .6),
        "distance_mode": {"type": "enum", "default": "intensity", "options": ["intensity", "pitch", "both", "fixed"]},
        "far_intensity": number(.45, .1, 1),
        "distance_pacing": {"type": "enum", "default": "wide", "options": ["wide", "gentle", "steady"]},
        "harmony_mode": {"type": "enum", "default": "gentle", "options": ["off", "scale", "gentle"]},
        "pitch_steps": {**number(5, 0, 10), "type": "integer"},
        "high_pattern": {"type": "enum", "default": "original", "options": ["original", "falls", "pendulum", "cloud"]},
        "high_sweep_seconds": number(.7, .15, 4),
        "high_sweep_span": {**number(8, 1, 8), "type": "integer"},
        "high_sweep_hold": number(.8, .05, 3),
        "high_run_beats": number(1, .5, 2),
        "high_span": {**number(1, 1, 2), "type": "integer"},
        **{f"{layer}_{key}": definition for layer, tone, space, level, beats, octave, patches in (
            ("deep", .77, .90, .24, 4, 0, (1, 6)),
            ("high", 1., .95, .40, 2, -1, (11, 18))) for key, definition in {
                "ratio": {"type": "enum", "default": "4:5", "options": ["3:4", "4:5", "5:7", "7:8", "9:11"]},
                "beats": {**number(beats, 1, 8), "type": "integer"},
                "octave": {**number(octave, -2, 1), "type": "integer"},
                "tone": number(tone, 0, 1), "space": number(space, 0, 1), "level": number(level, 0, .7),
                "patch_a": {**number(patches[0], 0, 33), "type": "integer"},
                "patch_b": {**number(patches[1], 0, 33), "type": "integer"},
        }.items()}}}


# Alternative generators stay in the patch so swapping one Notes cable restores
# the original Genie. No old musical parameters or routes are replaced on load.
CATALOG["jazz"] = deepcopy(CATALOG["genie"])
CATALOG["jazz"]["title"] = "Jazz Genie"
CATALOG["jazz"]["outputs"]["harmony"] = port("harmony")
CATALOG["jazz"]["params"].update({
    "root": {**number(0, 0, 11), "type": "integer", "label": "Blues key"},
    "scale": {"type": "enum", "options": ["major_blues"], "default": "major_blues"},
    "swing": number(.6, .5, .67),
    "playing": {"type": "enum", "options": ["blues", "genie"], "default": "blues"},
    "return_output": {"type": "enum", "options": ["piano", "motors"], "default": "piano"},
})
CATALOG["blues"] = {"title": "Blues Left Hand", "fixed": True,
    "inputs": {"track": port("track", multiple=True), "harmony": port("harmony")}, "outputs": {},
    "params": {"volume": number(.7, 0, 1), "register": {**number(36, 24, 48), "type": "integer"},
               "style": {"type": "enum", "options": ["genie", "distance", "simple", "shuffle", "busy"], "default": "distance"}}}
JAM_TYPES = ("jazz", "blues")


# Direct is a reusable instrument; its original acid sound is fully materialized.
CATALOG["piano"]["params"]["enabled"] = {"type": "boolean", "default": True}
CATALOG["direct"] = {"title": "Direct", "fixed": True,
    "inputs": {"track": port("track", multiple=True)}, "outputs": {}, "params": {
        "enabled": {"type": "boolean", "default": True},
        "mode": {"type": "enum", "default": "acid", "options": ["acid", "carrier", "swoosh", "pure", "warm", "bright", "liquid", "swell"]},
        "continuous": {"type": "boolean", "default": True},
        "volume": number(.96, 0, 1),
        "scale_source": {"type": "enum", "default": "shared", "options": ["shared", "instrument"]},
        "root": {**number(0, 0, 11), "type": "integer"},
        "scale": {"type": "enum", "default": "lydian", "options": list(PIANO_SCALES)},
        "note_min": {**number(24, 21, 108), "type": "integer"},
        "note_max": {**number(60, 21, 108), "type": "integer"},
        "pitch_source": {"type": "enum", "default": "balance", "options": ["balance", "closeness", "fixed"]},
        "expression_source": {"type": "enum", "default": "closeness", "options": ["closeness", "balance", "fixed"]},
        "motion_source": {"type": "enum", "default": "rate", "options": ["rate", "closeness", "balance"]},
        "proximity_midpoint": number(.5, .1, .9),
        "gain_far": number(.5, .1, 1), "gain_near": number(1.5, 1, 1.8),
        "attack_far_ms": number(30, 3, 100), "attack_middle_ms": number(14, 3, 100),
        "attack_near_ms": number(6, 3, 100), "release_ms": number(180, 50, 600),
        "sound_version": {**number(1, 1, 1), "type": "integer"}}}


for _node in ("genie", "direct"):
    CATALOG[_node]["params"]["motion_harmony"] = {
        "type": "enum", "default": "standard", "options": ["standard", "fifth_tension"],
        "label": "Harmony", "help": "Omit thirds and favour the fifth during movement or Genie distance changes, then resolve after fresh stillness."}

CATALOG["drums"] = {"title": "Groove drums", "fixed": True,
    "inputs": {"track": port("track", multiple=True)}, "outputs": {}, "params": {
        "enabled": {"type": "boolean", "default": True},
        "volume": number(.65, 0, 1.2), "variation": number(.65, 0, 1),
        "piano_follow": number(.7, 0, 1), "humanize": number(.55, 0, 1),
        "model_amount": number(.65, 0, 1), "model_threshold": number(.5, .1, .9),
        "piano_space": number(.75, 0, 1), "cymbal_level": number(.5, 0, 1), "fill_amount": number(.45, 0, 1),
        "filter_amount": number(.7, 0, 1), "length": number(.45, 0, 1),
        "auto_sound": {"type": "boolean", "default": True},
        "auto_mix": {"type": "boolean", "default": True},
        "motion_response": {"type": "boolean", "default": True},
        "shake_threshold": number(7, 7, 30),
        "shakes_per_level": {**number(2, 1, 8), "type": "integer"},
        "shake_window_s": number(1.5, .5, 8),
        "shake_accent": number(.6, 0, 1), "distance_amount": number(1, 0, 1),
        "distance_release_s": {**number(0, 0, 6), "unit": " s"},
        "distance_sound": {"type": "enum", "default": "legacy", "options": ["legacy", "two"]},
        "close_sound": {"type": "enum", "default": "punch", "options": ["punch", "dry", "deep", "perkons"]},
        "distance_blend_start": number(0, 0, .8),
        "distance_blend_curve": {**number(1, .5, 3), "unit": "×"},
        "close_low_kick": number(.55, 0, 1),
        "close_low_bass": number(.70, 0, 1),
        "close_kick_pattern": {"type": "boolean", "default": False},
        "close_kick_quiet_db": {**number(-36, -36, 12), "unit": " dB"},
        "close_kick_accent_db": {**number(12, -36, 12), "unit": " dB"},
        "far_palette": {"type": "enum", "default": "warm", "options": ["warm", "air", "blend"]},
        "style": {"type": "enum", "default": "movement", "options": ["movement", "funk", "techno", "jazz"]}}}


from .drum_lab_schema import DRUM_LAB_PARAMS
CATALOG["drums"]["params"].update(DRUM_LAB_PARAMS)


CATALOG["string"] = {"title": "String", "fixed": True,
    "inputs": {"track": port("track", multiple=True)}, "outputs": {}, "params": {
        "enabled": {"type": "boolean", "default": True},
        "movement_mode": {"type": "enum", "default": "distance", "options": ["distance", "movement"]},
        "response_ms": {**number(110, 5, 250), "unit": " ms"},
        "linger_ms": {**number(2050, 50, 3000), "unit": " ms"},
        "volume": number(.65, 0, 1)}}


CATALOG["bass"] = {"title": "Talking bass", "fixed": True,
    "inputs": {"track": port("track", multiple=True)}, "outputs": {}, "params": {
        "enabled": {"type": "boolean", "default": True},
        "movement_mode": {"type": "enum", "default": "movement", "options": ["movement", "distance"]},
        "pitch_range": {**number(7, 0, 12), "unit": " st"},
        "continuity_s": {**number(2, .3, 4), "unit": " s", "help": "Keep the sound through short pauses in movement detection, then let Decay fade it."},
        "friction": number(.4, 0, 1), "body": number(.45, 0, 1),
        "decay": {**number(.85, .2, 4), "unit": " s"}, "volume": number(.65, 0, 1)}}

CATALOG["dub"] = {"title": "Dub memory", "fixed": True,
    "inputs": {"track": port("track", multiple=True)}, "outputs": {}, "params": {
        "enabled": {"type": "boolean", "default": True},
        "movement_mode": {"type": "enum", "default": "movement", "options": ["movement", "distance"]},
        "bpm": {**number(124, 60, 180), "unit": " BPM"},
        "continuity_s": {**number(2, .3, 4), "unit": " s", "help": "Keep a gesture through brief detection gaps without clearing its echoes."},
        "friction": number(.4, 0, 1), "body": number(.52, 0, 1),
        "decay": {**number(2.1, .2, 4), "unit": " s"}, "volume": number(.65, 0, 1)}}
# The three harmonic voices share note/traffic rules and adjustable sound controls.
CATALOG["dub"]["params"].update({
    "phrase_mode": {"type": "enum", "options": ["structured", "legacy"], "default": "structured", "label": "Harmony behaviour"},
    "progression": {"type": "enum", "options": ["return", "orbit", "held"], "default": "return", "label": "Shared harmonic path"},
    "harmony_bars": {**number(2, 1, 8), "type": "integer", "label": "Minimum bars per harmony"},
    "brightness": {**number(.5, 0, 1), "label": "Brightness"},
    "attack": {**number(.008, .003, 2), "label": "Attack", "unit": " s"},
    "echo": {**number(.58, 0, 1), "label": "Echo return"},
    "feedback": {**number(.52, 0, 1), "label": "Echo memory"},
    "width": {**number(.65, 0, 1), "label": "Echo width"}})
for _kind, _title, _values in (
    ("synth", "Articulated synth", dict(brightness=.52, body=.6, friction=.35, decay=.9, attack=.008, echo=.24, feedback=.35, width=.8, volume=.65)),
    ("chords", "Open chords", dict(brightness=.3, body=.72, friction=.17, decay=3.6, attack=.65, echo=.32, volume=.42))):
    CATALOG[_kind] = deepcopy(CATALOG["dub"])
    CATALOG[_kind]["title"] = _title
    for _field in ("progression", "harmony_bars", "phrase_mode"): CATALOG[_kind]["params"].pop(_field)
    CATALOG[_kind]["params"]["movement_mode"]["default"] = "distance"
    for _field, _value in _values.items(): CATALOG[_kind]["params"][_field]["default"] = _value

CATALOG["synth"]["title"] = "Synth field"
CATALOG["synth"]["params"].update({
    "voice_mode": {"type":"enum", "options":["field","earlier"], "default":"field", "label":"Synth arrangement"},
    "phrase_style": {"type":"enum", "options":["answer","anchor"], "default":"answer", "label":"Near burst phrase"},
    "burst_gap_ms": {**number(180,60,400), "type":"integer", "label":"Burst grouping", "unit":" ms"},
    "burst_reference": {**number(24000,256,65536), "type":"integer", "label":"Bytes for full strength"},
    "bed_level": {**number(.28,0,1), "label":"Chord bed"},
    "burst_level": {**number(1,0,1), "label":"Close synth bursts"},
    "dub_burst_level": {**number(1,0,1), "label":"Dub bursts"},
    "bed_swell": {**number(.7,.02,3), "label":"Chord swell", "unit":" s"},
    "ducking": {**number(.7,0,1), "label":"Make room for bursts"}})


CATALOG["reeds"] = {"title": "Breath + reeds", "fixed": True,
    "inputs": {"track": port("track", multiple=True)}, "outputs": {}, "params": {
        "enabled": {"type":"boolean", "default":True},
        "movement_mode": {"type":"enum", "default":"distance", "options":["distance"]},
        "bpm": {**number(125,60,180), "unit":" BPM"},
        "continuity_s": {**number(2,.3,4), "unit":" s"},
        "burst_gap_ms": {**number(220,60,500), "type":"integer", "unit":" ms"},
        "burst_reference": {**number(16000,256,65536), "type":"integer"},
        "brightness": number(.5,0,1), "body": number(.65,0,1), "breath": number(.25,0,1),
        "attack": {**number(.018,.004,.2), "unit":" s"},
        "decay": {**number(.6,.12,2), "unit":" s"},
        "echo": number(.22,0,1), "feedback": number(.3,0,1), "width": number(.8,0,1),
        "volume": number(.65,0,1)}}

CATALOG["bows"] = {"title": "Bowed strings", "fixed": True,
    "inputs": {"track": port("track", multiple=True)}, "outputs": {}, "params": {
        "enabled": {"type":"boolean", "default":True},
        "movement_mode": {"type":"enum", "default":"distance", "options":["distance"]},
        "bow_input": {"type":"enum", "default":"traffic", "options":["traffic","movement"]},
        "movement_threshold": number(.35,0,.95),
        "movement_attack_s": {**number(.7,.05,8), "unit":" s"},
        "movement_decay_s": {**number(3,.2,15), "unit":" s"},
        "bpm": {**number(125,60,180), "unit":" BPM"},
        "continuity_s": {**number(.8,.3,4), "unit":" s"},
        "burst_gap_ms": {**number(320,80,800), "type":"integer", "unit":" ms"},
        "burst_reference": {**number(16000,256,65536), "type":"integer"},
        "note_min": {**number(64,48,88), "type":"integer"},
        "note_max": {**number(81,49,96), "type":"integer"},
        "brightness": number(.55,0,1), "pressure": number(.55,0,1), "ensemble": number(.28,0,1),
        "attack": {**number(.055,.008,.45), "unit":" s"},
        "decay": {**number(.85,.12,3), "unit":" s"},
        "space": number(.22,0,1), "width": number(.72,0,1), "volume": number(.7,0,1)}}

# Bowed strings owns a separate copy of its farther reed colour.
CATALOG['bows']['params']['distance_voice'] = {'type':'enum','default':'reeds','options':['reeds','violin'],'label':'Distance voices'}
CATALOG['bows']['params']['reed_top_position'] = {**number(.8,.1,1),'label':'Reed meeting pitch · old distance'}
CATALOG['bows']['params']['reed_level'] = {**number(1,0,2),'label':'Far reed level'}
for _key in ('brightness','body','breath','attack','decay','echo','feedback','width'):
    CATALOG['bows']['params']['reed_'+_key] = deepcopy(CATALOG['reeds']['params'][_key])

CATALOG['stringbass'] = {'title':'String + Talking bass','fixed':True,
    'inputs':{'track':port('track',multiple=True)},'outputs':{},'params':{
        'enabled':{'type':'boolean','default':True},
        'movement_mode':{'type':'enum','default':'distance','options':['distance']},
        'playback_source':{'type':'enum','default':'closeness','options':['movement','balance','balance_reverse','closeness','closeness_reverse']},
        'string_pitch_source':{'type':'enum','default':'balance','options':['balance','balance_reverse','closeness','closeness_reverse','fixed']},
        'bass_pitch_source':{'type':'enum','default':'closeness','options':['balance','balance_reverse','closeness','closeness_reverse','fixed']},
        'blend_source':{'type':'enum','default':'speed','options':['speed','traffic']},
        'quiet_behavior':{'type':'enum','default':'fade','options':['fade','continue']},
        'blend_threshold':number(.35,0,.95),
        'blend_attack_s':{**number(.7,.05,8),'unit':' s'},
        'blend_decay_s':{**number(3,.2,15),'unit':' s'},
        'burst_reference':{**number(16000,256,65536),'type':'integer'},
        'rest_balance':number(.15,0,1),'active_balance':number(.85,0,1),
        'string_level':number(1,0,1),'bass_level':number(.5,0,1),
        'bass_softness':number(0,0,1),
        'string_source':{'type':'enum','default':'recording','options':['recording','recording_gesture','microphone']},
        'gesture_threshold':number(.5,0,.95),
        'gesture_release_s':{**number(.7,.2,3),'unit':' s'},
        'gesture_max_s':{**number(3,.5,15),'unit':' s'},
        'gesture_fade_s':{**number(.8,.05,4),'unit':' s'},
        'gesture_smoothing_s':{**number(.16,.02,.4),'unit':' s'},
        'gesture_travel':number(.5,.1,1),
        'mic_level':number(.8,0,1),
        **{k:deepcopy(CATALOG['string']['params'][k]) for k in ('response_ms','linger_ms')},
        **{k:deepcopy(CATALOG['bass']['params'][k]) for k in ('pitch_range','friction','body','decay')},
        'volume':number(.65,0,1)}}

CATALOG["beat"] = {"title": "Shake drums", "fixed": True,
    "inputs": {"track": port("track", multiple=True)}, "outputs": {}, "params": {
        "enabled": {"type": "boolean", "default": True},
        "build_s": {**number(5, 1, 12), "unit": " s"},
        "continuity_s": {**number(2, .3, 4), "unit": " s", "help": "Nearby shakes count as one continuing gesture. Longer pauses fade the groove."},
        "reset_s": {**number(1, .2, 3), "unit": " s"},
        "shake_threshold": number(7, 7, 30), "volume": number(1, 0, 1)}}

CATALOG["bursts"] = {"title": "Router bursts", "fixed": True,
    "inputs": {"track": port("track", multiple=True)}, "outputs": {},
    "params": json.loads(Path(__file__).with_name("burst_schema.json").read_text())}

# One registry gives every supported voice its own finished-sound controls.
# This runs after all instrument definitions, including Router bursts and Reeds.
for _kind in ('drums', 'beat'):
    CATALOG[_kind]['params'].update({
        'resonator_enabled': {'type': 'boolean', 'default': False, 'label': 'Spectral resonator'},
        'resonator_amount': {**number(0, 0, 1), 'label': 'Resonator amount'},
        'resonator_source': {'type': 'enum', 'default': 'manual', 'options': ['manual', 'speed'], 'label': 'Resonator control'},
        'resonator_threshold': {**number(.6, 0, .95), 'label': 'Shake threshold'},
        'resonator_attack_s': {**number(1.2, .05, 8), 'label': 'Attack', 'unit': ' s'},
        'resonator_decay_s': {**number(4, .2, 15), 'label': 'Decay', 'unit': ' s'}})
for _kind, _profiles in INSTRUMENT_PROFILES.items():
    CATALOG[_kind]["params"].update({
        "output_fx_amount": {**number(0, 0, 1), "label": "Effects amount"},
        "output_fx_source": {"type": "enum", "default": "manual", "options": ["manual", "left", "right", "speed"] + (["speed_reverse"] if _kind in ("synth", "bows", "direct") else []) + (["front", "back"] if _kind in ("direct", "synth") else []), "label": "Effects control"}})
    if len(_profiles) > 1:
        CATALOG[_kind]["params"]["output_fx_profile"] = {"type": "enum", "default": _profiles[0], "options": list(_profiles), "label": "Effects character"}

for _kind in ('synth','bows','direct'):
 CATALOG[_kind]['params'].update({
    'output_fx_threshold': {**number(.6, 0, .95), 'label': 'Shake threshold'},
    'output_fx_attack_s': {**number(1.2, .05, 8), 'label': 'Effect attack', 'unit': ' s'},
    'output_fx_decay_s': {**number(4, .2, 15), 'label': 'Effect decay', 'unit': ' s'}})

# A second serial Synth effect has its own saved controls and movement envelope.
for _field in ('amount','profile','source','threshold','attack_s','decay_s'):
    CATALOG['synth']['params']['output_fx_layer_'+_field] = dict(CATALOG['synth']['params']['output_fx_'+_field])
CATALOG['synth']['params']['output_fx_layer_enabled'] = {'type':'boolean','default':False,'label':'Second effect'}
CATALOG['synth']['params']['output_fx_layer_profile']['default'] = 'crunch'
CATALOG['synth']['params']['output_fx_layer_source']['default'] = 'back'
CATALOG['synth']['params']['output_fx_layer_amount']['default'] = .6

from .guitar_schema import catalog as guitar_catalog
CATALOG['guitar'] = guitar_catalog(number, port)
from .jazz_drums_schema import catalog as jazz_drums_catalog
CATALOG['jazzdrums'] = jazz_drums_catalog(number, port)
from .kinetic_schema import catalog as kinetic_catalog
CATALOG['kinetic'] = kinetic_catalog(number, port)
CATALOG['narrator'] = {'title': 'Singing narrator', 'fixed': True, 'inputs': {'track': port('track')}, 'outputs': {}, 'params': {'enabled': {'type': 'boolean', 'default': True}, 'volume': number(1, 0, 1)}}

def _new_sound_nodes():
    return [{"id": kind, "type": kind, "track": None, "x": 360, "y": 740+i*80, "params": _params(kind, {})}
            for i, kind in enumerate(("dub", "beat", "bursts", "synth", "chords", "reeds", "bows", "stringbass", "guitar", "kinetic", "narrator", "jazzdrums"))]

def _bass_node():
    return {"id": "bass", "type": "bass", "track": None, "x": 360, "y": 660, "params": _params("bass", {})}

def _string_node():
    return {"id": "string", "type": "string", "track": None, "x": 360, "y": 580,
            "params": _params("string", {})}


def _drums_node():
    return {"id": "drums", "type": "drums", "track": None, "x": 360, "y": 440,
            "params": _params("drums", {})}


def _direct_node():
    return {"id": "direct", "type": "direct", "track": None, "x": 360, "y": 300,
            "params": _params("direct", {})}


def _jam_nodes(existing):
    genie = next((n["params"] for n in existing if n["type"] == "genie"), {})
    output = next((n["params"].get("output", "piano") for n in existing if n["type"] == "piano"), "piano")
    params = {**genie, "root": 0, "scale": "major_blues", "note_min": 60, "note_max": 84,
              "temperature": .35, "intensity": .35, "melody_motion": .6,
              "chord_amount": 0, "return_output": output}
    return [{"id": kind, "type": kind, "track": None, "x": 520 if kind == "jazz" else 350,
             "y": 210 if kind == "jazz" else 400, "params": _params(kind, {k: v for k, v in params.items() if k in CATALOG["jazz"]["params"]} if kind == "jazz" else {})}
            for kind in JAM_TYPES]


def _orbits_node():
    return {"id": "orbits", "type": "orbits", "track": None, "x": 300, "y": 173,
            "params": _params("orbits", {})}


def _orbits_harmony_edge():
    return {"id": "edge-genie-orbits-harmony", "source": "genie", "sourcePort": "notes",
            "target": "orbits", "targetPort": "harmony"}


def _orbits_edge():
    return {"id": "edge-track-2-orbits", "source": "track-2", "sourcePort": "out",
            "target": "orbits", "targetPort": "track"}


def _keys(value, allowed, context):
    if not isinstance(value, dict) or set(value) - set(allowed):
        raise ValueError("Unexpected fields in " + context + ".")


def _finite(value, low, high, title):
    if type(value) not in (int, float) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f"{title} must be a finite number from {low} to {high}.")
    return value


def _params(kind, supplied):
    if kind == "synth" and isinstance(supplied, dict) and "dub_burst_level" not in supplied and "burst_level" in supplied:
        # Older full patches used one level for both foreground colours.
        supplied = {**supplied, "dub_burst_level": supplied["burst_level"]}
    if kind == "orbits" and isinstance(supplied, dict):
        # Retire the rejected hit-thinning controls without losing saved sounds.
        supplied = {key: value for key, value in supplied.items() if key not in {"far_density", "hysteresis"}}
    _keys(supplied, CATALOG[kind]["params"], kind + " parameters")
    if kind == "track":
        muted = supplied.get("muted", False)
        if type(muted) is not bool:
            raise ValueError("Muted must be true or false.")
        flipped = supplied.get("flip_left_right", False)
        if type(flipped) is not bool:
            raise ValueError("Flip left/right must be true or false.")
        response = _finite(supplied.get("response_s", .12), 0, 2, "Moving-away time")
        approach = _finite(supplied.get("approach_s", min(.35, response)), 0, 2, "Coming-closer time")
        return {"response_s": response, "approach_s": approach, "muted": muted, "flip_left_right": flipped}
    if kind in (*MUSIC_TYPES, *JAM_TYPES, "orbits", "direct", "drums", "string", "bass", "dub", "beat", "bursts", "synth", "chords", "reeds", "bows", "stringbass", "guitar", "kinetic", "narrator", "jazzdrums"):
        result = {}
        for name, definition in CATALOG[kind]["params"].items():
            value = supplied.get(name, definition["default"])
            # Old saved sets must still load after retiring this drum style.
            if kind == "drums" and name == "style" and value == "algorave":
                value = "techno"
            title = definition.get("label", name)
            if definition["type"] == "boolean":
                if type(value) is not bool:
                    raise ValueError(title + " must be true or false.")
            elif definition["type"] == "enum":
                if not isinstance(value, str) or value not in definition["options"]:
                    raise ValueError("Choose a valid " + title.lower() + ".")
            else:
                _finite(value, definition["min"], definition["max"], title)
                if definition["type"] == "integer" and type(value) is not int:
                    raise ValueError(title + " must be a whole number.")
            result[name] = value
        if kind == "rhythm" and PIANO_DIVISIONS[result["far_division"]] < PIANO_DIVISIONS[result["near_division"]]:
            raise ValueError("The far interval must be at least as long as the near interval.")
        if kind in ("genie", "jazz", "direct") and result["note_min"] > result["note_max"]:
            raise ValueError("The highest piano note must be at least the lowest note.")
        if kind in ("genie", "jazz", "direct") and not any((note - result["root"]) % 12 in PIANO_SCALES[result["scale"]]
                                       for note in range(result["note_min"], result["note_max"] + 1)):
            raise ValueError("Choose a note range containing at least one note in this scale.")
        return result
    raise ValueError("Unknown instrument settings.")


for _kind in ('drums', 'beat'):
    CATALOG[_kind]['params']['movement_mode'] = {'type': 'enum', 'default': 'movement', 'options': ['distance', 'movement'], 'label': 'Playing style'}


def default_graph():
    nodes = [{"id": f"track-{track}", "type": "track", "track": track, "x": 20, "y": 8,
              "params": _params("track", {})} for track in range(1, TRACKS + 1)]
    nodes += _music_nodes() + [_orbits_node()]
    nodes += _jam_nodes(nodes)
    edges = _music_edges() + [_orbits_edge(), _orbits_harmony_edge()]
    nodes.append(_direct_node()); nodes.append(_drums_node()); nodes.append(_string_node()); nodes.append(_bass_node()); nodes.extend(_new_sound_nodes())
    return {"schema": 2, "nodes": nodes, "edges": edges}




def _music_nodes():
    return [{"id": kind, "type": kind, "track": None, "x": 420 + index * 310, "y": 690,
             "params": _params(kind, {})} for index, kind in enumerate(MUSIC_TYPES)]


def _music_edges():
    return [{"id": f"edge-{track}-genie", "source": f"track-{track}", "sourcePort": "out",
             "target": "genie", "targetPort": "track"} for track in range(1, TRACKS + 1)] + [
        {"id": "edge-rhythm-genie", "source": "rhythm", "sourcePort": "clock", "target": "genie", "targetPort": "clock"},
        {"id": "edge-genie-piano", "source": "genie", "sourcePort": "notes", "target": "piano", "targetPort": "notes"}]


def validate_graph(graph):
    """Validate an entire sensing patch without changing running state."""
    _keys(graph, {"schema", "nodes", "edges", "view", "studio"}, "graph")
    if type(graph.get("schema")) is not int or graph["schema"] != 2:
        raise ValueError("Unsupported sensing graph. Expected schema 2.")
    if not isinstance(graph.get("nodes"), list) or not TRACKS <= len(graph["nodes"]) <= len(default_graph()["nodes"]):
        raise ValueError("Keep the five tracks and instrument nodes.")
    if not isinstance(graph.get("edges"), list) or len(graph["edges"]) > 96:
        raise ValueError("Keep no more than 96 connections.")
    upgrade_orbits_harmony = not any(n.get("type") == "orbits" and "harmony_mode" in n.get("params", {})
                                      for n in graph["nodes"] if isinstance(n, dict))
    nodes, by_id = [], {}
    missing_shared_glide = {"approach_s", "response_s"}
    for node in graph["nodes"]:
        _keys(node, {"id", "type", "track", "x", "y", "params"}, "node")
        identifier, kind, track = node.get("id"), node.get("type"), node.get("track")
        if not isinstance(identifier, str) or identifier in by_id or not _ID.fullmatch(identifier):
            raise ValueError("Each node needs its unique stable ID.")
        if not isinstance(kind, str) or kind not in CATALOG:
            raise ValueError("Choose a track or instrument node.")
        supplied = node.get("params", {})
        params = _params(kind, supplied)
        if kind == "rhythm":
            missing_shared_glide -= set(supplied)
        if kind == "track":
            if type(track) is not int or not 1 <= track <= TRACKS or identifier != f"track-{track}":
                raise ValueError("The five track IDs and their track numbers cannot change.")
        elif track is not None:
            raise ValueError("Instrument settings are shared across tracks.")
        elif (kind in (*MUSIC_TYPES, *JAM_TYPES, "orbits", "direct", "drums", "string", "bass", "dub", "beat", "bursts", "synth", "chords", "reeds", "bows", "stringbass", "guitar", "kinetic", "narrator", "jazzdrums")) and identifier != kind:
            raise ValueError("The fixed piano node IDs cannot change.")
        clean = {"id": identifier, "type": kind, "track": track,
                 "x": _finite(node.get("x", 0), -2000, 10000, "Node position"),
                 "y": _finite(node.get("y", 8), -2000, 10000, "Node position"), "params": params}
        nodes.append(clean)
        by_id[identifier] = clean
    required = {f"track-{track}" for track in range(1, TRACKS + 1)}
    if not required <= set(by_id) or any(by_id[key]["type"] != "track" for key in required):
        raise ValueError("Keep the five instrument tracks.")
    # A pre-piano schema-2 patch upgrades once. After that, unplugged cables
    # remain unplugged: an empty route is a deliberate saved musical choice.
    present_music = set(MUSIC_TYPES) & set(by_id)
    upgrade_music = not present_music
    if upgrade_music:
        for node in _music_nodes():
            nodes.append(node)
            by_id[node["id"]] = node
    elif present_music != set(MUSIC_TYPES) or any(by_id[k]["type"] != k for k in MUSIC_TYPES):
        raise ValueError("Keep Rhythm, Piano Genie and Piano Sound; disconnect their cables to stop them.")
    upgrade_orbits = "orbits" not in by_id
    if upgrade_orbits:
        node = _orbits_node()
        nodes.append(node)
        by_id["orbits"] = node
    elif by_id["orbits"]["type"] != "orbits":
        raise ValueError("Keep the Currents + Orbits instrument node.")
    if set(JAM_TYPES) & set(by_id) and not set(JAM_TYPES) <= set(by_id):
        raise ValueError("Keep Jazz Genie and Blues Left Hand; disconnect their cables instead.")
    for node in _jam_nodes(nodes):
        if node["id"] not in by_id:
            nodes.append(node); by_id[node["id"]] = node
        elif by_id[node["id"]]["type"] != node["id"]:
            raise ValueError("Keep Jazz Genie and Blues Left Hand; disconnect their cables instead.")
    if "direct" not in by_id:
        node = _direct_node(); nodes.append(node); by_id["direct"] = node
    elif by_id["direct"]["type"] != "direct":
        raise ValueError("Keep the Direct instrument node.")
    if "drums" not in by_id:
        node = _drums_node(); nodes.append(node); by_id["drums"] = node
    elif by_id["drums"]["type"] != "drums":
        raise ValueError("Keep the Groove drums instrument node.")
    if "string" not in by_id:
        node = _string_node(); nodes.append(node); by_id["string"] = node
    elif by_id["string"]["type"] != "string":
        raise ValueError("Keep the String instrument node.")
    if "bass" not in by_id:
        node = _bass_node(); nodes.append(node); by_id["bass"] = node
    elif by_id["bass"]["type"] != "bass":
        raise ValueError("Keep the Talking bass instrument node.")
    for node in _new_sound_nodes():
        if node['id'] not in by_id:
            nodes.append(node); by_id[node['id']] = node
        elif by_id[node['id']]['type'] != node['id']:
            raise ValueError('Keep the Dub memory and Shake drums instrument nodes.')
    # Older patches stored response on each Track. Promote only missing shared
    # fields from the first unpaused track, preserving explicit shared choices,
    # legacy Track values, mutes, all other settings and the source graph itself.
    if missing_shared_glide:
        candidates = [by_id[f"track-{track}"] for track in range(1, TRACKS + 1)]
        selected = next((node for node in candidates if not node["params"]["muted"]), candidates[0])
        for key in missing_shared_glide:
            by_id["rhythm"]["params"][key] = selected["params"][key]
    edges, edge_ids, paths, incoming = [], set(), set(), set()
    candidate_edges = list(graph["edges"])
    if upgrade_music:
        used_ids = {edge["id"] for edge in candidate_edges if isinstance(edge, dict) and isinstance(edge.get("id"), str)}
        for edge in _music_edges():
            while edge["id"] in used_ids:
                edge["id"] += "-new"
            used_ids.add(edge["id"])
            candidate_edges.append(edge)
    if upgrade_orbits:
        edge = _orbits_edge()
        while any(item.get("id") == edge["id"] for item in candidate_edges if isinstance(item, dict)):
            edge["id"] += "-new"
        candidate_edges.append(edge)
    if upgrade_orbits_harmony and not any(e.get("target") == "orbits" and e.get("targetPort") == "harmony" for e in candidate_edges if isinstance(e, dict)):
        edge = _orbits_harmony_edge()
        while any(item.get("id") == edge["id"] for item in candidate_edges if isinstance(item, dict)):
            edge["id"] += "-new"
        candidate_edges.append(edge)
    if len(candidate_edges) > 96:
        raise ValueError("Keep no more than 96 connections, including the piano routes.")
    for edge in candidate_edges:
        _keys(edge, {"id", "source", "sourcePort", "target", "targetPort"}, "connection")
        identifier, source, target = edge.get("id"), edge.get("source"), edge.get("target")
        source_port, target_port = edge.get("sourcePort"), edge.get("targetPort")
        if not isinstance(identifier, str) or not _ID.fullmatch(identifier) or identifier in edge_ids:
            raise ValueError("Each connection needs a unique ID.")
        if not isinstance(source, str) or not isinstance(target, str) or source not in by_id or target not in by_id:
            raise ValueError("Connect existing tracks and destinations.")
        if not isinstance(source_port, str) or not isinstance(target_port, str):
            raise ValueError("Choose existing sockets.")
        source_kind, target_kind = by_id[source]["type"], by_id[target]["type"]
        music = ((source_kind, source_port, target_kind, target_port) in (
            ("track", "out", "bursts", "track"), ("track", "out", "dub", "track"), ("track", "out", "synth", "track"), ("track", "out", "chords", "track"), ("track", "out", "reeds", "track"), ("track", "out", "bows", "track"), ("track", "out", "stringbass", "track"), ("track", "out", "guitar", "track"), ("track", "out", "kinetic", "track"), ("track", "out", "narrator", "track"), ("track", "out", "jazzdrums", "track"), ("track", "out", "beat", "track"), ("track", "out", "bass", "track"), ("track", "out", "string", "track"), ("track", "out", "drums", "track"), ("track", "out", "direct", "track"), ("track", "out", "genie", "track"), ("rhythm", "clock", "genie", "clock"),
            ("genie", "notes", "piano", "notes"), ("track", "out", "orbits", "track"), ("genie", "notes", "orbits", "harmony"),
            ("track", "out", "jazz", "track"), ("rhythm", "clock", "jazz", "clock"),
            ("jazz", "notes", "piano", "notes"), ("jazz", "notes", "orbits", "harmony"),
            ("jazz", "harmony", "blues", "harmony"), ("track", "out", "blues", "track")))
        if not music:
            raise ValueError("Connect a track or generator to an instrument input.")
        path = (source, source_port, target, target_port)
        if path in paths:
            raise ValueError("This connection already exists.")
        inlet = (target, target_port)
        input_definition = CATALOG[target_kind]["inputs"][target_port]
        if inlet in incoming and not input_definition.get("multiple"):
            raise ValueError("This input accepts one cable; remove its input cable first.")
        incoming.add(inlet)
        paths.add(path)
        edge_ids.add(identifier)
        edges.append(dict(edge))
    result = {"schema": 2, "nodes": nodes, "edges": edges}
    if "view" in graph:
        view = graph["view"]
        _keys(view, {"group_music", "collapsed"}, "patch view")
        if type(view.get("group_music", True)) is not bool:
            raise ValueError("Grouped view must be true or false.")
        collapsed = view.get("collapsed", [])
        if not isinstance(collapsed, list) or len(collapsed) > 32 or any(not isinstance(k, str) or k not in by_id and k != "melody" for k in collapsed):
            raise ValueError("Collapse existing nodes only.")
        result["view"] = {"group_music": view.get("group_music", True), "collapsed": list(dict.fromkeys(collapsed))}
    if "studio" in graph:
        from .studio import validate as validate_studio
        result["studio"] = validate_studio(graph["studio"])
    # Retired Shake drum routes share Groove drums, including legacy exports.
    # Retain the old node/settings for reading saved presets, with no live route.
    normalized_edges, normalized_paths = [], set()
    for edge in result['edges']:
        if edge['source'].startswith('track-') and edge['target'] == 'beat':
            edge = {**edge, 'target': 'drums'}
        path = (edge['source'], edge['sourcePort'], edge['target'], edge['targetPort'])
        if path not in normalized_paths:
            normalized_edges.append(edge)
            normalized_paths.add(path)
    result['edges'] = normalized_edges
    return result


def clamp(value, low=0., high=1.):
    return max(low, min(high, value))


class GraphEngine:
    def __init__(self, graph=None):
        self.revision = 0
        self.session = secrets.token_hex(12)
        self._generations = [0] * TRACKS
        self._sequences = [0] * TRACKS
        self._owners = [None] * TRACKS
        self._measurements = {}
        self._now = 0.
        self.values, self.tracks = {}, []
        self.replace(graph or default_graph())
        self.evaluate([], {"entry_dbm": -67, "strong_dbm": -38}, 0, running=False)

    def replace(self, graph):
        clean = validate_graph(graph)
        if "studio" in clean:
            from .studio import route
            clean = validate_graph(route(clean))
        # Positions, routes and parameters do not erase sensing history.
        self.graph = clean
        self.revision += 1
        self._nodes = {node["id"]: node for node in clean["nodes"]}
        self._piano_tracks = set()
        self._blues_tracks = set()
        self._generator = next((e["source"] for e in clean["edges"] if e["target"] == "piano" and e["targetPort"] == "notes"), "genie")
        self._jazz_mode = self._generator == "jazz"
        self._blues_harmony = any(e["source"] == "jazz" and e["target"] == "blues" and e["targetPort"] == "harmony" for e in clean["edges"])
        self._orbits_tracks = set()
        self._piano_clock = any(edge["source"] == "rhythm" and edge["target"] == self._generator for edge in clean["edges"])
        self._piano_output = self._nodes["piano"]["params"]["enabled"] and any(edge["source"] == self._generator and edge["target"] == "piano" for edge in clean["edges"])
        for edge in clean["edges"]:
            if self._nodes[edge["source"]]["type"] != "track":
                continue
            track = self._nodes[edge["source"]]["track"]
            if edge["target"] in ("genie", "jazz"):
                if edge["target"] == self._generator: self._piano_tracks.add(track)
                continue
            if edge["target"] == "blues":
                self._blues_tracks.add(track)
                continue
            if edge["target"] in ("direct", "drums", "string", "bass", "dub", "beat", "bursts", "synth", "chords", "reeds", "bows", "stringbass", "guitar", "kinetic", "narrator", "jazzdrums"):
                continue
            if edge["target"] == "orbits":
                self._orbits_tracks.add(track)
                continue

    def reset(self):
        self._owners = [None] * TRACKS
        self._measurements.clear()


    def evaluate(self, devices, config, now, panic=False, running=True):
        self._now = now
        by_track = {d["track"] + 1: d for d in devices if d.get("admitted") and type(d.get("track")) is int and 0 <= d["track"] < TRACKS}
        values, tracks = {}, []
        glide = self._nodes["rhythm"]["params"]
        for track in range(1, TRACKS + 1):
            device = by_track.get(track)
            owner = (device.get("id"), device.get("entry_serial")) if device else None
            if self._owners[track - 1] != owner:
                if owner is not None:
                    self._generations[track - 1] += 1
                    self._sequences[track - 1] = 0
                self._owners[track - 1] = owner
                self._measurements.pop(track, None)
            params = self._nodes[f"track-{track}"]["params"]
            source_age = max(0., float(device.get("age_s", 999.))) if device else 999.
            age = float(min(source_age, 999.))
            signal_config = device.get("signal_config", config) if device else config
            stale_s = signal_config.get("stale_s", 8)
            fresh = bool(device and running and device.get("fresh") and device.get("eligible", True) and age < stale_s)
            raw = float(clamp(device["closeness"])) if device and "closeness" in device else (
                float(clamp((device["smoothed_dbm"] - signal_config["entry_dbm"]) /
                            max(1., signal_config["strong_dbm"] - signal_config["entry_dbm"]))) if device else 0.)
            sample_seq, closeness, control_gliding = self._sequences[track - 1], raw, False
            if device:
                wifi = device.get("wifi")
                observed = float(device.get("observed_at", now - source_age))
                sample = device.get("sample_seq")
                previous = self._measurements.get(track)
                changed = previous is None or (type(sample) is int and sample != previous["source_seq"]) or observed > previous["observed"] + 1e-6
                sample_seq = ((previous["sample_seq"] + 1) if previous else 1) if changed else previous["sample_seq"]
                if previous is not None:
                    closeness = previous["value"]
                    # Time elapsed before this arrival belongs to the OLD target.
                    # A long sparse-measurement gap must never be spent gliding
                    # toward a new reading that has only just arrived.
                    if fresh and previous["fresh"] and now < previous["fresh_until"]:
                        dt = max(0., now - previous["control_at"])
                        target = previous["target"]
                        seconds = glide["approach_s"] if target > closeness else glide["response_s"]
                        if seconds == 0:
                            closeness = target
                        else:
                            step = dt / seconds
                            # One integer Wi-Fi dB can span many control points.
                            # Give small changes a short, finite ramp; keep the
                            # user's full-scale speed and zero/immediate choice.
                            ramp_distance = previous.get("ramp_distance", 1.)
                            if wifi and 0 < ramp_distance < .15:
                                step = min(step, dt * ramp_distance / .24)
                            difference = target - closeness
                            closeness = target if abs(difference) <= step + 1e-12 else closeness + math.copysign(step, difference)
                            control_gliding = abs(closeness - previous["value"]) > 1e-12
                    # Installing the current target also covers calibration edits
                    # without pretending they are additional source observations.
                    seconds = glide["approach_s"] if raw > closeness else glide["response_s"]
                    if fresh and seconds == 0:
                        closeness = raw
                    control_gliding = bool(fresh and (control_gliding or abs(raw - closeness) > 1e-12))
                ramp_distance = (abs(raw - closeness) if previous is None or raw != previous["target"]
                                 else previous["ramp_distance"])
                # Retain the old 0.8 dB hysteresis only for movement-triggered
                # accents. Finer control updates must not multiply Change hits.
                motion_dbm = device.get("smoothed_dbm", 0.)
                motion_raw = raw
                motion_key = tuple(wifi.get(k) for k in ("boundary_dbm", "response_edge_dbm", "response_full_dbm", "response_middle_lift")) if wifi else None
                if (wifi and previous and motion_key == previous.get("motion_key")
                        and abs(motion_dbm - previous["motion_dbm"]) < .8):
                    motion_dbm, motion_raw = previous["motion_dbm"], previous["motion_raw"]
                self._measurements[track] = {
                    "observed": observed if changed else previous["observed"], "sample_seq": sample_seq,
                    "source_seq": sample if changed else previous["source_seq"], "value": closeness,
                    "target": raw, "ramp_distance": ramp_distance,
                    "motion_dbm": motion_dbm, "motion_raw": motion_raw, "motion_key": motion_key,
                    "control_at": now, "fresh": fresh,
                    "fresh_until": now + max(0., stale_s - age) if fresh else now}
            self._sequences[track - 1] = sample_seq
            piano_active = bool((self._generator != "jazz" or self._jazz_mode) and fresh and track in self._piano_tracks and self._piano_clock and self._piano_output
                                and not device.get("muted") and not params["muted"] and not panic)
            orbits_active = bool(fresh and track in self._orbits_tracks and
                                 self._nodes["orbits"]["params"]["enabled"] and
                                 not device.get("muted") and not params["muted"] and not panic)
            blues_active = bool(self._piano_output and self._jazz_mode and self._blues_harmony and self._piano_clock and self._piano_output
                                and fresh and track in self._blues_tracks and not device.get("muted") and not params["muted"] and not panic)
            state = {"blues_active": blues_active, "orbits_active": orbits_active, "track": track, "active": False, "piano_active": piano_active, "fresh": fresh,
                     "generation": self._generations[track - 1], "closeness": float(closeness),
                     "raw_closeness": raw, "control_gliding": control_gliding,
                     "trend": float(clamp(device.get("trend_db_s", 0.) / 12., -1., 1.)) if device else 0.,
                     "variation": float(clamp(device.get("variation_db", 0.) / 12.)) if device else 0.,
                     "age_s": age, "sample_seq": sample_seq}
            if device and device.get("activity") is not None:
                state["activity"] = deepcopy(device["activity"])
            if device and device.get("wifi"):
                state["motion_closeness"] = motion_raw
            tracks.append(state)
            values[f"track-{track}"] = {**state, "out": deepcopy(state)}
        active_piano = [track["track"] for track in tracks if track["piano_active"]]
        values["rhythm"] = {"connected": self._piano_clock, "active_tracks": active_piano}
        for kind in ("genie", "jazz"):
            values[kind] = {"track": sorted(self._nodes[e["source"]]["track"] for e in self.graph["edges"] if e["target"] == kind and e["targetPort"] == "track"),
                            "clock": any(e["source"] == "rhythm" and e["target"] == kind for e in self.graph["edges"]),
                            "active_tracks": active_piano if self._generator == kind else []}
        values["blues"] = {"track": sorted(self._blues_tracks), "connected": self._blues_harmony,
                           "active_tracks": [t["track"] for t in tracks if t["blues_active"]]}
        values["piano"] = {"generator": self._generator, "connected": self._piano_output, "track": sorted(self._piano_tracks) if self._piano_clock and self._piano_output else [],
                           "active_tracks": active_piano}
        self.values, self.tracks = values, tracks
        return tracks

    def snapshot(self, now=None, *, include_settings=True):
        now = self._now if now is None else now
        values = deepcopy(self.values)
        result = {"values": values, "tracks": deepcopy(self.tracks), "revision": self.revision, "session": self.session}
        if include_settings:
            result.update(graph=deepcopy(self.graph), catalog=deepcopy(CATALOG))
        return result
