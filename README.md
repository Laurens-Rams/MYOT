# Mind Your Own Traffic

Turn one phone’s network activity into a circle of light and music.

Created by [Laurens Art Ramsenthaler](https://laurens.art/), MSc Creative Computing, UAL Creative Computing Institute.

This repository contains the standalone browser edition. It includes the local receiver, traffic readers, visuals and instruments. No other project checkout, Ableton installation or phone app is needed.

## Start

Download this repository using **Code → Download ZIP**, extract it, and open a terminal in the extracted folder.

**macOS or Linux**

```sh
bash start.sh
```

**Windows**

```powershell
.\start.cmd
```

The launcher checks your computer, offers to install missing dependencies, and opens the tool in your browser. Keep the terminal open. First setup can take several minutes and may request your computer login password.

With Node 22 or newer installed, `npm start` runs the same launcher. There are no npm dependencies, so `npm install` is unnecessary. Python 3.10 or newer is required; setup can install it.

## Connect a phone

1. Connect the computer to your router by Ethernet. A USB Ethernet adapter works.
2. Share that Ethernet connection over Wi-Fi using your operating system’s hotspot settings. **Show me how** in the tool explains the steps for your computer.
3. Choose **Connect** on the computer and show the visitor the Wi-Fi notice.
4. Join the computer’s Wi-Fi from one phone. Open WhatsApp, Instagram, Google Maps or Spotify and interact with the app.

The circle appears when the phone sends internet traffic. Blue marks represent outgoing traffic; white marks represent incoming traffic. App and action labels are estimates.

| App | Instrument |
| --- | --- |
| WhatsApp | Piano |
| Instagram | Guitar |
| Google Maps | Drums |
| Spotify | Strings |

Use **Mute**, **Fullscreen** or **End** during a session. To try another phone, end the session, disconnect the first phone and start again. Only the first active phone is tracked; the operating system may allow additional devices to join.

Press **Ctrl+C** in the terminal to close the receiver. Turn off the hotspot separately when finished. The tool does not configure or reset your network settings.

## Requirements

- A computer with Ethernet internet access and a Wi-Fi adapter capable of hosting a hotspot.
- macOS Internet Sharing, Windows Mobile hotspot, or a Linux desktop using NetworkManager.
- Wireshark command-line tools and the operating system’s packet-capture support.
- A current browser with Web Audio and WebGL support. Chrome or Edge is recommended for testing.

The launcher supports Homebrew on macOS, WinGet on Windows, and apt/dnf on supported Linux distributions. On Windows, keep **TShark** and **Npcap** selected in the Wireshark installer and complete the driver’s own prompts. Windows and Linux hotspot capture remain experimental; driver support varies.

A phone on the router’s ordinary Wi-Fi does not pass through the computer. This edition requires the phone to join the computer’s shared Wi-Fi.

## Commands

Run these from the repository folder with Node 22 or newer:

```sh
node launcher.mjs setup --dry-run  # Inspect missing dependencies
node launcher.mjs setup            # Install missing dependencies
node launcher.mjs doctor           # Read-only dependency and network checks
node launcher.mjs --preview        # Open the interface without capture
node launcher.mjs --manual-notice  # Use the phone link without the Mac pop-up
node launcher.mjs --no-install     # Start with existing dependencies only
node launcher.mjs --port 61330     # Choose a local port
```

`bash start.sh` and `.\start.cmd` accept the same arguments and prepare Node when needed. `--yes` approves the dependency plan, but operating-system passwords and installer agreements still apply. Do not run the whole application with `sudo` or as administrator.

## Privacy

Traffic is processed locally, in bounded memory, and is not uploaded or saved as a packet recording. The tool does not decrypt encrypted messages, photos or passwords. It infers activity from observable traffic; VPNs, encrypted DNS, overlapping activity and app changes can reduce recognition.

Host controls listen on `127.0.0.1` and use a per-run token. During a session, a separate read-only page serves the Wi-Fi notice to visitors. It exposes no capture data or host controls. On macOS, the optional sign-in notice uses temporary, narrowly scoped packet-filter rules. The phone decides whether to open its sign-in window. The local notice address remains available if no pop-up appears.

Sessions end after two hours or about 90 seconds without browser heartbeats. No distance is measured. Musical controls that require a distance value use a fixed internal setting.

## Troubleshooting

- **Sharing is not ready:** confirm Ethernet is shared over Wi-Fi, then choose **Check again**.
- **No circle:** check that the phone has internet through the computer’s hotspot. Disconnect other devices and restart the session.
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
