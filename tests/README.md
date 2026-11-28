# Tests

Same-Wi-Fi regression tests additionally exercise three desktop topology fixtures, selected-device/network binding, IPv4/IPv6 forwarding and exclusion, NDP checksums, repair announcements, confirmed forced reader shutdown, cleanup failures and an unarmed launch failure. They use synthetic frames and fake OS/capture processes; they neither contact phones nor validate physical adapters. The browser lifecycle test selects Same Wi-Fi, checks partial coverage text and switches back to OpenWrt/USB/hotspot controls.

From the repository root:

```sh
npm test
```

The runner selects an installed Python 3.10+ and runs all Python and JavaScript
tests plus the package check without shell wildcard expansion. It installs
nothing. The optional jsdom lifecycle tests run when that development dependency
is available; otherwise the runner clearly reports them as skipped.

The Python suite covers packet filtering, the one-phone limit, stream timing,
HTTP authentication and preview restrictions, sound asset delivery, hotspot
discovery, the guest notice and cleanup of the Mac notice redirect. The bootstrap
checks use a generated archive and a fake download command to test checksums and
caching. The Node suite tests arguments and dependency plans for macOS, Windows
and Linux, including installer cancellation.

HTTP requests are sent directly through the production handlers using in-memory
connections. Capture, installers, DNS and firewall changes are replaced with
fixtures. These tests do not change network settings or capture phone traffic.
A real phone and hotspot are still needed to test capture and automatic notice
opening on each operating system. Router Wi-Fi fixtures check current wireless
associations, stale selections, packet direction, and exclusion of other phones.
On macOS, a synthetic multi-interface PCAPNG file also passes through Apple's
tcpdump with the same Wi-Fi filter as the trusted-iPhone reader.

The optional browser runtime smoke test needs Node.js 22 or later, Python 3 and
`jsdom` as a development-only dependency:

```sh
npm install --no-save --package-lock=false jsdom
node tests/test_runtime.cjs
```

It imports the production JavaScript modules, generates a state fixture through
the Python runtime, and checks state polling, presentation mounting, muted audio
and page teardown. It also opens the device picker, selects a phone, checks the waiting and live states, and changes connection methods. Browser drawing, sound playback and network capture are not
exercised by this headless test.

Mac wireless regression coverage uses the original forwarding and packet-selection modules with a simulated OS. It checks the reported initial state (IPv4 forwarding 0, IPv6 forwarding 1), restoration after normal and partial startup, exclusion of other phones, and the production worker entry point with actual control/output pipes. Browser checks verify consent gating and reset when changing sessions. Physical phone traffic and sound still require a live session.

The safety audit additionally covers all four initial forwarding combinations,
terminal signals, a lost heartbeat, a blocked packet consumer, reader failure,
network changes, decoder failure, HTTP request saturation, origin/token/header
attacks, stale input and packet/byte limits. Seven visual/audio suites were
ported from the original installation, and two were adapted to the browser
edition’s system-audio and browser-only guitar behavior. Resource tests cover
one-phone adaptation, large displays, frame pacing and lazy piano histories.

Optional offline measurements (no capture, network changes or audible playback):

```sh
python3 scripts/audit-runtime.py --rate 1000 --seconds 30
python3 scripts/audit-runtime.py --rate 8000 --seconds 30
python3 scripts/audit-runtime.py --rate 8000 --seconds 15 --consumer-delay-ms 400
node scripts/benchmark_circle_cpu.mjs . 1200 60
node scripts/audit-genie.mjs
node scripts/audit-genie.mjs --cpu
python3 scripts/audit-malformed.py
python3 scripts/audit-assets.py
```

The decoder benchmark needs TShark; geometry benchmarking needs Node 24;
sound-file validation needs ffmpeg (audit-only). Model inference runs the actual
bundled model in a Node worker-like VM; it is not a browser audio benchmark.
The 400 ms consumer interval tests delayed servicing, not a simulated processor
model. Results and limitations are in [the audit](../AUDIT-2026-11-28.md).
