import {SCALE_NOTES} from './piano-scales.js';
export const CHORD_COLOURS={current:'Current · familiar chords',fifths:'Open · roots & fifths',sevenths:'Warm · sevenths',ninths:'Airy · added ninths',suspended:'Suspended · floating chords'};
export const CHORD_COLOUR_HELP={current:'Your existing chord notes and progression.',fifths:'Fewer chord tones, with open fifths and octave space. Sparse and grounded.',sevenths:'Adds a scale-compatible seventh for a softer, richer chord.',ninths:'Adds the second above the root as a ninth colour. More air and gentle tension.',suspended:'Replaces the third with a fourth or second where the scale allows it. A floating, less settled colour.'};
const KEY='airfield-ensemble-chord-colour-v1',pc=n=>(n%12+12)%12;
export const cleanChordColour=value=>Object.hasOwn(CHORD_COLOURS,value)?value:'current';
let colour='current';try{colour=cleanChordColour(JSON.parse(globalThis.localStorage?.getItem(KEY)||'{}').colour);}catch{}
export const ensembleChordSettings=()=>({colour});
export function saveEnsembleChordColour(value){colour=cleanChordColour(value);globalThis.localStorage?.setItem(KEY,JSON.stringify({colour}));return colour;}

// Keep the root-selection algorithm on its original triads. Colour is applied
// after that decision, so adding a seventh cannot silently rewrite the path.
export function colourChord(chord,genie,choice='current'){
 const colour=cleanChordColour(choice),baseTones=chord.baseTones||chord.tones,root=chord.root;
 const scale=(SCALE_NOTES[genie.scale]||SCALE_NOTES.minor_pentatonic).map(n=>pc(n+genie.root));
 const interval=steps=>steps.map(n=>pc(root+n)).find(n=>scale.includes(n));
 let tones=[...baseTones],colourTone=null;
 if(colour==='fifths')tones=[root,baseTones[2]??baseTones.at(-1)];
 if(colour==='sevenths'){colourTone=interval([11,10]);if(colourTone!==undefined)tones.push(colourTone);}
 if(colour==='ninths'){colourTone=interval([2]);if(colourTone!==undefined)tones.push(colourTone);}
 if(colour==='suspended'){colourTone=interval([5,2]);if(colourTone!==undefined)tones=[root,colourTone,baseTones[2]??baseTones.at(-1)];}
 return {...chord,baseTones:[...baseTones],tones:[...new Set(tones)],colour,colourTone:Number.isInteger(colourTone)?colourTone:null};
}

// The alternative colours use at most four voices. Avoid tight bass clusters,
// retain the colour tone when it exists in the actual distance window, and
// prefer nearby inversions without pinning a moving phone to its old register.
export function colourVoicing(pitch,previous=[]){
 const pool=pitch.chord,choice=pitch.harmonyColour||'current';
 if(choice==='current'){const count=Math.min(3,pool.length),start=Math.floor((pool.length-count)/2);return pool.slice(start,start+count);}
 if(pool.length<=2)return [...pool];
 const count=Math.min(choice==='sevenths'||choice==='ninths'?4:3,pool.length),candidates=[];
 const choose=(start,notes)=>{if(notes.length===count){candidates.push(notes);return;}for(let i=start;i<=pool.length-(count-notes.length);i++)choose(i+1,[...notes,pool[i]]);};choose(0,[]);
 const centre=(pool[0]+pool.at(-1))/2;
 const score=notes=>{
  const pcs=new Set(notes.map(pc)),mean=notes.reduce((s,n)=>s+n,0)/notes.length;
  let cost=Math.abs(mean-centre)*.3-pcs.size*2;
  if(Number.isInteger(pitch.harmonyRoot)&&!pcs.has(pitch.harmonyRoot))cost+=4;
  if(Number.isInteger(pitch.harmonyColourTone)&&pool.some(n=>pc(n)===pitch.harmonyColourTone)&&!pcs.has(pitch.harmonyColourTone))cost+=12;
  for(let i=1;i<notes.length;i++)if(notes[i-1]<48&&notes[i]-notes[i-1]<4)cost+=6;
  if(previous.length)cost+=notes.reduce((s,n)=>s+Math.min(...previous.map(p=>Math.abs(p-n))),0)*.12;
  return cost;
 };
 return candidates.sort((a,b)=>score(a)-score(b))[0];
}
