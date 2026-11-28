import {payloadScale,strengthCeiling} from './burst-slots.js';
const group=b=>(b.service||'unknown')+'/'+b.direction;
// Display-only headroom. Eight one-second observations per app/direction keep
// sustained traffic useful without reacting to one large file or to ACKs.
export class BurstRange {
 constructor(){this.reset();}
 reset(){this.groups=new Map();this.lastTime=-Infinity;}
 update(bursts,time,manual=1,ignore=()=>false){
  if(time<this.lastTime)this.reset();
  this.lastTime=time;
  for(const b of bursts){
   if(b.payload<=0||b.end<time-8000||b.end>time||ignore(b))continue;
   const key=group(b);let state=this.groups.get(key);
   if(!state){state={factor:1,bins:new Map(),service:b.service,lastAdjust:time,lastHigh:time};this.groups.set(key,state);}
   const bin=Math.floor(b.end/1000);
   state.bins.set(bin,Math.max(state.bins.get(bin)||0,b.payload));
  }
  for(const state of this.groups.values()){
   for(const bin of state.bins.keys())if(bin*1000<time-8000)state.bins.delete(bin);
   const dt=time-state.lastAdjust;if(dt<1000)continue;
   state.lastAdjust=time;
   // Use completed intervals only, so a just-started slice does not shrink
   // the range halfway through its arrival. Repeated redraws add no samples.
   const levels=[...state.bins].filter(([bin])=>(bin+1)*1000<=time).map(([,n])=>n).sort((a,b)=>a-b);
   const base=65536*payloadScale(state.service).factor*strengthCeiling(manual);
   const target=levels.length>=3?Math.max(1,levels[Math.floor((levels.length-1)*.9)]*1.5/base):1;
   if(target>state.factor*1.05){
    state.factor=Math.min(16384,target,state.factor*4**Math.min(1,dt/1000));state.lastHigh=time;
   }else if(levels.length>=3&&target>1&&target>=state.factor*.7){state.lastHigh=time;}
   else if(time-state.lastHigh>20000)state.factor=Math.max(1,target,state.factor*.96**Math.min(1,dt/1000));
  }
 }
 multiplier(burst){return this.groups.get(group(burst))?.factor||1;}
}
