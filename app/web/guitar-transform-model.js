import {GUITAR_DEFAULTS,clamp} from './guitar-model.js';
import {SCALE_NOTES} from './piano-scales.js';
export const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
export function transformVoicing(music={},harmony=null,register=null){
 const root=Number(music.root)||0,scale=SCALE_NOTES[music.scale]||SCALE_NOTES.minor;
 const pcs=harmony?.tones?.length?harmony.tones:[0,2,4].map(i=>(root+scale[Math.min(i,scale.length-1)])%12);
 let first=36+((pcs[0]+12)%12);
 if(register){const far=clamp(register.far??36,24,60),near=Math.max(far,clamp(register.near??60,36,72)),target=far+(near-far)*clamp(register.distance??.5);
  const bass=Array.from({length:49},(_,i)=>24+i).filter(n=>pcs.includes(n%12));first=bass.reduce((a,b)=>Math.abs(b-target)<Math.abs(a-target)?b:a,bass[0]);}
 const pool=Array.from({length:37},(_,i)=>first+i).filter(n=>pcs.includes(n%12)&&n<=96);
 const fifth=pool.reduce((a,b)=>Math.abs(b-(first+7))<Math.abs(a-(first+7))?b:a,pool[0]);
 return [first,fifth,...pool.filter(n=>n>=first+12).slice(0,4)];
}
export function transformMix(seconds,distance,params={}){
 const p={...GUITAR_DEFAULTS,...params},build=smooth(seconds/p.transform_build_s),chaos=smooth((seconds-p.transform_build_s)/Math.max(2,p.transform_chaos_s-p.transform_build_s))*p.transform_chaos;
 const heavy=p.transform_path==='distance'?smooth(1-clamp(distance)):p.transform_path==='heavy_techno'?1:p.transform_path==='ambient_heavy'?build:0;
 return {heavy:heavy*p.transform_heavy,build,chaos:p.transform_path==='ambient_heavy'?0:chaos,techno:p.transform_path==='ambient_heavy'?0:build};
}
export class GuitarTransform {
 constructor(){this.reset();}
 reset(){this.seconds=0;this.last=-Infinity;this.next=null;this.lastTick=-Infinity;this.index=0;}
 state(now,params={},distance=.5){
  const p={...GUITAR_DEFAULTS,...params};if(now-this.last>p.gap_s+p.transform_memory_s){this.seconds=0;this.next=null;}
  const mix=transformMix(this.seconds,distance,p);return {...mix,seconds:this.seconds,active:now-this.last<=p.gap_s,remaining:Math.max(0,p.gap_s+p.transform_memory_s-(now-this.last)),stage:mix.chaos>.65?'Chaos':mix.techno>.8?'Techno':mix.techno>.15?'Building techno':mix.heavy>.5?'Heavy guitar':'Ambient guitar'};
 }
 strike(now,params={}){
  const p={...GUITAR_DEFAULTS,...params};this.state(now,p);const gap=now-this.last;
  if(gap<.065)return false;
  if(gap<=p.gap_s)this.seconds=Math.min(180,this.seconds+gap);
  this.last=now;this.index++;return true;
 }
 advance(now,params={},distance=.5,bpm=120){
  const p={...GUITAR_DEFAULTS,...params},s=this.state(now,p,distance),step=60/clamp(bpm,20,200)/8;
  if(!s.active||!s.techno){this.next=null;this.lastTick=now;return [];}
  if(this.next===null||now-this.lastTick>.3||now<this.lastTick)this.next=Math.ceil(now/step)*step;
  this.lastTick=now;const out=[];
  for(let count=0;this.next<now+.06&&count<4;count++,this.next+=step){
   if(this.next>this.last+p.gap_s)break;
   const k=Math.round(this.next/step),division=s.chaos>.35?1:s.build>.72?2:s.build>.3?4:8;
   if(k%division===0){const hash=((k*1664525+1013904223)>>>0)/4294967296;out.push({kind:'chop',at:this.next,duration:s.chaos>.35?.045+.05*hash:.1+.1*(1-s.build),offset:.05+(k%5)*.13,reverse:s.chaos>.45&&k%3===0,octave:s.chaos>.65&&k%7===0?12:0,gain:(.35+.65*s.build)*(1-.3*s.chaos),...s});}
   if(k%8===0&&s.build>.25)out.push({kind:'kick',at:this.next,gain:smooth((s.build-.25)/.65),...s});
   if(k%8===4&&s.build>.25)out.push({kind:'bass',at:this.next,gain:s.build,...s});
  }
  return out;
 }
}
