import {SCALE_NOTES} from './piano-scales.js';
import {colourChord,cleanChordColour} from './ensemble-chord-colour.js';
const pc=n=>(n%12+12)%12;
const names=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const distance=(a,b)=>Math.min(pc(a-b),pc(b-a));

function chordsFor(genie){
 const scale=(SCALE_NOTES[genie.scale]||SCALE_NOTES.minor_pentatonic).map(n=>pc(n+genie.root));
 return scale.map(root=>{
  const has=n=>scale.includes(pc(root+n));
  const third=has(4)?4:has(3)?3:has(5)?5:2;
  const fifth=has(7)?7:has(6)?6:has(8)?8:9;
  const tones=[...new Set([root,pc(root+third),pc(root+fifth)].filter(n=>scale.includes(n)))];
  return {root,tones};
 }).filter(chord=>chord.tones.length>=2);
}

// A shared harmonic state per phone, not a stored I–V–vi–IV loop. Boundaries
// choose related chords using distance, traffic size and the previous harmony.
// Every voice is subsequently intersected with its latest distance window.
export class PianoSharedHarmony {
 reset(){this.signature=null;this.current=null;this.changed=-Infinity;this.step=0;this.rootStep=0;this.bytes=0;this.activityAt=-Infinity;}
 constructor(){this.reset();}
 apply(pitch,hit,now,options={}){
  const signature=`${pitch.genie.root}|${pitch.genie.scale}`;
  if(signature!==this.signature){this.reset();this.signature=signature;this.chords=chordsFor(pitch.genie);}
  if(!this.chords.length)return pitch;
  if(hit.cue){this.bytes=hit.bytes||0;this.activityAt=now;}
  // The accompaniment owns chord changes. A long Send or a fresh typing layer
  // follows the chord actually sounding instead of silently advancing it.
  const boundary=hit.chordStart||hit.trialChord||hit.backgroundEvent||hit.group==='ordinary'&&!hit.flowingChord;
  const colour=cleanChordColour(options.colour);let advanced=false;
  if(!this.current||boundary&&(now-this.changed>=2.6||hit.advanceHarmony===true&&now-this.changed>=.12)){
   const bytes=now-this.activityAt<6?this.bytes:hit.bytes||0;
   const size=Math.round(Math.log2(1+bytes/64)),n=this.chords.length;
   const target=(Math.round(pitch.position*(n-1))+size+this.rootStep)%n;
   const ranked=this.chords.map((chord,i)=>{
    const common=this.current?chord.tones.filter(t=>(this.current.baseTones||this.current.tones).includes(t)).length:0;
    const movement=this.current?distance(chord.root,this.current.root):0;
    const score=common*.9+(i===target?1.8:0)+(movement>=3&&movement<=5?.45:0)-(this.current?.root===chord.root?2.6:0);
    return {chord,score,tie:(i-target+n)%n};
   }).sort((a,b)=>b.score-a.score||a.tie-b.tie);
   this.current=colourChord(ranked[0].chord,pitch.genie,colour);this.changed=now;this.step++;this.rootStep++;advanced=true;
  }
  if(boundary&&!advanced&&this.current.colour!==colour){this.current=colourChord(this.current,pitch.genie,colour);this.step++;}
  let chord=pitch.allowed.filter(n=>this.current.tones.includes(pc(n)));
  // Narrow user ranges remain authoritative even if they contain no current
  // chord tone: use the nearest available note, never escape the distance range.
  if(!chord.length)chord=[pitch.allowed.reduce((a,b)=>distance(b,this.current.root)<distance(a,this.current.root)?b:a)];
  const safe=n=>this.current.tones.includes(pc(n))||this.current.tones.every(t=>![1,6].includes(distance(n,t)));
  const followsChord=hit.kind==='typing'||hit.sendRole==='run';
  const palette=followsChord?chord:[...new Set([...pitch.allowed.filter(safe),...chord])].sort((a,b)=>a-b);
  return {...pitch,allowed:palette,chord,bed:chord,anchor:palette.reduce((a,b)=>Math.abs(b-pitch.anchor)<Math.abs(a-pitch.anchor)?b:a),
   harmonyRoot:this.current.root,harmonyName:names[this.current.root],harmonyStep:this.step,harmonyTones:this.current.tones,harmonyColour:this.current.colour,harmonyColourTone:this.current.colourTone,distanceAllowed:pitch.allowed};
 }
}

export function flowingChordNote(pitch,step){
 const chord=pitch.chord;
 // Follow the currently voiced chord up and back, so scale, distance and the
 // shared harmony determine the notes instead of an authored melody.
 const contour=[0,.45,1,.65,.35,.8];
 return chord[Math.round(contour[step%contour.length]*(chord.length-1))];
}
