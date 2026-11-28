import {Engine,DEFAULT} from './dsp.js';
// Keep the original material synthesis unchanged; only manage scheduled layers.
export class KineticEngine extends Engine {
 constructor(...args){super(...args);this.bodyRenewals=new Map();}
 apply(c){
  if(c.type==='cancel-body-release'){this.bodyRenewals.set(c.id,c.renewal);this.queue=this.queue.filter(q=>!(q.type==='off'&&q.id===c.id&&q.cause==='kinetic-body-release'&&q.renewal!==c.renewal));return;}
  if(c.type==='cancel-near-runs'){this.queue=this.queue.filter(q=>!(q.cause==='kinetic-run'&&q.part===c.part&&q.frame<=Math.round(c.until*this.sr)));return;}
  if(c.type==='off'&&c.cause==='kinetic-body-release'&&this.bodyRenewals.get(c.id)!==c.renewal)return;
  if(c.type==='off'&&c.id)this.bodyRenewals.delete(c.id);
  if(c.type==='stop')this.bodyRenewals.clear();
  super.apply(c);
 }
}
export function renderKinetic(commands,duration=4,params=DEFAULT,sr=44100){
 const e=new KineticEngine(sr,params),queue=commands.map(c=>({...c,frame:Math.round((c.time||0)*sr),issuedFrame:Math.round((c.issuedAt??c.time??0)*sr)})).sort((a,b)=>a.issuedFrame-b.issuedFrame),l=new Float32Array(Math.ceil(duration*sr)),r=new Float32Array(l.length);let j=0;
 for(let i=0;i<l.length;i++){while(j<queue.length&&queue[j].issuedFrame<=i)e.send(queue[j++]);const v=e.tick();l[i]=v[0];r[i]=v[1];}
 return {channels:[l,r],events:e.events,sampleRate:sr,peak:e.peak};
}
