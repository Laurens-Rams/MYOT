const clamp=v=>Math.max(0,Math.min(1,v));
const smooth=v=>{const t=clamp(v);return t*t*(3-2*t);};
export const JOIN_FOCUS_MS=5200;

// Membership, not traffic or app changes, starts an arrival cue. The host has
// already held brief missing reads, so an outage cannot replay the cue.
export class JoinFocus {
 constructor(){this.ids=[];this.entries=new Map();}
 sync(ids,now){
  const added=ids.filter(id=>!this.ids.includes(id));
  for(const id of this.entries.keys())if(!ids.includes(id))this.entries.delete(id);
  if(ids.length>1){let stagger=0;for(const id of added)if(ids.indexOf(id)>0)this.entries.set(id,{id,start:now+stagger++*650});}
  else this.entries.clear();
  this.ids=ids.slice();
 }
 active(now,reduced=false){
  const result=[];
  for(const [id,e]of this.entries){
   const age=now-e.start;
   if(age>=JOIN_FOCUS_MS){this.entries.delete(id);continue;}
   if(age<0)continue;
   result.push({...e,index:this.ids.indexOf(id),alpha:smooth(age/350)*smooth((JOIN_FOCUS_MS-age)/1100),nameScale:reduced?1:1+.85*(1-smooth((age-3200)/650)),sweep:reduced?1:1-Math.pow(1-clamp(age/3200),3),light:smooth(age/250)*smooth((JOIN_FOCUS_MS-age)/1800)});
  }
  return result;
 }
}

// Presentation-only catch-up: actual traffic, audio and the source clock never wait.
export class ArrivalSweep {
 constructor(){this.start=null;}
 read(time,period,progress=1){
  if(progress>=1){this.start=null;return time;}
  if(this.start===null)this.start=Math.floor(time/period)*period;
  return this.start+(time-this.start)*clamp(progress);
 }
}
