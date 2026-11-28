# Changelog

### 0.5.0 safety and resource audit

- Stop the Same-Wi-Fi helper when traffic decoding fails, including overload; restore the connection through the existing cleanup path.
- Bound retained wire bytes in decoder and recognition queues, and concurrent host/guest HTTP handlers. Reject ambiguous request headers and malformed tokens; reserve the Windows host port exclusively.
- Close decoder input cleanly for faster normal shutdown. Check router identity on the Windows/Linux relay and handle terminal hangup.
- Apply background graphics adaptation to one phone, cap large-display sharp buffers and initialise piano histories on demand.
- Add reproducible decoder, geometry, model and sound-asset audits, portable test entry and additional fault/security regression tests. Physical adapter, browser-GPU and low-capacity-computer validation remains open.

### 0.5.0 wireless connection repair

- Restored the original Mac same-Wi-Fi forwarding method, including saved-setting restoration and support for IPv6 forwarding already enabled.
- Added participant consent to the picker and connection API.
- Reused Bonjour name lookup for discovered devices and displayed names ahead of addresses. Negative DNS responses are rejected. Device-advertised names are preferred over router names, with readable labels that omit domain suffixes.
- Made Change device reopen the picker after cleanup, independently of hotspot setup checks.
- Fixed Python shutdown when a control pipe stays open.

## 0.5.0 — 28 November 2026

- Added an experimental, cable-free Same Wi-Fi option with automatic device discovery, one-device selection, IPv4/IPv6 coverage and platform-specific setup help. Portable host adapters and lifecycle are fixture-tested; physical-phone verification of this browser relay is pending on macOS, Windows and Linux.
- Added `--same-wifi` dependency setup, bounded Ethernet relay capture and verified-stop handling. Existing router, trusted-iPhone and hotspot options remain.
- Added Router Wi-Fi with an automatically refreshing device picker for supported OpenWrt routers and USB-trusted iPhones on macOS.
- A selected phone drives the existing circle and instruments. Change device switches participants on the same Wi-Fi.
- The opening mesh carries fine moving letters in the installation’s blue and white.

## 0.4.0 — 28 November 2026

- Standalone repository for the one-phone browser edition.
- Removed unused exhibition controls, hardware integrations and assets.
- Added portable regression checks and package validation.
- Replaced remaining restricted percussion and notification recordings with reproducible synthesis.

## 0.3.0 — 28 November 2026

- New opening screen with a centred wordmark and contextual setup guide.
- Visitor Wi-Fi notice with a local phone address and optional Mac sign-in window.
- Automatic dependency setup for macOS, Windows and supported Linux desktops.
