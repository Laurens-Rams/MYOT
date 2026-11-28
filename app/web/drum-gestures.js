// One phrase controls both the note selection for a chop and its sound envelope.
// MIDI ranges are already mapped in the native Drum Lab set; no preset reloads.
import {clamp,random} from './drum-patterns.js';
import {styleFamily} from './drum-style.js';
export const linkedSound=(p,level)=>p.tone_enabled===true&&p.tone_mode==='linked'&&!p.lab_bypass&&level>=(p.method_start??3);
const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
const profiles=[
 {at:0,name:'Funk envelope',filter:48,res:18,length:22,fx:12,drive:.45,decay:.42},
 {at:.5,name:'Dark pulse',filter:56,res:24,length:28,fx:24,drive:1,decay:.85},
 {at:1,name:'Soft room',filter:24,res:5,length:10,fx:7,drive:.12,decay:.7},
];
export function soundProfile(style){
 const right=profiles.findIndex(p=>p.at>=style);if(right<=0)return {...(right<0?profiles.at(-1):profiles[0])};
 const a=profiles[right-1],b=profiles[right],x=smooth((style-a.at)/(b.at-a.at)),out={name:x<.5?a.name:b.name};
 for(const key of ['filter','res','length','fx','drive','decay'])out[key]=a[key]+(b[key]-a[key])*x;
 return out;
}
export function planGestures(events,{bar,style,seed,every=4}){
 const profile=soundProfile(style),rng=random((seed+Math.floor(bar/every)*3229)>>>0);
 // Hold a contour across a phrase. The events remain those of the actual groove.
 const contour=.8+rng()*.4,gestures=[];
 for(const e of events.filter(e=>[0,1,4,5,6].includes(e.voice)).sort((a,b)=>a.beat-b.beat)){
  if(gestures.some(g=>Math.abs(g.beat-e.beat)<(styleFamily(style)==='jazz'?.7:.4)))continue;
  gestures.push({beat:e.beat,duration:profile.decay*contour,strength:e.voice===0?.62:1,source:e.voice===0?'kick':'percussion'});
 }
 return {profile:profile.name,gestures,contour};
}
export function linkedTone(beat,level,style,p,expression,plan,shakeBeat){
 const cc=expression.cc.map(x=>[...x]),profile=soundProfile(style);
 const strength=(.12+.88*clamp(level/6))*smooth(expression.distance/.45)*(p.tone_amount??.7);
 if(p.tone_static||!plan||!strength)return {cc,drive:0,amount:0,gesture:'Static sound'};
 const local=beat-plan.bar*4;
 const gestures=[...plan.gestures];
 // The same quantized time as the audible kick response; one response per qualified shake.
 if(Number.isFinite(shakeBeat))gestures.push({beat:shakeBeat-plan.bar*4,duration:.65,strength:1,source:'shake'});
 let shape=0,tail=0,name='Between hits';
 for(const g of gestures){
  const age=local-g.beat;if(age<0||age>g.duration)continue;
  const u=age/g.duration,envelope=Math.pow(1-u,1.6)*g.strength;
  if(envelope>shape){shape=envelope;name=g.source==='chop'?'Chop + filter':g.source==='shake'?'Shake + filter':profile.name;}
  tail=Math.max(tail,Math.sin(Math.PI*u)*g.strength);
 }
 // Return toward the original attack around each kick. A low-pass cutoff shapes
 // the body between hits; volume, bank blend and bass fundamental stay untouched.
 const nextKick=plan.kicks.find(k=>k>=local),sinceKick=local-Math.max(-100,...plan.kicks.filter(k=>k<=local));
 const attack=Math.max(sinceKick<.12?1-sinceKick/.12:0,nextKick==null?0:1-clamp((nextKick-local)/.12));
 const closed=(1-shape)*(1-clamp(attack));
 const changes={
  74:-profile.filter*p.tone_filter*strength*closed,
  71:profile.res*p.tone_resonance*strength*tail,
  76:profile.length*p.tone_length*strength*(shape-.45),
  75:profile.fx*p.tone_echo*strength*tail,
 };
 for(const item of cc)if(changes[item[0]]!==undefined)item[1]=Math.round(clamp(item[1]+changes[item[0]],0,127));
 return {cc,drive:Math.round(127*p.tone_drive*profile.drive*strength*(.25+.75*shape)),amount:shape*strength,gesture:name};
}
