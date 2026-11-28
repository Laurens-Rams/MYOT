import {HarmonicGesture,chordAt,musicFor,sharedHarmony,scaleNote} from './harmonic-structure.js';
import {SCALE_NOTES} from './piano-scales.js';
const clamp=x=>Math.max(0,Math.min(1,x));

// Each distance step raises one chord voice. The far and near endpoints
// have the same chord an octave apart; intermediate notes stay in the scale.
const seven=[[0,2,4,11],[0,2,4,10],[0,2,5,10],[0,2,5,11],[0,2,5,9],[0,3,5,9],[0,3,6,9],[0,4,6,9],[0,4,7,9]];
const six=[[0,2,4,10],[0,2,4,9],[0,2,5,9],[0,2,5,10],[0,2,5,8],[0,3,5,8],[0,3,6,8],[0,4,6,8],[0,4,6,9]];
const five=[[0,1,3,8],[0,1,3,7],[0,1,4,7],[0,1,4,8],[0,1,4,6],[0,2,4,6],[0,2,5,6],[0,3,5,6],[0,3,5,7]];
const distancePaths=new Map();

export function fieldVoicing(music,stage,band){
 const n=(SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic).length;
 const path=n===5?five:n===6?six:seven;
 const offset=[0,4,5,4][((stage%4)+4)%4];
 const shape=path[offset];
 // For All notes, distribute the seven-degree design over its 12 choices.
 const degree=d=>n===5||n===6||n===7?d:Math.floor(d/7)*n+Math.round((d%7)*(n-1)/6);
 const base=shape.map(degree),key=`${n}:${base}`,step=Math.max(0,Math.min(8,Math.round(band)));
 if(!distancePaths.has(key)){
  const choices=Array.from({length:n-1},(_,j)=>j+1).sort((a,b)=>Math.abs(a-n/2)-Math.abs(b-n/2));
  const walk=(history,i)=>{
   if(i===8)return history;
   const voice=3-i%4;
   for(const move of i<4?choices:[n]){
    const next=[...history.at(-1)];next[voice]=base[voice]+move;
    if(new Set(next).size<4||new Set(next.map(x=>((x%n)+n)%n)).size<3)continue;
    const found=walk([...history,next],i+1);if(found)return found;
   }
  };
  distancePaths.set(key,walk([base],0));
 }
 const degrees=distancePaths.get(key)[step];
 return degrees.map(d=>scaleNote(d,music,1)).sort((a,b)=>a-b);
}
export function fieldUpperNotes(music,stage,band=4){return fieldVoicing(music,stage,band).slice(0,2).map(n=>n+12);}
const pc=n=>((n%12)+12)%12;
const candidates=(pcs,lo,hi)=>Array.from({length:Math.max(0,Math.floor(hi)-Math.ceil(lo)+1)},(_,i)=>Math.ceil(lo)+i).filter(n=>pcs.includes(pc(n)));
const nearest=(notes,target)=>notes.reduce((a,b)=>Math.abs(b-target)<Math.abs(a-target)?b:a,notes[0]);
export function fieldAnswer(music,stage,band,episode,style='answer',bed=fieldVoicing(music,stage,Math.round((band+.5)*8/5))){
 const [root,third,fifth]=chordAt(music,stage,.1),all=[...new Set(bed.map(pc))];
 if(band<3){
  // The inner/upper body identifies the moving chord; add its pedal only
  // when needed. Voice these same pitch classes near the existing register.
  const pcs=[...new Set([...bed.slice(1),...bed].map(pc))].slice(0,3);
  const target=band===0?[root-12,fifth-12,third]:band===1?[fifth-12,root,third]:[root,third,fifth];
  const pool=candidates(pcs,Math.max(24,target[0]-7),Math.min(100,target[2]+5));let best=null,cost=Infinity;
  for(let i=0;i<pool.length;i++)for(let j=i+1;j<pool.length;j++)for(let k=j+1;k<pool.length;k++){
   const notes=[pool[i],pool[j],pool[k]];if(new Set(notes.map(pc)).size!==3)continue;
   const score=notes.reduce((s,n,q)=>s+Math.abs(n-target[q]),0)+8*(Math.max(0,3-notes[1]+notes[0])+Math.max(0,3-notes[2]+notes[1]));
   if(score<cost){cost=score;best=notes;}
  }
  return best||bed.slice(0,3);
 }
 // A repeating eight-gesture rise and lower answer, performed by activity.
 // Keep its palette in the current chord and within the accepted register.
 const lo=root-5,hi=Math.max(third,fifth),body=[...new Set(bed.slice(1,3).map(pc))];
 const pool=candidates(body,lo,hi),anchor=nearest(pool.length?pool:candidates(all,lo,hi),band===3?third:fifth);
 if(style==='answer'){
  const near=candidates(all,lo,hi),palette=(near.length>=3?near:candidates(all,root-12,hi)).slice(-4);
  const contour=[1,2,3,2,0,1,2,0],step=contour[((episode%8)+8)%8];
  return [palette[Math.round(step*(palette.length-1)/3)]];
 }
 return [anchor];
}
export function fieldBurstPlan(music,stage,bedBand,position,episode=0,style='answer',band=Math.min(4,Math.floor(position*5))){
 const bed=fieldVoicing(music,stage,bedBand),x=clamp((position-.35)/.4),burstBlend=x*x*(3-2*x);
 const dubNotes=fieldAnswer(music,stage,Math.min(2,band),episode,style,bed),synthNotes=fieldAnswer(music,stage,band===4?4:3,episode,style,bed);
 return {dubNotes,synthNotes,burstBlend,burstNotes:burstBlend<.5?dubNotes:synthNotes};
}
export class SynthFieldGesture {
 constructor(now=0){this.traffic=new HarmonicGesture(now);this.band=null;this.bedBand=null;this.episode=-1;this.lastBurst=-Infinity;}
 observe({state,track,position=.5,sample,now,params={}}){
  position=clamp(position);
  if(this.band===null||position<this.band/5-.025||position>(this.band+1)/5+.025)this.band=Math.min(4,Math.floor(position*5));
  if(this.bedBand===null||position<(this.bedBand-.5)/8-.012||position>(this.bedBand+.5)/8+.012)this.bedBand=Math.round(position*8);
  const pulse=this.traffic.take(sample,now,{gap:0});
  const gap=(params.burst_gap_ms??180)/1000;
  const onset=!!pulse&&now-this.lastBurst>gap;
  if(onset)this.episode++;
  if(pulse)this.lastBurst=now;
  // A continuing traffic train cannot turn the form halfway through a note.
  const stage=onset?sharedHarmony.touch(state,now):sharedHarmony.stage,music=musicFor(state,track);
  return {bedNotes:fieldVoicing(music,stage,this.bedBand),bedUpperNotes:fieldUpperNotes(music,stage,this.bedBand),...fieldBurstPlan(music,stage,this.bedBand,position,Math.max(0,this.episode),params.phrase_style,this.band),
   trigger:!!pulse,onset,strength:pulse?clamp(Math.sqrt(pulse.bytes/(params.burst_reference??24000))):undefined,
   morph:clamp((position-.12)/.76),band:this.band,bedBand:this.bedBand,stage,episode:this.episode,holdMs:params.burst_gap_ms??180};
 }
}
