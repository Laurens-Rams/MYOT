"""Reproduce portable instrument sounds from named synthesis recipes.

Recipes contain only durations, identifiers and output paths. No reference recording is
used as synthesis input. Without --write, checks every bundled replacement sample.
"""
from array import array
import argparse
import base64
import hashlib
import io
import json
import math
from pathlib import Path
import re
import sys
import wave

ROOT = Path(__file__).resolve().parents[1]
RATE = 22050
cache = {}

def synthesis(key,seconds):
    """Fresh additive/modal percussion and plucks, with deterministic envelopes."""
    name=key.lower();seconds=max(.04,seconds)
    kind=('pad' if any(s in name for s in ['pad','drone','synth','room']) else
          'pluck' if any(s in name for s in ['guitar','bass','acoustic','jazz','muted','transform']) else
          'glass' if any(s in name for s in ['glass','grain','answer']) else
          'hat' if any(s in name for s in ['hat','top','shaker','noise']) else 'tom')
    match=re.search(r'(?:call-\d-|answer-)(\d+)',name)
    midi=int(match[1]) if match else (48 if 'muted' in name else 60 if kind=='pluck' else 65)
    fingerprint=(kind,round(seconds*RATE),midi)
    if fingerprint in cache:return cache[fingerprint]
    count=int(seconds*RATE);pcm=array('h');seed=5181;phase=0.0
    freq=440*2**((midi-69)/12)
    loop=seconds>4 and kind not in ['pad','pluck']
    beat=60/142
    for i in range(count):
        t=i/RATE;local=t%(beat*.5) if loop else t
        attack=min(1,t/.004);end=min(1,(seconds-t)/.04)
        if kind=='pad':
            value=(math.sin(2*math.pi*110*t)+.35*math.sin(2*math.pi*165*t)+.22*math.sin(2*math.pi*220.2*t))*.12*min(1,t/.15)
        elif kind=='pluck':
            value=sum(math.sin(2*math.pi*freq*h*t)*math.exp(-t*(1.8+h*.5))/h**1.5 for h in [1,2,3,4,5])*.4
        elif kind=='glass':
            value=(math.sin(2*math.pi*freq*local)*math.exp(-local*5)+.3*math.sin(2*math.pi*freq*2.76*local)*math.exp(-local*13))*.28
        elif kind=='hat':
            seed=(1664525*seed+1013904223)&0xffffffff
            value=(seed/2147483648-1)*math.exp(-local*35)*.18
        else:
            # Integral of a falling frequency produces a tuned percussion attack.
            phase=2*math.pi*(95*local+110*.025*(1-math.exp(-local/.025)))
            value=(math.sin(phase)+.2*math.sin(phase*2.21))*math.exp(-local*11)*.5
        pcm.append(int(max(-.85,min(.85,value*attack*end))*32767))
    if sys.byteorder!='little':pcm.byteswap()
    out=io.BytesIO()
    with wave.open(out,'wb') as w:w.setnchannels(1);w.setsampwidth(2);w.setframerate(RATE);w.writeframes(pcm.tobytes())
    cache[fingerprint]=out.getvalue();return out.getvalue()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    recipes=json.loads((ROOT/'scripts/audio-recipes.json').read_text())
    pattern=re.compile(r'''(["'])(data:audio/[^;]+;base64,)?([A-Za-z0-9+/=]{1000,})\1''')
    reports=[]
    for recipe in recipes:
        p=ROOT/recipe['file']
        if 'payloads' in recipe:
            source=p.read_text()
            matches=list(pattern.finditer(source))
            if len(matches)!=len(recipe['payloads']):
                raise SystemExit('Unexpected payload count: '+recipe['file'])
            edits=[]
            for match,item in zip(matches,recipe['payloads']):
                expected=synthesis(item['key'],item['seconds'])
                if not args.write and expected!=base64.b64decode(match[3]):
                    raise SystemExit('Synthesis mismatch: '+recipe['file']+' '+item['key'])
                prefix='data:audio/wav;base64,' if item['data_url'] else ''
                edits.append((match.start(),match.end(),json.dumps(prefix+base64.b64encode(expected).decode())))
            if args.write:
                for start,end,text in reversed(edits):source=source[:start]+text+source[end:]
                p.write_text(source)
        else:
            expected=synthesis(recipe['key'],recipe['seconds'])
            if args.write:p.write_bytes(expected)
            elif p.read_bytes()!=expected:raise SystemExit('Synthesis mismatch: '+recipe['file'])
        reports.append(dict(file=recipe['file'],sha256=hashlib.sha256(p.read_bytes()).hexdigest(),generator='scripts/generate_audio.py',payloads=len(recipe.get('payloads',[recipe]))))
    if args.write:
        (ROOT/'scripts/audio-hashes.json').write_text(json.dumps(reports,indent=2)+'\n')
    print(json.dumps(dict(verified_files=len(reports),verified_payloads=sum(r['payloads'] for r in reports))))

if __name__=='__main__':main()
