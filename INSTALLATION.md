# Installation and distribution notes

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

## Capture contract

The downstream phone-facing interface is explicitly selected. Capture must be classic **PCAP 2.4**, Ethernet link type **1 / EN10MB**, with a snapshot bound of **262144 bytes**. Windows dumpcap uses `-P`; tcpdump produces classic PCAP. Header validation rejects cooked, radiotap, pcapng and excessive snapshots. There is no `any` or monitor-mode fallback.

On macOS, existing BPF access is reused; otherwise tcpdump uses sudo and drops to the login user using `-Z`. The optional automatic Mac join notice also requires authorization. Linux uses the same privileged-open/user-drop pattern. The CLI keeps that terminal's existing sudo authorization fresh only while it is running. Windows uses Npcap's configured capture access. The HTTP server, packet analysis and audio app run as the normal user. Never run the entire app with sudo.

A first active phone owns the session. Later phones are ignored until End/reset. Payload bytes are bounded in memory, fed to metadata readers, and not recorded to disk. This does not stop packet bytes containing protocol headers and any plaintext from passing through memory. The app does not decrypt encrypted content.

Capture access, successful installation and detection quality are different checks. A supported package manager does not prove a Wi-Fi driver exposes hotspot packets. The runtime validates format and stops on topology change.

## Visitor Wi-Fi notice

After Connect, a separate HTTP listener serves the notice on the hotspot’s downstream address. The host controls keep their loopback address and per-run token. The normal guest address uses port 61341 and the host displays the actual port if another process occupies it. If the host firewall prompts, allow the guest listener on the hotspot for phone access. The guest view has no fields for credentials or personal information.

On macOS the optional automatic notice uses a temporary PF anchor for up to 75 seconds on the active Internet Sharing bridge. It selects cleartext Wi-Fi connectivity-check destinations resolved for Apple and Android. The listener checks the host and path. An unrelated HTTP request to a shared destination address releases the rule and may need one retry. HTTPS and DNS keep their normal route. Continue, End, launcher exit and the independent timeout release the temporary rule. The guest address stays available while the session is running.

Use `--manual-notice` to skip automatic opening on a Mac. Windows and Linux use the guest address. Phones decide whether to display and close their own Wi-Fi sign-in window. [Apple’s captive network guidance](https://developer.apple.com/news/?id=q78sq5rv)

## Package

Run directly from the repository root. All runtime source and assets are included. `node package-check.mjs` checks the package before `npm pack` creates an installable archive. The npm package remains private to avoid accidental registry publication.

The host interface and control API run locally. `node launcher.mjs --preview` opens the interface without capture. A live phone session requires the normal launcher and a configured hotspot.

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
