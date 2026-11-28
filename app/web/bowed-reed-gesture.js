import {BowedGesture} from './bowed-gesture.js';
import {reedNote} from './reed-gesture.js';
import {musicFor} from './harmonic-structure.js';
import {SCALE_NOTES} from './piano-scales.js';
import {distanceDuo} from './distance-duos.js';
const pc=n=>((n%12)+12)%12;
const nearest=(notes,target)=>notes.reduce((a,b)=>Math.abs(b-target)<Math.abs(a-target)?b:a,notes[0]);
export function bowedReedNotes(music,stage,position,params={},episode=0,chord=[]){
 const blend=distanceDuo(position),reference=params.reed_top_position??.8;
 // Preserve the old reed contour's note at 80% as the shared meeting note.
 const anchor=reedNote(music,stage,Math.round(reference*8)/8,episode);
 const low=reedNote(music,stage,0,episode);
 const maximum=Math.max(anchor,Math.min(96,Math.round(params.note_max??81)));
 const scale=new Set((SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic).map(n=>pc(n+(music.root||0))));
 const reedPool=Array.from({length:Math.max(1,anchor-low+1)},(_,i)=>low+i).filter(n=>scale.has(pc(n)));
 const reed=nearest(reedPool,low+(anchor-low)*blend.farPosition);
 const chordClasses=new Set(chord.filter(n=>scale.has(pc(n))).map(pc));
 const pool=Array.from({length:maximum-anchor+1},(_,i)=>anchor+i).filter(n=>scale.has(pc(n))&&(!chordClasses.size||chordClasses.has(pc(n))||n===anchor));
 const main=nearest(pool,anchor+(maximum-anchor)*blend.nearPosition);
 const lower=pool.filter(n=>n<=main-3&&n>=main-9);
 return {...blend,anchor,reed,notes:lower.length?[main,nearest(lower,main-7)]:[main]};
}
export class BowedReedGesture {
 constructor(now=0){this.bow=new BowedGesture(now);this.episode=-1;this.target=null;}
 observe(input){
  const plan=this.bow.observe(input);
  if(plan.onset)this.episode++;
  const target=bowedReedNotes(musicFor(input.state,input.track),plan.stage,input.position,input.params,Math.max(0,this.episode),input.chord);
  if(plan.trigger)this.target=target;
  // Moving changes the blend immediately, but never invents a new attack.
  return {...plan,...distanceDuo(input.position),notes:this.target?.notes||[],reedNote:this.target?.reed??null,anchor:this.target?.anchor??target.anchor};
 }
}
