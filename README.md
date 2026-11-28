# Mind Your Own Traffic

Turn one phone’s network activity into a circle of light and music.

Created by [Laurens Art Ramsenthaler](https://laurens.art/), MSc Creative Computing, UAL Creative Computing Institute.

This repository contains the standalone browser edition. It includes the local receiver, traffic readers, visuals and instruments. No other project checkout, Ableton installation or phone app is needed.

## Start

Download **Code → Download ZIP** and extract the folder. Open **Start-Mac.command** on macOS or **Start-Windows.cmd** on Windows. On Linux run `bash start.sh`. The launcher offers to install missing tools and opens MYOT in your browser. Keep the launcher open while you play.

## Connect your phone

| Connection | In the browser |
| --- | --- |
| Same ordinary Wi-Fi · no cable | Choose **Router Wi-Fi → Choose device → Same Wi-Fi**. Keep the computer and your participating phone on the same network, wake the phone and select its name, checking the address underneath. Experimental on macOS, Windows and native Linux; some networks/adapters block it. |
| Home Wi-Fi and an iPhone | On a Mac with Xcode’s device tools, keep the phone on Wi-Fi, plug it in by USB and tap **Trust**. Choose **Router Wi-Fi → Choose device → iPhone via USB**, then select your phone. |
| Wi-Fi router you manage | With a supported OpenWrt router, choose **Router Wi-Fi → Choose device → OpenWrt router**. Confirm the router address and select your phone from the wireless device list. The router needs SSH key access and tcpdump. |
| Computer hotspot | Share Ethernet over Wi-Fi on the computer. Choose **Computer hotspot → Connect**, show the visitor the Wi-Fi notice and join the hotspot from one phone. **Show me how** gives the steps for your system. |

Open an app on the phone. The circle appears when the phone sends internet traffic. Blue marks represent outgoing traffic; white marks represent incoming traffic. App and action labels are estimates.

### Same Wi-Fi: quick setup

1. Join the same ordinary Wi-Fi on the computer and phone. Turn the computer’s hotspot/Internet Sharing off. Leave the phone’s IP and DNS on **Automatic**.
2. Launch with `bash start.sh --same-wifi` on Mac/Linux, or `.\start.cmd --same-wifi` on Windows. Missing dependencies are offered for installation. Keep the launcher open.
3. Open **Router Wi-Fi → Choose device → Same Wi-Fi**. Devices appear automatically, with advertised names first and addresses underneath. The Mac first asks for each device’s own advertised name with a short multicast query, then falls back to the network resolver. Display names omit domain suffixes and turn hostname separators into spaces, for example Ipad.mynet becomes iPad and Laurens-iPhone.local becomes Laurens iPhone. Four devices are queried concurrently and results are cached for two minutes. Devices that publish no name appear as **Unnamed device**. Read your phone’s IP under iPhone **Settings → Wi-Fi → ⓘ**, or Android **Wi-Fi → your network → Details**; wording varies by manufacturer.
4. Tick the participant-consent checkbox, then select your phone. On Mac/Linux, approve capture in the launcher with your login password. On Windows, approve any Npcap request. Use only a network you are allowed to test and a phone whose owner has agreed.
5. Use an app. The status shows which IPv4/IPv6 directions were observed. **End** or **Change device** stops the relay and sends restoration announcements. A session lasts at most ten minutes. If browsing fails afterwards, disconnect and rejoin that Wi-Fi.

**Connection help** in the picker gives the settings for your computer. Windows needs Wireshark + Npcap; Linux needs native Wi-Fi, tcpdump/libpcap, iproute2 and ping. The phone does not need an app, cable, certificate or a manual gateway. An ordinary webpage alone cannot capture this traffic: the local launcher must stay running.

On macOS, the helper uses the original installation’s kernel-forwarding method, with temporary forwarding/redirect settings restored after the session. IPv6 forwarding already enabled is supported.

Keep **IPv4 + IPv6** selected normally. If IPv6 neighbours cannot be found, wake the phone and retry. **IPv4 only** is an explicit partial test: IPv6 traffic may bypass the tool. Guest/client isolation, neighbour protections, VPNs and unsupported adapters can prevent the connection. The list can include computers or wired devices; it is not a complete router association list, and response time does not prove when a phone joined. Hostnames are not guaranteed. Large networks are probed only near the computer’s address plus cached neighbours.

| App | Instrument |
| --- | --- |
| WhatsApp | Piano |
| Instagram | Guitar |
| Google Maps | Drums |
| Spotify | Strings |

Use **Mute**, **Fullscreen** or **End** during a session. **Change device** finishes the current connection and opens a refreshed picker on Router Wi-Fi. On a computer hotspot, the first active phone owns the session. End the session and disconnect that phone before trying another.

Press **Ctrl+C** in the launcher to close MYOT. Turn off a computer hotspot separately when finished.

## Requirements

Use a current browser with Web Audio and WebGL. The launcher prepares Node, Python and the Wireshark tools. Direct router access works from macOS, Windows and Linux. The USB iPhone option uses Apple’s tools on macOS. The computer hotspot option needs Ethernet and a Wi-Fi adapter that can host a hotspot. Windows hotspot capture uses Npcap. Linux hotspot capture uses NetworkManager. Driver support varies.

The browser reduces decorative graphics when drawing becomes slow, limits large-display pixel allocations and loads piano histories only when needed. Overloaded traffic processing ends the session and restores the connection instead of keeping the relay active without analysis. These controls help on smaller computers; a minimum hardware specification has not yet been established. [Safety and performance audit, including the compatibility limits](AUDIT-2026-11-28.md).

## Commands

Run these from the repository folder with Node 22 or newer:

```sh
node launcher.mjs setup --dry-run  # Inspect missing dependencies
node launcher.mjs setup            # Install missing dependencies
node launcher.mjs doctor           # Read-only dependency and network checks
node launcher.mjs --preview --chrome  # See the interface in Chrome without capture
node launcher.mjs --router         # Set up only the tools for direct router access
node launcher.mjs --same-wifi      # Cable-free ordinary Wi-Fi (experimental)
node launcher.mjs --manual-notice  # Use the phone link without the Mac pop-up
node launcher.mjs --no-install     # Start with existing dependencies only
node launcher.mjs --port 61330     # Choose a local port
```

`bash start.sh` and `.\start.cmd` accept the same arguments and prepare Node when needed. `--yes` approves the dependency plan, but operating-system passwords and installer agreements still apply. Do not run the whole application with `sudo` or as administrator.

## Privacy

Traffic is processed locally, in bounded memory, and is not uploaded or saved as a packet recording. The tool does not decrypt encrypted messages, photos or passwords. It infers activity from observable traffic; VPNs, encrypted DNS, overlapping activity and app changes can reduce recognition.

Host controls listen on `127.0.0.1` and use a per-run token. During a computer hotspot session, a separate read-only page serves the Wi-Fi notice to visitors. It exposes no capture data or host controls. On macOS, the optional sign-in notice uses temporary, narrowly scoped packet-filter rules. The phone decides whether to open its sign-in window. The local notice address remains available if no pop-up appears.

Same-Wi-Fi sessions end after ten minutes and the relay stops after ten seconds without its parent heartbeat. Other connection modes end after two hours. The browser session lease ends after about 90 seconds without browser heartbeats. No distance is measured. Musical controls that require a distance value use a fixed internal setting.

The consent button requires the operator’s confirmation; it cannot verify another person’s agreement or prevent an administrator from modifying the code. Use current capture tools and keep the main application unprivileged. A forced helper kill or power loss can prevent cleanup; successful local restoration also cannot prove that the phone and router accepted repair announcements.

## Troubleshooting

- **Computer hotspot needs setup** — confirm Ethernet is shared over Wi-Fi, then choose **Check again**.
- **Same Wi-Fi lists no phone** — wake it, confirm the same network, and check its IP. Client isolation or the computer VPN may prevent discovery. On a managed network, use the direct-router or hotspot option rather than changing its protections.
- **IPv6 neighbours missing** — wake the phone and wait for the list to refresh. IPv4-only mode is partial, not a fix for missing IPv6 coverage.
- **Same Wi-Fi shows only one direction or no traffic** — the router/adapter may reject the temporary neighbour mappings. End the session and use another connection option. This method is not guaranteed on every Wi-Fi.
- **End could not confirm cleanup** — allow it to finish, then retry End. If it still fails, disconnect and rejoin the phone’s Wi-Fi, then close and relaunch the tool before reconnecting.
- **Waiting for traffic** — open an app on the selected phone with Wi-Fi enabled. In router mode check the phone is on that router’s main Wi-Fi. For a computer hotspot, check it has internet through the computer.
- **No sound:** check browser sound permission, the mute button and the computer’s output volume.
- **Windows capture fails:** run setup again and include Npcap. Some drivers do not expose Mobile hotspot traffic to Npcap.
- **Linux capture fails:** Same Wi-Fi needs a native Wi-Fi adapter and IP/ping/capture tools; Computer hotspot needs one active NetworkManager hotspot with shared IPv4. Use the native desktop, not WSL or a container.
- **An installer fails:** resolve its reported error and run setup again. Already installed dependencies are reused.

## Development

```sh
node package-check.mjs
python3 -B -m unittest discover -s tests -p 'test_*.py'
node tests/test_cli.mjs
```

The checks cover capture fixtures, setup, HTTP boundaries, visitor notices and package structure. Same-Wi-Fi tests cover Mac/Windows/Linux topology fixtures, one-device filtering, IPv4/IPv6 direction, bounded Ethernet PCAP, identity changes and cleanup errors. This browser-edition relay has not yet been tested with physical phones on any platform; the earlier full-app Mac experiment used a different forwarding implementation. No claim of universal router compatibility, delivery completeness or detection accuracy is made. Clean-machine installs and real Windows/Linux sessions still need testing.

See [INSTALLATION.md](INSTALLATION.md) for capture and dependency details, [SOUND-NOTES.md](SOUND-NOTES.md) for the instruments, and [NOTICE.md](NOTICE.md) for third-party material.
