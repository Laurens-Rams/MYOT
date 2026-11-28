"""Generate original percussion. No recording or model is used as synthesis input."""
from pathlib import Path
import argparse
import base64
import hashlib
import io
import json
import math
import re
import struct
import wave

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'app/web'


def pcm(values):
    return b''.join(struct.pack('<h', int(max(-.98, min(.98, x)) * 32767)) for x in values)


def wav(samples, rate):
    output = io.BytesIO()
    with wave.open(output, 'wb') as stream:
        stream.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
        stream.writeframes(pcm(samples))
    return output.getvalue()


def shaker(frames, accent=False):
    seed = 7919 if accent else 104729
    previous = 0
    result = []
    for i in range(frames):
        seed = (1664525 * seed + 1013904223) & 0xffffffff
        noise = seed / 2147483648 - 1
        high = noise - previous
        previous = noise
        envelope = min(1, i / 18) * math.exp(-i / (frames * .23)) * min(1, (frames-1-i) / 64)
        result.append(high * envelope * (.24 if accent else .14))
    return wav(result, 44100)


def phrase(region):
    rate, frames = 22050, 81920
    audio = [0.] * frames
    seed = 1559 + region * 257
    for step in range(32):
        offset = round(step * frames / 32)
        kick = step % 8 == 0 or (region % 3 == 1 and step % 16 == 14)
        snare = step % 16 in (4, 12)
        hat = step % (1 if region % 4 == 3 else 2) == 0
        for j in range(min(6500, frames-offset)):
            t = j / rate
            seed = (1664525 * seed + 1013904223) & 0xffffffff
            noise = seed / 2147483648 - 1
            value = 0.
            if kick:
                angle = 2*math.pi*(52*t + 76*.025*(1-math.exp(-t/.025)))
                value += .38*math.sin(angle)*math.exp(-t*15)
            if snare:
                value += .13*(noise + .4*math.sin(2*math.pi*(172+region*3)*t))*math.exp(-t*26)
            if hat:
                value += .052*noise*math.exp(-t*(90 if step%4 else 52))
            audio[offset+j] += value*min(1, j/12)
    for i in range(frames-220, frames):
        audio[i] *= (frames-1-i)/220
    return pcm(audio)


def excitation():
    seed = 8191
    output = bytearray()
    previous = 0.
    for i in range(187):
        seed = (1664525*seed+1013904223) & 0xffffffff
        noise = seed/2147483648-1
        value = (noise-previous)*.42*math.exp(-i/31)*min(1,i/3)
        previous = noise
        output.append(int(max(-.99,min(.99,value))*127) & 255)
    return bytes(output)


def generated():
    encode = lambda b: base64.b64encode(b).decode('ascii')
    shakers = {'soft': encode(shaker(1817)), 'accent': encode(shaker(4625, True))}
    yield 'drum-shaker-samples.js', ('// Original synthesized shakers. Rebuild: python3 scripts/generate_shakers.py\nexport const SHAKER_SAMPLES=' + json.dumps(shakers, separators=(',',':')) + ';\n').encode()
    yield 'maps-phrase-bank.js', ('// Original synthesized percussion phrases, signed 16-bit PCM at 22050 Hz.\n// Rebuild: python3 scripts/generate_shakers.py\nexport default ' + json.dumps([encode(phrase(i)) for i in range(12)], separators=(',',':')) + ';\n').encode()
    source = (WEB/'maps-mrt2-pan.js').read_text()
    source = re.sub(r'^//[^\n]*\n', '', source, flags=re.M)
    source = re.sub(r"atob\('[A-Za-z0-9+/=]+'\)", "atob('"+encode(excitation())+"')", source, count=1)
    yield 'maps-mrt2-pan.js', ('// Original noise excitation for the damped resonators.\n// Rebuild: python3 scripts/generate_shakers.py\n'+source).encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    report = []
    for name, data in generated():
        destination = WEB/name
        if args.check:
            if destination.read_bytes() != data:
                raise SystemExit('Generated sound differs: '+name)
        else:
            destination.write_bytes(data)
        report.append({'file': 'app/web/'+name, 'sha256': hashlib.sha256(data).hexdigest(), 'generator': 'scripts/generate_shakers.py'})
    if not args.check:
        (ROOT/'scripts/percussion-hashes.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({'generated_files':len(report),'check':args.check}))


if __name__ == '__main__':
    main()
