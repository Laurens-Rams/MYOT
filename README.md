# Mind Your Own Traffic

Turn one phone’s network activity into a circle of light and music.

Created by [Laurens Art Ramsenthaler](https://laurens.art/), MSc Creative Computing, UAL Creative Computing Institute.

This repository contains the standalone browser edition. It includes the local receiver, traffic readers, visuals and instruments. No other project checkout, Ableton installation or phone app is needed.

## Start

Download **Code → Download ZIP** and extract the folder. Open **Start-Mac.command** on macOS or **Start-Windows.cmd** on Windows. On Linux run `bash start.sh`. The launcher offers to install missing tools and opens MYOT in your browser. Keep the launcher open while you play.

## Connect your phone

| Connection | In the browser |
| --- | --- |
| Home Wi-Fi and an iPhone | On a Mac with Xcode’s device tools, keep the phone on Wi-Fi, plug it in by USB and tap **Trust**. Choose **Router Wi-Fi → Choose device → iPhone via USB**, then select your phone. |
| Wi-Fi router you manage | With a supported OpenWrt router, choose **Router Wi-Fi → Choose device**. Confirm the router address and select your phone from the wireless device list. The router needs SSH key access and tcpdump. |
| Computer hotspot | Share Ethernet over Wi-Fi on the computer. Choose **Computer hotspot → Connect**, show the visitor the Wi-Fi notice and join the hotspot from one phone. **Show me how** gives the steps for your system. |

Open an app on the phone. The circle appears when the phone sends internet traffic. Blue marks represent outgoing traffic; white marks represent incoming traffic. App and action labels are estimates.

| App | Instrument |
| --- | --- |
| WhatsApp | Piano |
| Instagram | Guitar |
| Google Maps | Drums |
| Spotify | Strings |

Use **Mute**, **Fullscreen** or **End** during a session. **Change device** opens the picker again on Router Wi-Fi. On a computer hotspot, the first active phone owns the session. End the session and disconnect that phone before trying another.

Press **Ctrl+C** in the launcher to close MYOT. Turn off a computer hotspot separately when finished.

## Requirements

Use a current browser with Web Audio and WebGL. The launcher prepares Node, Python and the Wireshark tools. Direct router access works from macOS, Windows and Linux. The USB iPhone option uses Apple’s tools on macOS. The computer hotspot option needs Ethernet and a Wi-Fi adapter that can host a hotspot. Windows hotspot capture uses Npcap. Linux hotspot capture uses NetworkManager. Driver support varies.

## Commands

Run these from the repository folder with Node 22 or newer:

```sh
node launcher.mjs setup --dry-run  # Inspect missing dependencies
node launcher.mjs setup            # Install missing dependencies
node launcher.mjs doctor           # Read-only dependency and network checks
node launcher.mjs --preview --chrome  # See the interface in Chrome without capture
node launcher.mjs --router         # Set up only the tools for direct router access
node launcher.mjs --manual-notice  # Use the phone link without the Mac pop-up
node launcher.mjs --no-install     # Start with existing dependencies only
node launcher.mjs --port 61330     # Choose a local port
```

`bash start.sh` and `.\start.cmd` accept the same arguments and prepare Node when needed. `--yes` approves the dependency plan, but operating-system passwords and installer agreements still apply. Do not run the whole application with `sudo` or as administrator.

## Privacy

Traffic is processed locally, in bounded memory, and is not uploaded or saved as a packet recording. The tool does not decrypt encrypted messages, photos or passwords. It infers activity from observable traffic; VPNs, encrypted DNS, overlapping activity and app changes can reduce recognition.

Host controls listen on `127.0.0.1` and use a per-run token. During a computer hotspot session, a separate read-only page serves the Wi-Fi notice to visitors. It exposes no capture data or host controls. On macOS, the optional sign-in notice uses temporary, narrowly scoped packet-filter rules. The phone decides whether to open its sign-in window. The local notice address remains available if no pop-up appears.

Sessions end after two hours or about 90 seconds without browser heartbeats. No distance is measured. Musical controls that require a distance value use a fixed internal setting.

## Troubleshooting

- **Computer hotspot needs setup** — confirm Ethernet is shared over Wi-Fi, then choose **Check again**.
- **Waiting for traffic** — open an app on the selected phone with Wi-Fi enabled. In router mode check the phone is on that router’s main Wi-Fi. For a computer hotspot, check it has internet through the computer.
- **No sound:** check browser sound permission, the mute button and the computer’s output volume.
- **Windows capture fails:** run setup again and include Npcap. Some drivers do not expose Mobile hotspot traffic to Npcap.
- **Linux capture fails:** use one active NetworkManager hotspot with shared IPv4. WSL, containers and hostapd-only setups are not supported.
- **An installer fails:** resolve its reported error and run setup again. Already installed dependencies are reused.

## Development

```sh
node package-check.mjs
python3 -B -m unittest discover -s tests -p 'test_*.py'
node tests/test_cli.mjs
```

The checks cover capture fixtures, setup, HTTP boundaries, visitor notices and package structure. They do not establish detection accuracy or replace a physical phone test. Clean-machine installs and real Windows/Linux sessions still need testing.

See [INSTALLATION.md](INSTALLATION.md) for capture and dependency details, [SOUND-NOTES.md](SOUND-NOTES.md) for the instruments, and [NOTICE.md](NOTICE.md) for third-party material.
