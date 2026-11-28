import {scaledPayload} from './burst-slots.js';

const BIN_MS=240,binsByBurst=new WeakMap();
function bins(burst){
 let state=binsByBurst.get(burst);
 if(!state||state.count>burst.packets.length||state.first!==burst.packets[0]){
  state={count:0,first:burst.packets[0],bins:new Map()};binsByBurst.set(burst,state);
 }
 for(;state.count<burst.packets.length;state.count++){
  const p=burst.packets[state.count],key=Math.floor(p[0]/BIN_MS);
  let bin=state.bins.get(key);
  if(!bin){bin={payload:0,packets:[]};state.bins.set(key,bin);}
  bin.payload+=Math.max(0,p[6]||0);bin.packets.push(p);
 }
 return state.bins;
}
function variation(seed,index){
 let h=2166136261;
 for(const c of seed)h=Math.imul(h^c.charCodeAt(0),16777619);
 h=Math.imul(h^index,2246822507);h^=h>>>13;
 return (h>>>0)/4294967295;
}

// Decorative variation is fixed for each bar; payload comes only from this
// observed voice interval's service and flow. This is not decoded audio.
export function voiceWaveform(segment,groups,period,rail){
 const payloads=new Map(),lo=Math.floor(segment.start/BIN_MS),hi=Math.floor(segment.end/BIN_MS);
 for(const burst of groups.bursts||[]){
  if(burst.flow!==segment.flow||burst.service!==segment.service||burst.end<segment.start||burst.start>segment.end)continue;
  for(const [key,bin]of bins(burst)){
   if(key<lo||key>hi)continue;
   const payload=key>lo&&key<hi?bin.payload:bin.packets.reduce((sum,p)=>
    sum+(p[0]>=segment.start&&p[0]<=segment.end?Math.max(0,p[6]||0):0),0);
   payloads.set(key,(payloads.get(key)||0)+payload);
  }
 }
 const step=Math.max(40,Math.min(240,period*4.5/(Math.PI*2*rail))),bars=[];
 for(let index=Math.ceil(segment.start/step);index*step<=segment.end;index++){
  const time=index*step,payload=payloads.get(Math.floor(time/BIN_MS))||0;
  const strength=Math.min(1,Math.log2(1+scaledPayload(payload,segment.service)/64)/Math.log2(257));
  const decorative=7+8*variation(segment.service+'/'+segment.flow,index);
  bars.push({time,payload,height:decorative+42*strength,decorative});
 }
 if(!bars.length&&segment.pending&&segment.end>=segment.start)bars.push({time:segment.start,payload:0,height:9,decorative:9});
 return bars;
}
