"""Generate the message cue from oscillators and seeded noise; Python 3 only."""
from array import array
import argparse
import hashlib
import io
import math
from pathlib import Path
import sys
import wave

RATE = 48000
FRAMES = 149100
OUTPUT = Path(__file__).resolve().parents[1] / 'app/web/assets/drums/level-up-message.wav'


def render():
    pcm = array('h')
    seed = 7291
    strikes = [(0.0, 523.251, 0.48), (0.065, 659.255, 0.32), (0.145, 783.991, 0.25)]
    for frame in range(FRAMES):
        time = frame / RATE
        seed = (1664525 * seed + 1013904223) & 0xffffffff
        noise = seed / 2147483648 - 1
        value = 0.0
        for start, frequency, gain in strikes:
            age = time - start
            if not 0 <= age <= 0.7:
                continue
            attack = min(1.0, age / 0.0015)
            tone = sum(math.sin(2 * math.pi * frequency * harmonic * age)
                       * math.exp(-age * (17 + harmonic * 5)) / harmonic ** 1.6
                       for harmonic in (1, 2, 3, 4))
            value += gain * attack * (tone + noise * math.exp(-age * 180) * 0.12)
        pcm.append(round(max(-0.85, min(0.85, value)) * 32767))
    if sys.byteorder != 'little':
        pcm.byteswap()
    data = io.BytesIO()
    with wave.open(data, 'wb') as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(RATE)
        output.writeframes(pcm.tobytes())
    return data.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Verify the bundled cue without writing')
    args = parser.parse_args()
    data = render()
    if args.check:
        if OUTPUT.read_bytes() != data:
            raise SystemExit('Bundled message cue differs from the synthesis recipe')
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_bytes(data)
    print(hashlib.sha256(data).hexdigest())


if __name__ == '__main__':
    main()
