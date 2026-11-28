# Audio provenance

The bundled replacement sounds are generated from oscillators, envelopes and seeded noise. They contain no sampled input from the excluded prototype recordings.

| Files | Origin | Reproducibility |
| --- | --- | --- |
| Eleven Maps/opening/drone modules listed in asset-replacements.json | Original additive/modal synthesis; 135 embedded WAVs | scripts/generate_audio.py checks every decoded payload against fresh synthesis |
| Four files in app/web/assets/guitar | Original synthesized plucks | The same checker reproduces all four WAV files byte for byte |
| drum-shaker-samples.js | Two original filtered-noise shaker strikes | scripts/generate_shakers.py; same interfaces and frame counts as the replaced samples |
| maps-phrase-bank.js | Twelve original synthesized percussion loops | scripts/generate_shakers.py; 81,920 signed 16-bit frames each at 22,050 Hz |
| maps-mrt2-pan.js excitation | Original seeded-noise transient | scripts/generate_shakers.py; 187 signed 8-bit frames |
| assets/drums/level-up-message.wav | Original ascending synthesized pluck and noise flourish | scripts/build_level_up.py; 149,100 mono 16-bit frames at 48,000 Hz |
| maps-typing-glass-sample.js | Original modal-synthesis glass strike | scripts/build_typing_glass.py; bundled WAV matches the earlier generated output byte for byte |
| Piano MP3 files | Salamander Grand Piano, Alexander Holm; CC BY 3.0 | Credits and source commit in app/web/assets/piano/ATTRIBUTION.md |
| Bowed-string WAV files | VSCO 2 Community Edition; CC0 1.0 | Credits, original source and hashes in app/web/assets/bowed-strings/manifest.json |

The shaker, phrase-bank and excitation replacements were added during the standalone release audit. They replace the earlier pack-based shaker, encoded/decoded loop recordings and sampled excitation. Their timbres differ from those earlier recordings.

Run from the repository root:

```sh
python3 scripts/generate_audio.py
python3 scripts/generate_shakers.py --check
python3 scripts/build_level_up.py --check
```

The first check regenerates 139 WAV payloads in memory from duration/key recipes. It reads no input recording. The second regenerates the new percussion from constants. Expected file hashes are in scripts/audio-hashes.json and scripts/percussion-hashes.json. To rebuild, use generate_audio.py --write or generate_shakers.py without --check.

The optional typing-glass builder requires NumPy, SciPy and SoundFile. Its bundled WAV has SHA-256 7fdbd15b999403e18547a0f98a4eb6a9b5ef471d9a9f3d6c9fbf3d83a0b5874b. It was checked against the earlier generated output; it was not regenerated during this audit because SciPy was unavailable. The builder contains only oscillators, seeded noise, filtering and output encoding.
