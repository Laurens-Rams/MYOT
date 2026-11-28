"""Build modal glass with NumPy, SciPy and SoundFile (development dependencies)."""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path

OUTPUT = Path(__file__).resolve().parents[1] / 'app/web/maps-typing-glass-sample.js'


def render():
    import numpy as np
    import soundfile as sf
    from scipy.signal import butter, sosfilt, resample_poly

    oversampled_rate = 88200
    rate = 44100
    rng = np.random.default_rng(521)
    time = np.arange(round(oversampled_rate * 0.78)) / oversampled_rate
    frequency = 440 * 2 ** ((65 - 69) / 12)
    left = np.zeros_like(time)
    right = left.copy()
    for ratio, amplitude, decay in [(1, .68, .31), (2.756, .34, .20), (5.404, .19, .115), (8.933, .055, .065)]:
        envelope = (1 - np.exp(-time / .0018)) * np.exp(-time / (decay * 1.06))
        left += amplitude * np.sin(2 * np.pi * frequency * ratio * time) * envelope
        right += amplitude * np.sin(2 * np.pi * frequency * ratio * (1 + .0007 * ratio) * time) * envelope
    strike = sosfilt(butter(2, [2400, 8500], btype='bandpass', fs=oversampled_rate, output='sos'), rng.normal(0, 1, len(time))) * np.exp(-time / .007) * .045
    samples = sosfilt(butter(2, [130, 10500], btype='bandpass', fs=oversampled_rate, output='sos'), np.column_stack([left + strike, right + strike]), axis=0)
    samples[:220] *= np.linspace(0, 1, 220)[:, None]
    samples[-440:] *= np.linspace(1, 0, 440)[:, None]
    samples = resample_poly(samples, 1, 2, axis=0)
    samples *= .85 / abs(samples).max()
    data = io.BytesIO()
    sf.write(data, samples, rate, format='WAV', subtype='PCM_16')
    return data.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    data = render()
    code = '// Original modal glass from audition A, fixed F4. One strike, no delay.\nexport const TYPING_GLASS_AUDIO=' + json.dumps(base64.b64encode(data).decode()) + ';\n'
    if args.check:
        if OUTPUT.read_text() != code:
            raise SystemExit('Bundled modal glass differs from the synthesis recipe')
    else:
        OUTPUT.write_text(code)
    print(hashlib.sha256(data).hexdigest())


if __name__ == '__main__':
    main()
