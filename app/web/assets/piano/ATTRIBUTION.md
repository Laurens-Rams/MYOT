# Piano sources and licenses

The local piano uses Magenta Piano Genie for note generation and Salamander Grand Piano samples for playback. Note selection, scheduling and audio playback run on the host computer.

## Piano Genie

Magenta.js 1.23.1, copyright 2018 Google Inc., Apache 2.0. The model implementation is adapted for a worker and the TensorFlow.js 4 API. The inference model and pretrained weights are retained.

- [Model source](https://github.com/magenta/magenta-js/tree/master/music/src/piano_genie)
- [Pretrained checkpoint](https://storage.googleapis.com/magentadata/js/checkpoints/piano_genie/model/epiano/stp_iq_auto_contour_dt_166006)
- License: `../../vendor/piano-genie/LICENSE-magenta`

TensorFlow.js and its WebAssembly backend are version 4.22.0, licensed under Apache 2.0. Their licenses are included in `../../vendor/piano-genie/`.

## Piano recordings

Salamander Grand Piano V3, recorded by Alexander Holm on a Yamaha C5, is licensed under [Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/). [Original collection](https://archive.org/details/SalamanderGrandPianoV3).

The thirty v8 MP3 samples are unmodified files from [Yotam Mann’s Tone Piano repository](https://github.com/tambien/Piano/tree/0cd2c034f820c53e83ab22f5c13bd490b9e4de85/audio), commit `0cd2c034f820c53e83ab22f5c13bd490b9e4de85`. Tone Piano’s MIT code license is retained as `LICENSE-tambien.md`; the recordings retain their separate CC BY 3.0 license. The samples cover A0 to C8 in minor thirds, with playback-rate transposition between samples.

The sound treatment was informed by [Tero Parviainen’s Robot Neil’s Bubble Bath](https://codepen.io/teropa/pen/gzjgEP). MYOT uses its own Web Audio playback, envelopes, filtering and room impulse.
