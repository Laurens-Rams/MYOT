import {HarmonicGesture,musicFor,scaleNote,sharedHarmony} from './harmonic-structure.js';
import {fieldVoicing} from './synth-field-gesture.js';
import {SCALE_NOTES} from './piano-scales.js';
const clamp=x=>Math.max(0,Math.min(1,x));
export function reedNote(music,stage,position,episode=0){
 const n=(SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic).length;
 const contour=[0,2,1,3,2,1,0,-1],target=scaleNote(3+Math.round(clamp(position)*n)+contour[episode%8],music,2);
 const pcs=new Set(fieldVoicing(music,stage,Math.round(clamp(position)*8)).map(v=>v%12));
 const notes=Array.from({length:37},(_,i)=>36+(music.root||0)+i).filter(v=>pcs.has(v%12));
 return notes.reduce((a,b)=>Math.abs(b-target)<Math.abs(a-target)?b:a,notes[0]);
}
export class ReedGesture {
 constructor(now=0){this.traffic=new HarmonicGesture(now);this.episode=-1;this.last=-Infinity;this.note=null;this.band=null;}
 observe({state,track,position=.5,sample,now,params={}}){
  position=clamp(position);
  const pulse=this.traffic.take(sample,now,{gap:0}),onset=!!pulse&&now-this.last>(params.burst_gap_ms??220)/1000;
  let stage=sharedHarmony.stage;
  const band=Math.round(position*8),travel=this.band===null||Math.abs(position-this.band/8)>.0875;
  if(pulse){
   if(onset){this.episode++;stage=sharedHarmony.touch(state,now);}
   if(onset||travel||this.note===null){this.band=band;this.note=reedNote(musicFor(state,track),stage,this.band/8,Math.max(0,this.episode));}
   this.last=now;
  }
  return {trigger:!!pulse,onset,note:this.note,notes:this.note===null?[]:[this.note],stage,episode:this.episode,
   strength:pulse?clamp(Math.sqrt(pulse.bytes/(params.burst_reference??16000))):undefined};
 }
}
