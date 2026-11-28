import {chordSymbol} from './whatsapp-phrases.js';

// Shared by the offline comparison and live cue player. All inference is local.
class WorkerRPC {
 constructor(path){
  this.worker=new Worker(new URL(path,import.meta.url));this.pending=new Map();this.serial=0;
  this.worker.onmessage=({data})=>{const job=this.pending.get(data.id);if(!job)return;
   clearTimeout(job.timer);this.pending.delete(data.id);data.type==='error'?job.reject(Error(data.message)):job.resolve(data);};
  this.worker.onerror=e=>this.rejectAll(Error(e.message||'Music model stopped.'));
 }
 call(data){return new Promise((resolve,reject)=>{const id=++this.serial;
  const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('Music model took too long.'));},45000);
  this.pending.set(id,{resolve,reject,timer});this.worker.postMessage({...data,id});});}
 rejectAll(error){for(const job of this.pending.values()){clearTimeout(job.timer);job.reject(error);}this.pending.clear();}
 close(){this.rejectAll(Error('Music model stopped.'));this.worker.terminate();}
}
export class WhatsAppModels {
 constructor(){this.workers={};this.ready={};this.generations=Array(6).fill(0);this.queues={};}
 prepare(method){
  if(method==='rules')return Promise.resolve({type:'ready',backend:'rules'});
  if(!this.ready[method]){
   const rpc=this.workers[method]=new WorkerRPC(method==='genie'?'./piano-genie-worker.js':'./whatsapp-improv-worker.js');
   this.ready[method]=rpc.call({type:'init'});
  }
  return this.ready[method];
 }
 generate(method,request,{track=1,deadline=Date.now()+30000,current=()=>true}={}){
  // A track's reset/prime/predict calls cannot interleave with another cue.
  const key=`${method}:${track}`,previous=this.queues[key]||Promise.resolve();
  const job=previous.catch(()=>{}).then(async()=>{
   const check=()=>{if(!current()||Date.now()>deadline)throw Error('Phrase expired');};
   check();await this.prepare(method);check();
   const rpc=this.workers[method],{context:c,count,temperature,seconds}=request;
   if(method==='rnn'){
    const primer=c.recent.length?c.recent:[...c.chord.slice(-2),c.anchor];
    const result=await rpc.call({type:'phrase',primer,chord:chordSymbol(c.bed),chordNotes:c.chord,allowed:c.allowed,
     anchor:c.anchor,startAnchor:c.startAnchor,count,tension:c.tension,temperature,deadline});
    check();if(result.cancelled)throw Error('Phrase expired');return {...result,chord:chordSymbol(c.bed)};
   }
   const generation=++this.generations[track];rpc.worker.postMessage({type:'reset',track,generation});
   for(const note of c.recent){check();await rpc.call({type:'hit',track,generation,deadline,keyList:[note],deltaTime:.18,button:c.button,temperature:0});}
   const notes=[];let inferenceMs=0;
   for(let i=0;i<count;i++){
    check();const colour=c.allowed.filter(n=>!c.chord.includes(n));
    const palette=i===count-1&&c.tension>=.3&&colour.length?colour:c.allowed;
    const result=await rpc.call({type:'hit',track,generation,deadline,keyList:i===0&&c.startAnchor?[c.anchor]:palette,
     deltaTime:seconds/count,button:c.button,temperature,repeatLimit:2,modelOnly:true,modelVoices:1,soloFreedom:true});
    check();if(result.cancelled||!Number.isFinite(result.note))throw Error('Phrase expired');
    notes.push(result.note);inferenceMs+=result.inferenceMs;
   }
   return {notes,inferenceMs};
  });
  this.queues[key]=job;return job;
 }
 close(){Object.values(this.workers).forEach(w=>w.close());this.workers={};this.ready={};this.queues={};}
}
