# Tests

Same-Wi-Fi regression tests additionally exercise three desktop topology fixtures, selected-device/network binding, IPv4/IPv6 forwarding and exclusion, NDP checksums, repair announcements, confirmed forced reader shutdown, cleanup failures and an unarmed launch failure. They use synthetic frames and fake OS/capture processes; they neither contact phones nor validate physical adapters. The browser lifecycle test selects Same Wi-Fi, checks partial coverage text and switches back to OpenWrt/USB/hotspot controls.

From the repository root:

```sh
python3 -m unittest discover -s tests -v
node tests/test_cli.mjs
```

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
