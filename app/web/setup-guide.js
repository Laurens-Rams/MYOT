const launch = {darwin: 'bash start.sh', win32: '.\\start.cmd', linux: 'bash start.sh'};
export const systems = {darwin: 'macOS', win32: 'Windows', linux: 'Linux'};

export function sameWifiHelp(os) {
  const platform = {
    darwin: 'On Mac, use your normal Wi-Fi connection with Internet Sharing off. The helper saves the forwarding settings and restores them when you end the session. An existing IPv6 forwarding value of 1 is supported. Allow Local Network access in System Settings → Privacy & Security if macOS asks. Confirm participant consent, select the phone and enter your login password in the launcher if asked.',
    win32: 'On Windows, turn Mobile hotspot off. Install Wireshark with Npcap. Approve Npcap access if asked; installations restricted to administrators need an authorized administrator to approve access. Use the native Windows launcher, not WSL.',
    linux: 'On Linux, use the native Wi-Fi adapter, not a container or virtual/VPN interface. The launcher needs iproute2, ping, tcpdump and libpcap. Confirm participant consent, select the phone and enter your login password in the launcher if asked.'
  };
  return (platform[os] || 'Run the local tool on a Mac, Windows PC or native Linux computer.') +
    ' Keep IP and DNS on Automatic on the phone. Read its IP under iPhone: Settings → Wi-Fi → ⓘ, or Android: Settings → Network & internet/Connections → Wi-Fi → your network. No USB cable or phone app is needed.' +
    ' Guest/client isolation, protected neighbour tables, VPNs and some adapters can prevent this test. Use a network you manage; do not change a shared venue’s router settings without permission.' +
    ' IPv4 only leaves IPv6 unobserved. If IPv6 neighbours are missing, wake the phone and retry. End or Change device sends neighbour repair announcements; if phone internet does not return, disconnect and rejoin Wi-Fi. Device names and complete discovery are not guaranteed; large networks are scanned only around this computer plus cached neighbours.';
}

export function browserSystem(nav) {
  const ua = nav.userAgent || '';
  const platform = nav.userAgentData?.platform || nav.platform || '';
  if (nav.userAgentData?.mobile || /Android|iPhone|iPad|iPod|CrOS/i.test(ua) ||
      (/Mac/i.test(platform) && nav.maxTouchPoints > 1)) return '';
  if (/Win/i.test(platform)) return 'win32';
  if (/Mac/i.test(platform)) return 'darwin';
  if (/Linux/i.test(platform)) return 'linux';
  return '';
}

const hotspot = {
  darwin: [
    ['Open Internet Sharing', 'In System Settings, go to General → Sharing. Open the details beside Internet Sharing.'],
    ['Share Ethernet over Wi-Fi', 'Choose your Ethernet adapter under “Share your connection from”. Select Wi-Fi as the connection for other devices.'],
    ['Turn sharing on', 'In Wi-Fi Options, set the network name and password. Turn on Internet Sharing, then return here and choose Check again.']
  ],
  win32: [
    ['Open Mobile hotspot', 'Go to Settings → Network & internet → Mobile hotspot.'],
    ['Share Ethernet over Wi-Fi', 'Choose Ethernet under “Share my internet connection from” and Wi-Fi under “Share over”.'],
    ['Turn the hotspot on', 'Under Properties, check or edit the network name and password. Turn on Mobile hotspot, then return here and choose Check again.']
  ],
  linux: [
    ['Open Wi-Fi settings', 'Use a desktop with NetworkManager. In GNOME, open Settings → Wi-Fi, then open the menu in the upper right.'],
    ['Create the hotspot', 'Choose Turn On Wi-Fi Hotspot. Set or note the network name and password, then confirm. Other desktops may call this “Use as Hotspot”.'],
    ['Check the connection', 'Leave the wired connection active. Return here and choose Check again.']
  ]
};

export function setupProblem(info) {
  if (info.preview) return ['preview', 'Preview mode is on. Start the local tool to connect.'];
  if (info.ready) return ['ready', 'Your shared Wi-Fi is ready.'];
  const message = info.message || '';
  if (/no IPv4 address/i.test(message)) return ['address', 'The hotspot is still waiting for a network address.'];
  if (/Npcap cannot see/i.test(message)) return ['driver', 'Npcap cannot see the active hotspot.'];
  if (/install |missing|command-line tools/i.test(message)) return ['tools', 'The local packet reader needs setup.'];
  if (/permission|access denied|sudo|not permitted/i.test(message)) return ['permission', 'The packet reader needs permission.'];
  if (/one active|sharing bridge|turn on|NetworkManager desktop hotspot/i.test(message)) {
    const missing = {darwin: 'Internet Sharing is needed on this Mac.', win32: 'Mobile hotspot is needed on this PC.', linux: 'One active NetworkManager hotspot is needed.'};
    return ['sharing', missing[info.platform] || 'A shared Wi-Fi hotspot is needed.'];
  }
  if (/interface|ethernet address/i.test(message)) return ['adapter', 'The hotspot adapter is unavailable.'];
  return ['diagnose', 'The local tool could not verify the hotspot.'];
}

const terminal = {
  darwin: 'In Finder, right-click the folder containing start.sh and choose New Terminal at Folder under Services.',
  win32: 'Open the folder containing start.cmd in File Explorer. Type powershell in the address bar and press Enter.',
  linux: 'Open the folder containing start.sh in your file manager and choose Open in Terminal.'
};

export function guideFor(topic, os, detail = '') {
  if (topic === 'regular') return {title: 'Use your existing Wi-Fi', steps: [
    ['Stay on Wi-Fi', 'Keep your computer and phone on the same network.'],
    ['Choose Same Wi-Fi', 'Select your participating phone from the automatically refreshed list. No cable, phone app or manual IP change is needed. This is a ten-minute experimental session.'],
    ['Check this computer', sameWifiHelp(os)],
    ['Other connection options', 'An OpenWrt router with SSH access can also list its wireless devices.' +
      (os === 'darwin' || !os ? ' On a Mac with Xcode, a trusted iPhone can also connect by USB on any Wi-Fi.' : '')],
    ['Choose your device', 'Select your phone to start, then open an app on it.']
  ]};
  if (!systems[os]) return {title: 'Choose your computer', steps: []};
  const cmd = launch[os];
  const restart = ['Open the local tool', 'Run ', cmd, ' in the tool folder. Keep the terminal open and use the browser tab it opens.'];
  const recheck = ['Check the local tool', 'Return to the computer’s browser and choose Check again.'];
  const wired = ['Connect your computer', 'Plug your computer into the router with Ethernet. A USB Ethernet adapter works too.'];
  switch (topic) {
    case 'launch':
      return {title: 'Start the local tool', source: true, steps: [
        ['Open the tool folder', 'Extract the tool ZIP and open MindYourOwnTraffic. If you downloaded the whole GitHub project, open its browser-edition folder.'],
        ['Open a terminal', terminal[os]],
        ['Launch the tool', 'Run ', cmd, os === 'win32'
          ? '. Accept the setup prompts and keep TShark and Npcap selected in the Wireshark installer. The local browser tab opens when setup finishes.'
          : '. Follow the setup prompts and keep the terminal open. The tool opens a local browser tab.']
      ]};
    case 'preview':
      return {title: 'Leave preview mode', steps: [
        ['Close the preview', 'In the terminal that launched the preview, press Ctrl+C.'],
        restart
      ]};
    case 'ready':
      return {title: 'Connect one phone', steps: [
        ['Start the session', 'Close this guide and choose Connect on the computer to start the circle and sound.'],
        ['Join the shared Wi-Fi', 'On your phone, open Wi-Fi settings and join the network created by this computer.'],
        ['Open an app', 'Try WhatsApp, Instagram, Google Maps or Spotify. The circle responds when your phone sends or receives traffic.']
      ]};
    case 'sharing':
      return {title: 'Set up shared Wi-Fi', steps: [wired, ...hotspot[os]]};
    case 'address':
      return {title: 'Wait for the hotspot', steps: [
        ['Give the hotspot a moment', 'Leave sharing on while the computer assigns its network address.'], recheck,
        ['If it still has no address', 'Turn the hotspot off and back on, then choose Check again.']
      ]};
    case 'driver':
      return {title: 'Check the hotspot driver', steps: [
        ['Restart the hotspot', 'In Settings → Network & internet → Mobile hotspot, turn sharing off and back on.'], recheck,
        ['Check Npcap', 'If the problem remains, check the Wireshark installation includes Npcap. Some Wi-Fi drivers cannot expose the hotspot to Npcap.']
      ]};
    case 'tools':
      return {title: 'Set up the packet reader', steps: [
        ['Stop the launcher', 'Return to its terminal and press Ctrl+C.'],
        ['Install missing tools', 'From the tool folder, run ', cmd + ' setup', os === 'win32' ? '. Include TShark and Npcap when the Wireshark installer opens.' : '. Confirm the installation prompts.'],
        restart
      ]};
    case 'permission':
      return {title: 'Allow the packet reader', steps: [
        ['Restart the launcher', 'In its terminal, press Ctrl+C. Start it again with ', cmd, '.'],
        ['Check capture access', os === 'win32'
          ? 'Check that Npcap is installed and its settings allow your Windows account to capture.'
          : 'If the launcher asks, enter your computer login password in the terminal.'],
        ['Return to the tool', 'Use the browser page opened by the launcher.']
      ]};
    case 'offline':
    case 'engine':
      return {title: 'Reopen the local tool', steps: [
        ['Check the terminal', 'If the launcher is open, check its last message and leave it running.'],
        ['Open the current page', 'Use the local address printed in the terminal. If the launcher has stopped, run ', cmd, ' again from the tool folder.']
      ]};
    default:
      return {title: 'Check the hotspot', steps: [
        ['Check the sharing settings', detail || 'Make sure your hotspot shares the wired connection over Wi-Fi.'],
        ['Read the setup check', 'In a terminal in the tool folder, run ', cmd + ' doctor', '. It lists the hotspot, capture driver and installed tools.'],
        recheck
      ]};
  }
}
