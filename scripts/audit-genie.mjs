// Run the bundled worker and actual model against local assets, without audio
// hardware or a browser. This measures model inference, not browser scheduling.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath,pathToFileURL} from 'node:url';

const web=fileURLToPath(new URL('../app/web/',import.meta.url));
const workerURL=pathToFileURL(path.join(web,'piano-genie-worker.js')).href;
const messages=[],warnings=[];
let context;
const localPath=url=>{
 const file=fileURLToPath(new URL(typeof url==='string'?url:url.url,workerURL));
 if(!file.startsWith(web))throw Error('Audit fetch outside the installed web assets');
 return file;
};
class LocalAssetRequest {
 open(method,url){if(method!=='GET')throw Error('Only local asset reads are allowed');this.url=url;}
 send(){fs.promises.readFile(localPath(this.url)).then(bytes=>{
  this.status=200;this.response=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  this.onload?.();
 }).catch(error=>this.onerror?.(error));}
}
const scope={self:{location:{href:workerURL}},URL,TextEncoder,TextDecoder,performance,
 setTimeout,clearTimeout,WebAssembly:process.argv.includes('--cpu')?undefined:WebAssembly,
 XMLHttpRequest:LocalAssetRequest,Response,Request,Headers,
 console:{log(){},info(){},warn:(...args)=>warnings.push(args.map(String).join(' ')),error:(...args)=>warnings.push(args.map(String).join(' '))},
 fetch:async url=>new Response(await fs.promises.readFile(localPath(url)),{
  headers:{'Content-Type':String(url).endsWith('.wasm')?'application/wasm':'application/json'}}),
 postMessage:message=>messages.push(message),
 importScripts:(...urls)=>{for(const url of urls)vm.runInContext(fs.readFileSync(localPath(url),'utf8'),context,{filename:url});}};
scope.location=scope.self.location;
scope.self=scope;
context=vm.createContext(scope);
vm.runInContext(fs.readFileSync(localPath(workerURL),'utf8'),context,{filename:'piano-genie-worker.js'});
const send=data=>scope.self.onmessage({data});
const began=performance.now();await send({type:'init',id:1});const initMs=performance.now()-began;
const ready=messages.find(m=>m.type==='ready');
if(!ready)throw Error(JSON.stringify(messages));
const samples=[],left=[];
for(const voice of ['right','left'])for(let i=0;i<80;i++){
 const id=messages.length+100;
 await send({type:'hit',id,track:1,voice,generation:0,deadline:Date.now()+10000,
  keyList:[48,50,52,53,55,57,59,60,62,64,65,67,69,71,72],button:i%8,temperature:.6,deltaTime:.12});
 const result=messages.findLast(m=>m.id===id);
 if(result?.type!=='note'||!Number.isFinite(result.note)||result.cancelled)throw Error(JSON.stringify(result));
 (voice==='left'?left:samples).push(result);
}
const percentile=(rows,q)=>rows.map(r=>r.inferenceMs).sort((a,b)=>a-b)[Math.min(rows.length-1,Math.floor(rows.length*q))];
const memory=process.memoryUsage();
console.log(JSON.stringify({runtime:process.version,platform:process.platform,arch:process.arch,
 backend:ready.backend,init_ms:Math.round(initMs*100)/100,initial_models:ready.modelCount,
 final_models:messages.filter(m=>m.type==='progress').at(-1)?.modelCount,
 notes:samples.length+left.length,right_p95_ms:percentile(samples,.95),left_p95_ms:percentile(left,.95),
 tensors_after_right:samples.at(-1).tensors,tensors_after_left:left.at(-1).tensors,
 rss_mib:memory.rss/1024**2,heap_used_mib:memory.heapUsed/1024**2,warnings},null,2));
