"""Read-only installation checks. No capture, permission changes or installations."""
import json
import os
import shutil
import subprocess
import ctypes.util
from pathlib import Path
import sys
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE/'app'),str(HERE/'lab')]
from platform_capture import executable,windows_topology,mac_capture_access,linux_topology

def inspect():
    checks=[dict(id='python',label='Python',ok=sys.version_info>=(3,10),required=True,message=sys.version.split()[0])]
    tshark=executable('tshark')
    checks.append(dict(id='wireshark',label='Wireshark tools',ok=bool(tshark),required=True,message='Installed' if tshark else 'Install Wireshark with its command-line tools from https://www.wireshark.org/download.html'))
    router_tools = bool(tshark and shutil.which('ssh'))
    pcap = bool((Path(os.environ.get('SystemRoot','C:/Windows'))/'System32/Npcap/wpcap.dll').is_file()) if sys.platform=='win32' else bool(ctypes.util.find_library('pcap'))
    same_tools=bool(tshark and pcap and (executable('dumpcap') if sys.platform=='win32' else executable('tcpdump'))
                    and (sys.platform!='linux' or executable('ip') and executable('ping')))
    checks.append(dict(id='same_wifi',label='Same Wi-Fi · experimental',ok=same_tools,required=False,
        message='Tools found. Choose Same Wi-Fi to check the adapter and select one participating phone.' if same_tools else
                'Run the launcher with --same-wifi to install local capture tools. Windows also needs Npcap.'))
    checks.append(dict(id='router', label='Router Wi-Fi', ok=router_tools, required=False,
                       message='Reader installed. Choose your router in the browser to check its connection.'
                       if router_tools else 'Install OpenSSH and TShark to read from an OpenWrt router.'))
    iphone_tools = False
    if sys.platform=='darwin':
        from iphone_wifi import RVI
        iphone_tools = bool(tshark and Path(RVI).is_file() and Path('/usr/bin/xcrun').is_file())
        checks.append(dict(id='iphone', label='iPhone via USB', ok=iphone_tools, required=False,
                           message='Apple device tools found. Choose a trusted iPhone in the browser.'
                           if iphone_tools else 'Install and open Xcode once, then reconnect your iPhone.'))
    if sys.platform=='win32':
        present=bool(executable('dumpcap'))
        checks.append(dict(id='dumpcap',label='Packet reader',ok=present,required=True,message='Installed; Npcap is also required' if present else 'Install Wireshark with Npcap and command-line tools.'))
        npcap=(Path(os.environ.get('SystemRoot','C:/Windows'))/'System32/Npcap/wpcap.dll').is_file()
        checks.append(dict(id='npcap',label='Npcap',ok=npcap,required=True,message='Installed' if npcap else 'Run myot setup and include Npcap in the Wireshark installer.'))
    if sys.platform.startswith('linux'):
        for name in ['tcpdump','nmcli','ip']:
            checks.append(dict(id=name,label=name,ok=bool(executable(name)),required=True,message='Installed' if executable(name) else 'Missing: '+name+'. Run myot setup.'))
    try:
        if sys.platform=='win32':windows_topology()
        elif sys.platform=='darwin':
            from receiver import topology
            topology()
        elif sys.platform.startswith('linux'):linux_topology()
        else:raise ValueError('This pilot supports macOS, Windows and Linux with NetworkManager.')
        checks.append(dict(id='sharing',label='Shared Wi-Fi',ok=True,required=False,message='One downstream sharing interface found'))
    except (ValueError,OSError,RuntimeError,subprocess.SubprocessError) as e:
        checks.append(dict(id='sharing',label='Shared Wi-Fi',ok=False,required=False,message=str(e)))
    access=mac_capture_access() if sys.platform=='darwin' else 'sudo' if sys.platform.startswith('linux') else 'driver'
    checks.append(dict(id='access',label='Capture access',ok=access=='direct',required=False,
                       message='Already available to your account; no sudo needed' if access=='direct' else
                       'Selecting a local packet reader can ask for your computer login password' if access=='sudo' else 'Provided by Npcap; depends on its installation settings'))
    dependencies=all(c['ok'] for c in checks if c['required'])
    return dict(checks=checks,capture_access=access,dependencies_ready=dependencies,
                router_tools=router_tools, iphone_tools=iphone_tools, same_wifi_tools=same_tools,
                ready=dependencies and all(c['ok'] for c in checks if c['id']=='sharing'))

if __name__=='__main__':print(json.dumps(inspect()))
