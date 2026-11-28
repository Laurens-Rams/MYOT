# Installation and distribution notes

## Same Wi-Fi without a cable · experimental

Use **Router Wi-Fi → Choose device → Same Wi-Fi** for one participating phone on the computer’s ordinary Wi-Fi. No router SSH access is required. This is targeted ARP/NDP redirection in a separate helper process. macOS reuses the original installation’s kernel-forwarding and restoration modules; Windows and Linux use the bounded userspace relay. The repaired browser integration still needs physical-phone verification on each intended host/router combination.

| Host | Required setup | Limitations |
| --- | --- | --- |
| macOS, Intel or Apple Silicon | Ordinary Wi-Fi is the default route; Internet Sharing off; system tcpdump/libpcap; approve sudo in the launcher; allow Local Network access if requested | macOS privacy policy, VPN routes and Wi-Fi driver restrictions can block capture or injection |
| Windows, x64/ARM64 where the installed driver matches Python | Ordinary physical Wi-Fi adapter; Wireshark/TShark/dumpcap and Npcap; Mobile hotspot off; approve Npcap’s access prompt if shown | Npcap/adapter architecture and policy matter; not WSL; managed accounts may lack capture access |
| Native Linux | Wi-Fi is the default route; Python, TShark, tcpdump/libpcap, iproute2 and ping; sudo for the helper | No container/WSL/virtual-interface fallback; NetworkManager is not required for this mode; an already forwarding host is rejected |
| iPhone, Android and other participants | Same Wi-Fi; ordinary Automatic IP and DNS settings; select the consenting device on the host | No phone application or USB cable; discovery and app-recognition coverage vary; these are participants, not supported host computers |

Run `bash start.sh --same-wifi` or `.\start.cmd --same-wifi`. `setup --same-wifi --dry-run` shows the package plan. Linux installs `iputils-ping` on Debian/Ubuntu or `iputils` on Fedora when needed. No new Python/npm runtime dependency is introduced; the helper uses the system libpcap/Npcap already supplied with the capture tools. On other distributions, install the listed tools yourself. Do not run the browser server as root or administrator.

Opening the picker starts a bounded, leased discovery pass: IPv4 probes over at most the local /24 plus cached peers (maximum 512 addresses), and one IPv6 all-nodes echo probe per 30 seconds when IPv6 is present. It stops when the view stops renewing its lease. Cached neighbours can be stale; response ordering is not app activity, distance or exact association time. Selection is tied to the IP, MAC and network signature and checked again in the helper before any announcement. There is no automatic choice of an arbitrary device.

The relay opens only Ethernet **PCAP 2.4**, link type **EN10MB / 1**, with **262144-byte** bounded snapshots. The worker rejects cooked, monitor-mode, PCAPNG and oversized captures. Windows uses `dumpcap -P`; Mac/Linux use tcpdump with an explicit Wi-Fi interface. Capture/injection must be ready before neighbour changes begin. Only the selected phone’s Internet path enters the activity reader, with one phone-facing copy per packet. Data stays in bounded queues and is not saved as a PCAP. A per-host lock prevents overlapping relay sessions. On macOS, forwarding and redirect flags are temporarily changed and their original values restored; IPv6 forwarding already enabled is supported. Windows/Linux do not change OS forwarding flags. Same Wi-Fi does not change DNS, DHCP, certificates, firewall rules or default routes.

IPv4 and IPv6 have separate observed-direction counts. IPv6 uses the phone’s observed link-local neighbour and learns at most eight addresses from its selected Ethernet sender; a missing neighbour fails the dual-family start with guidance. IPv4-only mode explicitly leaves IPv6 outside capture. Counts represent observed forwarding attempts, not proof of delivery, complete coverage or accuracy. Bounded queue overflow is exposed as missed packets. High traffic can exceed the userspace relay’s capacity; this needs real throughput testing.

The helper stops on End, input EOF, ten seconds without the parent heartbeat, a network/device-identity change, or a ten-minute limit. It sends genuine neighbour repair announcements before closing the reader, and reports a cleanup receipt. A confirmed forced reader exit is a warning; failed restoration remains an error and blocks switching. Failure before the armed marker made no neighbour changes. Remote neighbour caches cannot be read back, so successful local cleanup is not proof of restored browsing. Disconnect/rejoin the phone’s Wi-Fi if browsing does not recover. Killing the helper forcibly or losing power cannot guarantee repair announcements.

Guest/client isolation, dynamic ARP inspection, protected neighbour tables, VPNs and drivers that reject Ethernet injection can prevent this mode. The tool does not disable those protections. Physical-phone verification on all three operating systems is still pending. See [the safety and performance audit](AUDIT-2026-11-28.md) for measured tests and the hardware validation still required.

Consent is an operator confirmation, not a technical proof that another person agreed. Device names are announcements, not authenticated identities. The application’s local token and command whitelist protect its browser controls; they do not stop an administrator from altering this downloadable source or using separately installed packet tools. For Windows, enable Npcap’s **Restrict Npcap driver's access to Administrators only** installer option, particularly on a shared computer. The application itself still runs as the normal user. See [Npcap’s explanation of admin-only access](https://npcap.com/guide/npcap-users-guide.html#npcap-installation-options).

References: [Npcap installation and per-process access](https://npcap.com/guide/npcap-users-guide.html), [dumpcap formats and link types](https://www.wireshark.org/docs/man-pages/dumpcap.html), [tcpdump capture options](https://www.tcpdump.org/manpages/tcpdump.1.html).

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
