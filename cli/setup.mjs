import {spawnSync, spawn} from 'node:child_process';
import {existsSync, readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {join, delimiter} from 'node:path';
import {tmpdir, release} from 'node:os';
import {createInterface} from 'node:readline/promises';

// No npm lifecycle installer. Only `setup` and the first normal launch install.
// Paths are process-local; no shell profiles, services or network settings are edited.
export function environment(env=process.env, platform=process.platform) {
  const extra=platform==='win32'
    ? [join(env.ProgramFiles||'C:/Program Files','Wireshark'),join(env.ProgramFiles||'C:/Program Files','nodejs'),
       join(env.LOCALAPPDATA||'','Programs/Python/Python313'),join(env.LOCALAPPDATA||'','Programs/Python/Launcher')]
    : ['/opt/homebrew/bin','/usr/local/bin','/Applications/Wireshark.app/Contents/MacOS','/usr/sbin','/sbin'];
  return {...env,PATH:[env.PATH||env.Path||'',...extra].filter(Boolean).join(platform==='win32'?';':delimiter),PYTHONDONTWRITEBYTECODE:'1'};
}
export function findPython(env=environment(), platform=process.platform) {
  const choices=platform==='win32'?[['py',['-3']],['python',[]],['python3',[]]]:[['python3',[]],['python',[]]];
  for(const [command,args] of choices){
    const r=spawnSync(command,[...args,'-B','-c','import sys; print(sys.executable); sys.exit(0 if sys.version_info >= (3,10) else 1)'],{env,encoding:'utf8',timeout:5000});
    if(r.status===0&&r.stdout.trim())return {command:r.stdout.trim(),args:[]};
  }
  return null;
}
const has=(command,args,env)=>spawnSync(command,args,{env,encoding:'utf8',timeout:8000}).status===0;
export function parseOsRelease(raw){
  return Object.fromEntries(raw.split('\n').map(l=>l.match(/^([A-Z_]+)=["']?([^"']*)["']?$/)).filter(Boolean).map(m=>[m[1],m[2]]));
}
export function inspectDependencies(platform=process.platform,env=environment()){
  let distro={};
  if(platform==='linux')try{distro=parseOsRelease(readFileSync('/etc/os-release','utf8'));}catch{}
  const python=findPython(env,platform);
  const npcap=platform!=='win32'||existsSync(join(env.SystemRoot||'C:/Windows','System32/Npcap/wpcap.dll'));
  return {platform,arch:process.arch,distro,python:!!python,pythonExecutable:python,
    tshark:has('tshark',['--version'],env),
    dumpcap:platform!=='win32'||has('dumpcap',['--version'],env),npcap,
    tcpdump:platform==='win32'||has(platform==='darwin'?'/usr/sbin/tcpdump':'tcpdump',['--version'],env),
    nmcli:platform!=='linux'||has('nmcli',['--version'],env),ip:platform!=='linux'||has('ip',['-Version'],env),
    ping:platform!=='linux'||has('ping',['-V'],env),
    brew:platform==='darwin'&&has('brew',['--version'],env),
    winget:platform==='win32'&&has('winget',['--version'],env),
    isolated:platform==='linux'&&(/microsoft/i.test(release())||existsSync('/.dockerenv'))};
}
export function dependencyPlan(s,{preview=false,routerOnly=false,sameWifiOnly=false}={}){
  if(!['darwin','win32','linux'].includes(s.platform))throw Error(`Unsupported system: ${s.platform}. Use macOS, Windows, or a Linux desktop with NetworkManager.`);
  if(!['arm64','x64'].includes(s.arch))throw Error(`This pilot supports x64 and arm64 computers; found ${s.arch}.`);
  if(s.isolated&&!preview&&!routerOnly)throw Error('Live capture needs the host computer. WSL and containers cannot use this hotspot path; run on Windows or the Linux desktop.');
  const need=preview?(!s.python?['python']:[]):['python','tshark',...(routerOnly?[]:s.platform==='win32'?['dumpcap','npcap']:['tcpdump']),...(!routerOnly&&s.platform==='linux'?[...(sameWifiOnly?[]:['nmcli']),'ip','ping']:[])].filter(k=>!s[k]);
  const steps=[];const add=(label,command,args)=>steps.push({label,command,args});
  if(!need.length)return steps;
  if(s.platform==='darwin'){
    if(need.includes('tcpdump'))throw Error('The macOS system tcpdump is missing. Repair that system component before using live capture.');
    if(!s.brew)steps.push({label:'Install Homebrew using its official installer',kind:'homebrew'});
    add('Install missing tools with Homebrew','brew',['install',...(!s.python?['python']:[]),...(!preview&&!s.tshark?['wireshark']:[])]);
  }else if(s.platform==='win32'){
    if(!s.winget)throw Error('WinGet is missing. Install or update Microsoft App Installer from https://aka.ms/getwinget, then run setup again.');
    const winget=id=>['install','--exact','--id',id,'--source','winget'];
    if(!s.python)add('Install Python 3.13','winget',winget('Python.Python.3.13'));
    if(!preview&&(!s.tshark||!routerOnly&&(!s.dumpcap||!s.npcap)))
      add('Install Wireshark interactively; keep TShark and Npcap selected','winget',
        [...winget('WiresharkFoundation.Wireshark'),'--interactive',...(s.tshark||s.dumpcap?['--force']:[])]);
  }else{
    // Do not install/enable another network manager: that can disturb an existing connection.
    if(!preview&&!routerOnly&&!sameWifiOnly&&!s.nmcli)throw Error('This Linux pilot needs a desktop already managed by NetworkManager. No network manager will be installed or enabled automatically.');
    const family=[s.distro.ID,...(s.distro.ID_LIKE||'').split(' ')];
    if(family.some(v=>['ubuntu','debian'].includes(v))){
      add('Refresh package lists','sudo',['apt-get','update']);
      add('Install missing tools','sudo',['apt-get','install',...(!s.python?['python3']:[]),...(!preview&&!s.tshark?['tshark']:[]),...(!preview&&!routerOnly&&!s.tcpdump?['tcpdump']:[]),...(!preview&&!routerOnly&&!s.ip?['iproute2']:[]),...(!preview&&!routerOnly&&!s.ping?['iputils-ping']:[])]);
    }else if(family.includes('fedora')){
      add('Install missing tools','sudo',['dnf','install',...(!s.python?['python3']:[]),...(!preview&&!s.tshark?['wireshark-cli']:[]),...(!preview&&!routerOnly&&!s.tcpdump?['tcpdump']:[]),...(!preview&&!routerOnly&&!s.ip?['iproute']:[]),...(!preview&&!routerOnly&&!s.ping?['iputils']:[])]);
    }else throw Error(`No automatic installer for ${s.distro.PRETTY_NAME||'this Linux distribution'} yet. Install Python 3.10+, tshark, tcpdump and iproute2, then run setup again.`);
  }
  return steps;
}
export function execute(command,args,env=environment()){
  return new Promise((resolve,reject)=>{
    const child=spawn(command,args,{stdio:'inherit',env});
    const forward=signal=>child.kill(signal);
    const interrupt=()=>forward('SIGINT'),terminate=()=>forward('SIGTERM');
    process.once('SIGINT',interrupt);process.once('SIGTERM',terminate);
    const clean=()=>{process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',terminate);};
    child.once('error',e=>{clean();reject(e);});
    child.once('exit',(code,signal)=>{clean();code===0?resolve():reject(Error(`${command} stopped (${signal||code}). Fix the reported problem and run myot setup again.`));});
  });
}
export async function performPlan(steps,{env=environment(),run=execute}={}){
  for(const step of steps){
    console.log('\n'+step.label);
    if(step.kind==='homebrew'){
      const dir=mkdtempSync(join(tmpdir(),'myot-homebrew-')),file=join(dir,'install.sh');
      try{
        await run('/usr/bin/curl',['--fail','--show-error','--location','--proto','=https','--tlsv1.2','https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh','--output',file],env);
        await run('/bin/bash',[file],env);
      }finally{rmSync(dir,{recursive:true,force:true});}
    }else await run(step.command,step.args,env);
  }
}
export async function setup({dryRun=false,yes=false,preview=false,routerOnly=false,sameWifiOnly=false}={}){
  const env=environment(),state=inspectDependencies(process.platform,env),steps=dependencyPlan(state,{preview,routerOnly,sameWifiOnly});
  console.log(`\nMind Your Own Traffic · ${state.platform} / ${state.arch}`);
  if(!steps.length){console.log('Required tools are already installed.');return state;}
  for(const s of steps)console.log(`  ${s.label}${s.command?'\n    '+[s.command,...s.args].join(' '):'\n    https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh'}`);
  if(dryRun){console.log('\nPlan only. Nothing was installed.');return state;}
  if(!yes){
    if(!process.stdin.isTTY)throw Error('Setup needs an interactive terminal. Run myot setup there, or use --yes to approve the listed package plan. OS/installer confirmations still apply.');
    const reader=createInterface({input:process.stdin,output:process.stdout});
    let answer;try{answer=await reader.question('\nInstall these missing tools? [Y/n] ');}finally{reader.close();}
    if(!['','y','yes'].includes(answer.trim().toLowerCase()))throw Error('Setup cancelled. No installer was started.');
  }
  await performPlan(steps,{env});
  const after=inspectDependencies(process.platform,environment());
  if(dependencyPlan(after,{preview,routerOnly,sameWifiOnly}).length)throw Error('Setup is incomplete. Finish the installer (including TShark and Npcap on Windows), then reopen Terminal and run myot setup again.');
  console.log('\nDependencies ready.');return after;
}
