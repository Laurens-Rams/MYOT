import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseArgs} from '../launcher.mjs';
import {dependencyPlan,performPlan,parseOsRelease,environment} from '../cli/setup.mjs';
assert.equal(parseArgs([]).command,'start');
assert.deepEqual(parseArgs(['start','--preview','--port','61340']).pythonArgs,['--preview','--port','61340']);
assert.equal(parseArgs(['setup','--dry-run']).dryRun,true);
assert.deepEqual(parseArgs(['--preview','--chrome']).pythonArgs,['--preview','--chrome']);
assert.equal(parseArgs(['start','--no-install']).noInstall,true);
assert.equal(parseArgs(['setup','--same-wifi']).sameWifiOnly,true);
assert.throws(()=>parseArgs(['--same-wifi','--router']),/Choose/);
assert.throws(()=>parseArgs(['doctor','--same-wifi']),/read-only/);
for(const args of [['--port'],['--port','-1'],['--port','65536'],['--install'],['start','doctor'],['--dry-run'],['doctor','--yes'],['setup','--port','10']])assert.throws(()=>parseArgs(args));
const launcher=fileURLToPath(new URL('../launcher.mjs',import.meta.url));
const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url)));
for(const option of ['--help','--version']){
 const r=spawnSync(process.execPath,[launcher,option],{env:{PATH:''},encoding:'utf8'});
 assert.equal(r.status,0);
 if(option==='--help')assert.match(r.stdout,/myot setup --dry-run/);
 else assert.equal(r.stdout.trim(),version);
}
const good={platform:'darwin',arch:'arm64',python:true,tshark:true,tcpdump:true,dumpcap:true,npcap:true,nmcli:true,ip:true,ping:true,brew:true,winget:true,distro:{ID:'ubuntu'},isolated:false};
for(const platform of ['darwin','win32','linux'])for(const arch of ['x64','arm64']){
 const state={...good,platform,arch};
 assert.deepEqual(dependencyPlan(state,{sameWifiOnly:true}),[]);
 const plan=dependencyPlan({...state,python:false,tshark:false},{sameWifiOnly:true});
 assert(plan.length>0,`${platform}/${arch} has an explicit dependency plan`);
 assert(!JSON.stringify(plan).includes('systemctl'));
}
assert.deepEqual(dependencyPlan(good),[]);
assert.equal(parseArgs(['setup','--router']).routerOnly,true);
assert.deepEqual(dependencyPlan({...good,platform:'linux',nmcli:false,ip:false,tcpdump:false},{routerOnly:true}),[]);
assert.deepEqual(dependencyPlan({...good,platform:'win32',npcap:false,dumpcap:false},{routerOnly:true}),[]);
assert.deepEqual(dependencyPlan({...good,python:false,tshark:false})[0].args,['install','python','wireshark']);
assert.equal(dependencyPlan({...good,brew:false,python:false})[0].kind,'homebrew');
assert.deepEqual(dependencyPlan({...good,tshark:false},{preview:true}),[]);
const win=dependencyPlan({...good,platform:'win32',python:false,tshark:false,dumpcap:false,npcap:false});
assert.equal(win.length,2);assert.ok(win[0].args.includes('Python.Python.3.13'));
assert.ok(win[1].args.includes('--interactive'));assert.ok(win[1].args.includes('WiresharkFoundation.Wireshark'));
assert.ok(!win[1].args.includes('--silent'));assert.ok(!win[1].args.includes('--force'));
const repair=dependencyPlan({...good,platform:'win32',npcap:false});
assert.ok(repair[0].args.includes('--force'));assert.ok(repair[0].args.includes('--interactive'));
assert.throws(()=>dependencyPlan({...good,platform:'win32',winget:false,python:false}),/WinGet/);
for(const [distro,manager,packageName] of [[{ID:'ubuntu'},'apt-get','tshark'],[{ID:'linuxmint',ID_LIKE:'ubuntu debian'},'apt-get','tshark'],[{ID:'fedora'},'dnf','wireshark-cli']]){
 const steps=dependencyPlan({...good,platform:'linux',distro,python:false,tshark:false,tcpdump:false});
 const last=steps.at(-1);assert.equal(last.command,'sudo');assert.equal(last.args[0],manager);assert.ok(last.args.includes(packageName));
 assert.ok(!JSON.stringify(steps).includes('systemctl'));
}
assert.throws(()=>dependencyPlan({...good,platform:'linux',nmcli:false}),/No network manager/);
const direct=dependencyPlan({...good,platform:'linux',distro:{ID:'ubuntu'},nmcli:false,ip:false,ping:false,tcpdump:false},{sameWifiOnly:true});
assert.ok(direct.at(-1).args.includes('iproute2'));
assert.ok(direct.at(-1).args.includes('iputils-ping'));
assert.ok(direct.at(-1).args.includes('tcpdump'));
assert.ok(!JSON.stringify(direct).includes('network-manager'));
assert.throws(()=>dependencyPlan({...good,platform:'linux',isolated:true}),/WSL/);
assert.throws(()=>dependencyPlan({...good,platform:'freebsd'}),/Unsupported/);
assert.throws(()=>dependencyPlan({...good,arch:'ia32'}),/x64/);
assert.throws(()=>dependencyPlan({...good,platform:'linux',distro:{ID:'unknown'},python:false}),/No automatic installer/);
assert.deepEqual(dependencyPlan({...good,platform:'linux',distro:{ID:'unknown'}}),[]);
assert.equal(parseOsRelease('ID=ubuntu\nNAME="Ubuntu"\nID_LIKE=debian\n').NAME,'Ubuntu');
assert.match(environment({PATH:'custom'},'darwin').PATH,/custom/);
const calls=[];
await performPlan(win,{env:{test:'value'},run:async(c,a,e)=>{calls.push([c,a,e]);}});
assert.equal(calls.length,2);assert.deepEqual(calls[0][2],{test:'value'});
let attempts=0;
await assert.rejects(()=>performPlan(win,{run:async()=>{attempts++;throw Error('Cancelled installer');}}),/Cancelled/);
assert.equal(attempts,1); // Never continue to another installer after cancellation/failure.
console.log('PASS: arguments, dependency plans for Mac/Windows/Linux, Npcap repair, unsupported systems, preview, cancellation');
