import {SCALE_NOTES} from './piano-scales.js';
import {trafficStrength} from './traffic-playing.js';

const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
export const HARMONIC_VOICES=['dub','synth','chords','reeds','bows'];
export const HARMONIC_PATTERNS={return:'Open → tension → return',orbit:'Small orbit · two chords',held:'Held harmony · changing voicings'};
// Scale degrees, not randomly selected chords. Adjacent shapes retain two or
// three pitch classes. Pentatonic scales have their own, less crowded shapes.
const seven=[[0,2,4,8],[0,2,5,8],[0,3,5,8],[0,2,5,8]];
const five=[[0,1,3,6],[0,1,4,6],[0,2,4,6],[0,1,4,6]];
export function musicFor(state,track=1){
 const g=state?.graph?.graph??state,studio=g?.studio||{};
 return {...{bpm:125,root:0,scale:'minor_pentatonic'},...studio.shared,...studio.overrides?.[track-1]};
}
export function harmonyOptions(state){
 const g=state?.graph?.graph??state,p=g?.nodes?.find(n=>n.id==='dub')?.params||{};
 return {pattern:p.progression||'return',bars:p.harmony_bars??2};
}
export function scaleNote(degree,music,octave=4){
 const scale=SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic,n=scale.length;
 return 12*(octave+1)+(music.root||0)+12*Math.floor(degree/n)+scale[((degree%n)+n)%n];
}
export function harmonicShape(music,stage=0){
 const n=(SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic).length;
 return (n<=5?five:seven)[((stage%4)+4)%4];
}
export function chordAt(music,stage,position=.5,previous=[]){
 // Three audible distance bands, with an octave between far and near. The
// session adds hysteresis. Only a new attack changes register: no pitch glide.
 const band=clamp(Math.floor(clamp(position)*3),0,2),octave=band===2?4:3;
 const notes=harmonicShape(music,stage).map(d=>scaleNote(d,music,octave));
 if(band===1)notes[0]+=12;
 return [...new Set(notes)].sort((a,b)=>a-b);
}
export function melodyAt(music,stage,position,step=0){
 const scale=SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic;
 const contour=[0,2,1,3,2,1,0,2],shape=harmonicShape(music,stage);
 const distanceDegree=Math.round(clamp(position)*(scale.length-1));
 // A recognisable contour relative to the chosen distance degree, always
// snapped to the selected scale. Bursts perform the contour, not a free clock.
 return scaleNote(distanceDegree+shape[contour[step%contour.length]],music,3);
}
export class HarmonicMemory {
 constructor(){this.reset();}
 reset(){this.stage=0;this.lastChange=null;this.lastActivity=null;this.key=null;}
 touch(state,now){
  const g=state?.graph?.graph??state,options=harmonyOptions(state),music=musicFor(state);
  const key=`${state?.graph?.session||''}|${options.pattern}|${options.bars}|${music.root}|${music.scale}`;
  if(this.key!==key){this.reset();this.key=key;}
  if(this.lastChange===null)this.lastChange=now;
  const interval=options.bars*4*60/music.bpm;
  // Silence holds the form. The next fresh burst earns at most one change;
// long pauses never skip through an unheard fixed arrangement.
  if(now-this.lastChange>=interval){
   this.stage=options.pattern==='held'?0:options.pattern==='orbit'?(this.stage===0?1:0):(this.stage+1)%4;
   this.lastChange=now;
  }
  this.lastActivity=now;return this.stage;
 }
}
export const sharedHarmony=new HarmonicMemory();

// One fresh response per accepted traffic group. No fabricated continuation,
// direction-to-activity inference or delayed catch-up notes. A short refractory
// merges dense groups; all consumed groups are counted explicitly.
export class HarmonicGesture {
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.identity=null;this.cursor=0;this.step=0;this.last=-Infinity;this.omitted=0;this.accepted=0;this.band=null;}
 take(sample,now,{gap=.14}={}){
  if(!sample)return null;
  if(this.identity!==sample.identity){const initial=this.identity===null,started=this.started;this.reset();this.identity=sample.identity;this.started=initial?started:now;}
  let bytes=0,count=0,at=now;
  for(const e of sample.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started-.02||e.at>now+.02||now-e.at>.35||!Number.isFinite(e.up)||!Number.isFinite(e.down)||e.up<0||e.down<0){this.omitted++;continue;}
   bytes+=e.up+e.down;at=Math.min(at,e.at);count++;
  }
  if(!count||bytes<128)return null;
  if(now-this.last<gap){this.omitted+=count;return null;}
  this.last=now;this.accepted++;
  return {strength:trafficStrength(bytes),step:this.step++,at,count,bytes};
 }
 position(value){
  value=clamp(value);const b=this.band;
  if(b===null||value<(b/3)-.035||value>((b+1)/3)+.035)this.band=Math.min(2,Math.floor(value*3));
  return (this.band+.5)/3;
 }
}
