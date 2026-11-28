# Installation and distribution notes

## Use an existing Wi-Fi network

**Any home router with an iPhone and Mac.** Install and open Apple’s Xcode once. Unlock the iPhone, connect it to the Mac with a USB data cable, and trust the pairing in Finder and on the phone. In MYOT choose **Router Wi-Fi → Choose device → iPhone via USB**. Select the phone by name. Internet traffic still travels by Wi-Fi. Apple’s Remote Virtual Interface supplies the selected device’s Wi-Fi frames over the cable. MYOT closes the interface it created when the session ends. [Apple’s packet trace documentation](https://developer.apple.com/documentation/network/recording-a-packet-trace)

**Wireless devices from the router.** Use the main Wi-Fi of an OpenWrt router you administer. Its LAN must expose the Wi-Fi access point on its LAN bridge. The router needs `iw`, `tcpdump`, and SSH key access for `root` from the computer. Verify the router’s SSH host key and test your existing key login once. Enter its private IPv4 address in **Router Wi-Fi → Choose device → Wi-Fi router**. The list refreshes while open. It uses current wireless associations, with names from the router’s DHCP leases. The selected phone is filtered at the router and checked again on the computer. Some routers use hardware acceleration that bypasses this capture point. Use the USB iPhone or computer hotspot option if the phone generates traffic but the circle stays idle. [OpenWrt’s connected clients guide](https://openwrt.org/faq/how_to_get_a_list_of_connected_clients)

The router connection uses OpenSSH on the computer. `bash start.sh --router` (Windows `.\start.cmd --router`) skips local hotspot dependency checks. A router that only offers a device list cannot supply the packet timing needed for music.

## Package design

The same CLI runs from the downloadable folder or npm. It detects OS and CPU, checks executables, plans only missing dependencies, asks once before installing, stops on failures, and checks dependencies again afterward. Help/version need no Python. `doctor` is read-only and does not request capture access. `setup --dry-run` performs executable/version probes only.

Normal launch invokes setup when dependencies are missing. npm installation itself does not run system installers.

| System | Dependency route | Capture route |
| --- | --- | --- |
| macOS arm64/x64 | Homebrew: `python`, `wireshark`; system tcpdump | Active Internet Sharing AP bridge; tcpdump |
| Windows arm64/x64 | WinGet: `Python.Python.3.13`, `WiresharkFoundation.Wireshark` with interactive Npcap setup | Wi-Fi Direct hotspot adapter matched by GUID; dumpcap |
| Ubuntu/Debian family arm64/x64 | apt: `python3`, `tshark`, `tcpdump`, `iproute2` as needed | Active NetworkManager AP with `ipv4.method=shared`; tcpdump |
| Fedora arm64/x64 | dnf: `python3`, `wireshark-cli`, `tcpdump`, `iproute` as needed | Same NetworkManager requirement |
| Other Linux | Existing dependencies can be used; no automatic package installer | Same NetworkManager requirement |

Homebrew's own current platform requirements apply, especially on older/Intel Macs. Linux assumes NetworkManager is already managing the desktop; setup will not install or enable a different network manager and potentially disturb the uplink. Package managers may update dependency packages as part of resolving an installation.

The ZIP bootstrap reuses Node 22+ when found. Otherwise, macOS/Linux download the official Node 24 LTS archive over HTTPS, validate SHA-256 against the official checksum index, and extract it into the user's cache. This is a checksum check, not independent signature verification. The exact version from the checksum index is used to avoid a moving-release race. Windows uses the signed Node LTS installer through WinGet. The npm route assumes Node is already installed.

No runtime is silently downloaded during `npm install`. The launcher leaves saved hotspot and DNS configuration, the login shell, BPF permissions, group membership and sudoers settings as they are. The optional Mac phone notice uses temporary, scoped packet-filter rules during the joining window. OS package managers and the official driver installers retain their own standard prompts and changes.

## Computer hotspot capture

The downstream phone-facing interface is explicitly selected. Capture must be classic **PCAP 2.4**, Ethernet link type **1 / EN10MB**, with a snapshot bound of **262144 bytes**. Windows dumpcap uses `-P`; tcpdump produces classic PCAP. Header validation rejects cooked, radiotap, pcapng and excessive snapshots. There is no `any` or monitor-mode fallback.

On macOS, existing BPF access is reused; otherwise tcpdump uses sudo and drops to the login user using `-Z`. The optional automatic Mac join notice also requires authorization. Linux uses the same privileged-open/user-drop pattern. The CLI keeps that terminal's existing sudo authorization fresh only while it is running. Windows uses Npcap's configured capture access. The HTTP server, packet analysis and audio app run as the normal user. Never run the entire app with sudo.

On a computer hotspot, the first active phone owns the session. Later phones are ignored until End/reset. Payload bytes are bounded in memory, fed to metadata readers, and not recorded to disk. This does not stop packet bytes containing protocol headers and any plaintext from passing through memory. The app does not decrypt encrypted content.

Capture access, successful installation and detection quality are different checks. A supported package manager does not prove a Wi-Fi driver exposes hotspot packets. The runtime validates format and stops on topology change.

## Visitor Wi-Fi notice

On a computer hotspot, a separate HTTP listener serves the notice on the hotspot’s downstream address. The host controls keep their loopback address and per-run token. The normal guest address uses port 61341 and the host displays the actual port if another process occupies it. If the host firewall prompts, allow the guest listener on the hotspot for phone access. The guest view has no fields for credentials or personal information.

On macOS the optional automatic notice uses a temporary PF anchor for up to 75 seconds on the active Internet Sharing bridge. It selects cleartext Wi-Fi connectivity-check destinations resolved for Apple and Android. The listener checks the host and path. An unrelated HTTP request to a shared destination address releases the rule and may need one retry. HTTPS and DNS keep their normal route. Continue, End, launcher exit and the independent timeout release the temporary rule. The guest address stays available while the session is running.

Use `--manual-notice` to skip automatic opening on a Mac. Windows and Linux use the guest address. Phones decide whether to display and close their own Wi-Fi sign-in window. [Apple’s captive network guidance](https://developer.apple.com/news/?id=q78sq5rv)

## Package

Run directly from the repository root. All runtime source and assets are included. `node package-check.mjs` checks the package before `npm pack` creates an installable archive. The npm package remains private to avoid accidental registry publication.

The host interface and control API run locally. `node launcher.mjs --preview` opens the interface without capture. For a live session use the normal launcher and choose a connection in the browser.

## References

- [Playwright browser/system dependency installation](https://playwright.dev/docs/browsers): explicit `install`/`install-deps` commands, including `--with-deps`.
- [npm package bin documentation](https://docs.npmjs.com/cli/v12/configuring-npm/package-json/): executable command shims.
- [Homebrew installation](https://docs.brew.sh/Installation) and [Wireshark formula](https://formulae.brew.sh/formula/wireshark): official installer and CLI tools.
- [WinGet install](https://learn.microsoft.com/en-us/windows/package-manager/winget/install): exact IDs, sources and interactive installation.
- [Official Python WinGet manifest](https://github.com/microsoft/winget-pkgs/tree/master/manifests/p/Python/Python/3/13) and [Wireshark manifest](https://github.com/microsoft/winget-pkgs/tree/master/manifests/w/WiresharkFoundation/Wireshark): package identifiers.
- [Wireshark Windows installation](https://www.wireshark.org/docs/wsug_html_chunked/ChBuildInstallWinInstall.html): bundled Npcap; silent Wireshark install does not install Npcap.
- [Node downloads](https://nodejs.org/en/download): official prebuilt distributions and checksum guidance.
- [Fedora wireshark-cli](https://packages.fedoraproject.org/pkgs/wireshark/wireshark-cli/) and [NetworkManager settings](https://networkmanager.dev/docs/api/latest/nm-settings-nmcli.html): package identity, AP mode and shared IPv4.
- [Apple Internet Sharing](https://support.apple.com/guide/mac-help/share-the-internet-connection-on-your-mac-mchlp1540/mac) and [Windows Mobile hotspot](https://support.microsoft.com/en-us/windows/use-your-windows-device-as-a-mobile-hotspot-c89b0fad-72d5-41e8-f7ea-406ad9036b85): OS setup references.
