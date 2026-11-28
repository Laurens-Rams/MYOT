import {SCALE_NOTES,SCALE_LABELS} from './piano-scales.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function motionPitchSettings(params={}){
 const root=Number.isInteger(params.root)&&params.root>=0&&params.root<12?params.root:0;
 const scale=SCALE_NOTES[params.scale]?params.scale:'minor_pentatonic';
 const low=Number.isFinite(params.note_min)?clamp(Math.ceil(params.note_min),21,108):48;
 const high=Number.isFinite(params.note_max)?clamp(Math.floor(params.note_max),21,108):84;
 return {root,scale,note_min:low,note_max:high};
}
export function motionBassSettings(params={}){
 const {root,scale}=motionPitchSettings(params);
 return {root,scale,note_min:24+root,note_max:60+root};
}
export function motionPitchNotes(params={}){
 const p=motionPitchSettings(params),notes=[];
 for(let n=p.note_min;n<=p.note_max;n++)if(SCALE_NOTES[p.scale].includes((n-p.root+120)%12))notes.push(n);
 return notes;
}
export const motionScaleLabel=scale=>SCALE_LABELS[scale]||SCALE_LABELS.minor_pentatonic;
export const motionNoteName=midi=>Number.isInteger(midi)?`${['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][midi%12]}${Math.floor(midi/12)-1}`:'';
// The already mirrored balance is 0 at the left, 1 at the right. Hold near a
// boundary; adjacent changes need a second fresh observation, larger moves
// can select their destination immediately. No timer invents another note.
export class MotionScalePitch {
 constructor(){this.reset();}
 reset(){this.identity=null;this.paletteKey=null;this.index=null;this.note=null;this.at=null;this.pending=null;}
 observe(balance,at,identity,notes){
  const paletteKey=notes.join(',');
  if(identity!==this.identity||paletteKey!==this.paletteKey){this.reset();this.identity=identity;this.paletteKey=paletteKey;}
  if(!notes.length)return null;
  if(!Number.isFinite(balance)||!Number.isFinite(at))return this.note;
  if(this.at!==null&&at<=this.at)return this.note;
  if(this.at!==null&&at-this.at>.6)this.pending=null;
  this.at=at;
  const position=clamp(balance,0,1)*(notes.length-1),candidate=Math.round(position);
  if(this.index===null||Math.abs(candidate-this.index)>=2){this.index=candidate;this.pending=null;}
  else if(Math.abs(position-this.index)<=.8){this.pending=null;}
  else if(this.pending?.index===candidate&&at-this.pending.at>=.075){this.index=candidate;this.pending=null;}
  else if(this.pending?.index!==candidate)this.pending={index:candidate,at};
  return this.note=notes[this.index];
 }
}
