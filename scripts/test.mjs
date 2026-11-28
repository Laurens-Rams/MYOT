// Portable test entry: select an installed supported Python, without installing
// tools or requiring Unix shell wildcard expansion on Windows.
import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {environment,findPython} from '../cli/setup.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),env=environment();
const python=findPython(env);
if(!python)throw Error('Tests need Python 3.10 or newer. Run the normal setup first.');
env.PYTHON=python.command;
function run(command,args){
 const result=spawnSync(command,args,{cwd:root,env,stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status!==0)process.exit(result.status||1);
}
run(python.command,['-B','-m','unittest','discover','-s','tests','-v']);
const modules=readdirSync(new URL('../tests/',import.meta.url)).filter(name=>/^test_.*\.mjs$/.test(name)).sort();
run(process.execPath,['--test','--test-reporter=tap',...modules.map(name=>'tests/'+name)]);
const require=createRequire(import.meta.url);
let dom=false;try{require.resolve('jsdom');dom=true;}catch{}
if(dom)for(const name of ['test_runtime.cjs','test_picker_failure.cjs'])run(process.execPath,['tests/'+name]);
else console.log('Optional browser lifecycle tests skipped: jsdom is not installed. See tests/README.md.');
run(process.execPath,['package-check.mjs']);
