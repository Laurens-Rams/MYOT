import {SCALE_CATALOG} from './piano-scales.js';
import {HarmonyPhrase} from './harmony-phrase.js';

export const HARMONY_OPTIONS={standard:'Full scale',fifth_tension:'Tension → resolve'};
export const HARMONY_HELP='Tension → resolve leaves out thirds and favours the fifth while the input changes. All notes stay in the chosen scale and range.';
const PIANO_ENDING=' Piano lands on a sustained chord in the selected key: C–E–G in C major, C–E♭–G in C minor. A narrow range may give a smaller chord.';
export const HARMONY_INPUT_HELP={
 movement:'Ease your movement to end a phrase; you do not need to be completely still. Continuous movement resolves after about 4 seconds. Piano leaves 1.2 seconds for the chord to ring before another phrase.'+PIANO_ENDING,
 genie:'Ease the distance changes to end a phrase; small movements can continue. Continuous changes resolve after about 4 seconds. Genie leaves 1.2 seconds for the chord to ring, then resumes. Each phone follows its own fresh readings; slower readings can delay the ending.'+PIANO_ENDING,
 acid:'Ease your movement to end a phrase; you do not need to be completely still. Continuous movement resolves after about 4 seconds. Acid briefly holds one resolving tone, then resumes movement or follows Keep a tone at rest.',
};
export const SETTLE_SECONDS=.65;
export const RESOLVE_SECONDS=.45;
const pc=(note,root)=>(note-root+120)%12;
const nearest=(notes,target)=>notes.reduce((best,n)=>best===null||Math.abs(n-target)<Math.abs(best-target)?n:best,null);

// A weighted ascending palette keeps left/right register intact. Repeating the
// fifth gives it a wider region of the control, with neighbours for suspension.
// Scales without a perfect fifth use their closest available fifth-region note.
export function tensionNotes(notes,root=0){
 const withoutThirds=notes.filter(n=>![3,4].includes(pc(n,root)));
 const classes=[...new Set(withoutThirds.map(n=>pc(n,root)))].sort((a,b)=>a-b);
 const fifth=nearest(classes,7);
 const index=classes.indexOf(fifth),around=new Set([0,classes[index-1],fifth,classes[index+1]]);
 return withoutThirds.flatMap(n=>around.has(pc(n,root))?Array(pc(n,root)===fifth?3:1).fill(n):[]);
}

export function resolutionNote(notes,lastNote,root=0,scale='minor_pentatonic'){
 const quality=SCALE_CATALOG[scale]?.quality;
 const third=['minor','diminished'].includes(quality)?3:4;
 const thirds=notes.filter(n=>pc(n,root)===third);
 const roots=notes.filter(n=>pc(n,root)===0);
 return nearest(thirds.length?thirds:roots,lastNote);
}

// Prefer a complete tonic triad in root position near the preceding register.
// Restricted ranges keep only available chord tones; never add an off-scale key.
export function resolutionChord(notes,lastNote,root=0,scale='minor_pentatonic'){
 const quality=SCALE_CATALOG[scale]?.quality;
 const intervals=quality==='diminished'?[0,3,6]:quality==='augmented'?[0,4,8]:quality==='minor'?[0,3,7]:[0,4,7];
 const keys=[...new Set(notes)].sort((a,b)=>a-b),target=Number.isInteger(lastNote)?lastNote:keys[Math.floor(keys.length/2)];
 const candidates=keys.filter(n=>pc(n,root)===0).map(n=>intervals.map(i=>n+i).filter(k=>keys.includes(k)));
 candidates.sort((a,b)=>b.length-a.length||Math.abs(a.at(-1)-target)-Math.abs(b.at(-1)-target));
 if(candidates[0]?.length)return candidates[0];
 return intervals.map(i=>nearest(keys.filter(n=>pc(n,root)===i),target)).filter(n=>n!==null).sort((a,b)=>a-b);
}

export function pianoResolution(notes,lastNote,music={},sound={}){
 const chord=resolutionChord(notes,lastNote,music.root,music.scale);
 return {fixedNote:chord[0],resolutionNotes:chord,keyList:notes,root:music.root,scale:music.scale,
  reason:'Resolution',velocity:.62,accent:0,softness:sound.softness,
  duration:Math.max(1.1,sound.note_length??.45),release:sound.release??1.2,harmonyAmount:0,modelOnly:false};
}

// One independent instance per phone. Only increasing source timestamps count
// as stillness. Gaps, guards, source changes and musical edits cancel a cadence.
export class MovementHarmony {
 constructor(){this.reset();}
 reset(){this.key=null;this.at=null;this.quietAt=null;this.armed=false;this.lastNote=null;this.resolved=null;this.resolveUntil=-Infinity;this.resolutionId=0;this.phrase=new HarmonyPhrase();}
 observe({style='standard',notes=[],root=0,scale='minor_pentatonic',identity,at,now,rate,guarded=false,resolveFor=RESOLVE_SECONDS}){
  const key=JSON.stringify([style,identity,root,scale,notes]);
  if(key!==this.key){this.reset();this.key=key;}
  const enabled=style==='fifth_tension';
  if(!enabled)return {notes,phase:'standard',note:null,resolutionId:0};
  if(!Number.isFinite(at)||!Number.isFinite(now)||!Number.isFinite(rate)||guarded){this.reset();return {notes:tensionNotes(notes,root),phase:'unavailable',note:null,resolutionId:0};}
  if(this.at!==null&&at<this.at)return {notes:tensionNotes(notes,root),phase:'unavailable',note:null,resolutionId:0};
  const moving=rate>3;
  if(this.at===null||at>this.at){
   if(this.at!==null&&at-this.at>.25){this.armed=false;this.quietAt=null;this.resolved=null;this.resolveUntil=-Infinity;this.phrase.reset();}
   this.at=at;
   if(now>=this.resolveUntil){
    if(moving){this.quietAt=null;this.resolved=null;}
    else if(this.armed&&this.quietAt===null)this.quietAt=at;
    const phraseEnd=this.phrase.observe(at,Math.max(0,rate),moving||this.armed);
    if(this.armed&&(phraseEnd||(this.quietAt!==null&&at-this.quietAt>=SETTLE_SECONDS))){
     this.resolved=resolutionNote(notes,this.lastNote,root,scale);
     this.armed=false;this.quietAt=null;this.phrase.reset();
     if(this.resolved!==null){this.resolveUntil=now+resolveFor;++this.resolutionId;}
    }
   }
  }
  const resolving=now<this.resolveUntil;
  return {notes:moving||this.armed?tensionNotes(notes,root):notes,
   phase:resolving?'resolve':moving?'moving':this.armed?'settling':'rest',
   note:resolving||!moving?this.resolved:null,resolutionId:this.resolutionId};
 }
 played(note){if(Number.isInteger(note)){this.armed=true;this.lastNote=note;}}
}
