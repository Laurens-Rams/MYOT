#!/usr/bin/env node
import {spawnSync,spawn} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {environment,findPython,inspectDependencies,dependencyPlan,setup} from './cli/setup.mjs';
const cwd=dirname(fileURLToPath(import.meta.url));
const version=JSON.parse(readFileSync(new URL('./package.json',import.meta.url))).version;

export function parseArgs(args){
 const result={command:'start',pythonArgs:[],dryRun:false,yes:false,noInstall:false};let command=false;
 for(let i=0;i<args.length;i++){
  const value=args[i];
  if(['--help','-h'].includes(value))return {...result,command:'help'};
  if(['--version','-v'].includes(value))return {...result,command:'version'};
  if(['start','setup','doctor'].includes(value)&&!command){result.command=value;command=true;}
  else if(['--preview','--no-browser','--chrome'].includes(value))result.pythonArgs.push(value);
  else if(value==='--router')result.routerOnly=true;
  else if(value==='--same-wifi')result.sameWifiOnly=true;
  else if(value==='--manual-notice')result.manualNotice=true;
  else if(value==='--dry-run')result.dryRun=true;
  else if(value==='--yes')result.yes=true;
  else if(value==='--no-install')result.noInstall=true;
  else if(value==='--port'){
   const port=args[++i];if(!/^\d+$/.test(port||'')||Number(port)>65535)throw Error('Use --port followed by a port number.');
   result.pythonArgs.push('--port',port);
  }else throw Error('Unknown option: '+value+'. Run myot --help.');
 }
 if(result.manualNotice&&result.command!=='start')throw Error('Use --manual-notice when launching the tool.');
 if(result.dryRun&&result.command!=='setup')throw Error('Use myot setup --dry-run to inspect the installation plan.');
 if(result.routerOnly&&result.sameWifiOnly)throw Error('Choose --same-wifi or --router, not both.');
 if(result.command==='doctor'&&(result.sameWifiOnly||result.routerOnly||result.yes||result.noInstall||result.pythonArgs.length))throw Error('myot doctor is a read-only check; use it without launch/install options.');
 if(result.command==='setup'&&(result.noInstall||result.pythonArgs.some(v=>v!=='--preview')))throw Error('Use myot setup [--dry-run] [--yes] [--preview].');
 return result;
}

export async function main(args=process.argv.slice(2)){
 try{
  const options=parseArgs(args);
  if(options.command==='help'){
   console.log(`Mind Your Own Traffic ${version}\n\nUsage: myot [start | setup | doctor] [options]\n\n  myot                 Install missing tools, then open the browser\n  myot setup           Install dependencies without starting the app\n  myot setup --dry-run Show the installation plan without changes\n  myot doctor          Read-only check of tools, hotspot and capture access\n  --yes                Approve the package plan; OS prompts still apply\n  --no-install         Launch only if dependencies are already available\n  --preview            Interface only, no capture or capture permission\n  --same-wifi          Set up local cable-free Wi-Fi capture (experimental)\n  --router             Set up only the laptop tools for a Wi-Fi router connection\n  --manual-notice      Use only the phone link, without the Mac join pop-up\n  --chrome             Open the local tool in Google Chrome\n  --no-browser         Print the local URL without opening a browser\n  --port NUMBER        Local port (default 61329)\n  --version            Show the version\n\nmacOS: Homebrew. Windows: WinGet + interactive Npcap installation.\nLinux: Ubuntu/Debian or Fedora with NetworkManager (experimental).\nChoose Router Wi-Fi → Same Wi-Fi, OpenWrt router, iPhone via USB, or Computer hotspot.\nThe circle and music run in your browser. Keep this terminal open.`);
   return 0;
  }
  if(options.command==='version'){console.log(version);return 0;}
  if(typeof process.getuid==='function'&&process.getuid()===0)throw Error('Run myot as your normal user, without sudo. The launcher requests elevated access separately when required.');
  const preview=options.pythonArgs.includes('--preview');
  if(options.command==='setup'){await setup({...options,preview});return 0;}
  let env=environment(),state=inspectDependencies(process.platform,env);
  if(options.command==='doctor'){
   console.log(`Mind Your Own Traffic ${version} · ${state.platform} / ${state.arch}`);
   for(const id of ['python','tshark',...(state.platform==='win32'?['dumpcap','npcap']:['tcpdump']),...(state.platform==='linux'?['nmcli','ip']:[])])
    console.log(`${state[id]?'OK':'MISSING'}  ${id}`);
   try{dependencyPlan(state,{routerOnly:true});}catch(e){console.error(e.message);return 1;}
   if(!state.python){console.error('Run myot setup to install Python and the other missing tools.');return 1;}
  }else{
   if(!options.sameWifiOnly) {
    if(state.platform==='linux'&&state.isolated)options.routerOnly=true;
    else if(state.platform==='linux'&&!state.nmcli&&!options.routerOnly)options.sameWifiOnly=true;
   }
   const steps=dependencyPlan(state,{preview,routerOnly:options.routerOnly,sameWifiOnly:options.sameWifiOnly});
   if(steps.length){
    if(options.noInstall)throw Error('Dependencies are missing. Run myot setup (or myot setup --dry-run to inspect the plan).');
    state=await setup({...options,preview});env=environment();
   }
  }
  if(options.routerOnly)env.MYOT_PREFERRED_INPUT='router';
  if(options.sameWifiOnly)env.MYOT_PREFERRED_INPUT='same_wifi';
  const py=findPython(env);
  if(!py)throw Error('Python 3.10+ is not available. Run myot setup.');
  const checked=spawnSync(py.command,[...py.args,'-B','doctor.py'],{cwd,encoding:'utf8',timeout:25000,env});
  let report;
  try{if(checked.status!==0)throw Error();report=JSON.parse(checked.stdout);}catch{
   throw Error('The setup check could not finish. Check that the complete package was installed. '+(checked.stderr||'').slice(-800));
  }
  if(options.command==='doctor'){
   for(const c of report.checks)console.log(`${c.ok?'OK':c.id==='access'?'INFO':'SETUP'}  ${c.label}: ${c.message}`);
   console.log('\nRead-only: no capture, installations or settings changes.');return report.ready||report.router_tools||report.iphone_tools||report.same_wifi_tools?0:1;
  }
  if(!preview && options.sameWifiOnly && !report.same_wifi_tools)throw Error('Same-Wi-Fi tools are missing. Run myot setup --same-wifi and include Npcap on Windows.');
  if(!options.routerOnly&&!options.sameWifiOnly&&!report.dependencies_ready&&!preview)throw Error(report.checks.filter(c=>c.required&&!c.ok).map(c=>c.message).join('\n'));
  if(['darwin','linux'].includes(process.platform)&&!preview){
   env.MYOT_CAPTURE_MODE=report.capture_access;
   env.MYOT_LAUNCH_AUTH='1';
   env.MYOT_JOIN_WINDOW=process.platform==='darwin'&&!options.manualNotice?'1':'0';
  }
  if(!preview)console.log('Choose a connection in the browser. Local packet readers may ask for your login password here.');
  const child=spawn(py.command,[...py.args,'-B','run.py','--managed',...options.pythonArgs],{cwd,stdio:['pipe','inherit','inherit'],env});
  // Refresh only the current terminal's existing authorization while the app runs.
  // No password is stored, and no sudoers rule or background service is installed.
  const keepalive=(env.MYOT_CAPTURE_MODE==='sudo'||env.MYOT_JOIN_WINDOW==='1')?setInterval(()=>{
   spawnSync('sudo',['-n','-v'],{env,stdio:'ignore',timeout:3000});
  },45000):null;
  keepalive?.unref();
  // Windows TerminateProcess skips Python's finally blocks. Closing this pipe
  // requests the same graceful cleanup on every OS, including parent crashes.
  let stopping=false,shutdownTimer;
  child.stdin.on('error',()=>{});
  const stop=()=>{
   if(stopping)return;stopping=true;child.stdin.end('stop\n');
   shutdownTimer=setTimeout(()=>child.kill('SIGKILL'),30000);shutdownTimer.unref();
  };
  const interrupt=()=>stop(),terminate=()=>stop();
  process.once('SIGINT',interrupt);process.once('SIGTERM',terminate);
  child.once('error',e=>{if(keepalive)clearInterval(keepalive);console.error('Could not start the receiver:',e.message);process.exitCode=1;});
  child.once('exit',(code,signal)=>{
   if(keepalive)clearInterval(keepalive);
   if(shutdownTimer)clearTimeout(shutdownTimer);
   process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',terminate);
   process.exitCode=code??(signal?130:1);
  });
  return null;
 }catch(e){console.error(e.message);return 1;}
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=await main();if(result!==null)process.exitCode=result;
}
