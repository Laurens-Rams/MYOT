import {pianoKeys} from './piano-clock.js';
import {pitchWindow} from './piano-phrasing.js';
import {SCALE_NOTES} from './piano-scales.js';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

export function pianoHandRange(genie,hand,register={}){
 if(hand!=='left'&&hand!=='right')return {};
 const lo=genie.note_min,hi=genie.note_max;
 const far=Number.isFinite(register.melodyFar)?clamp(register.melodyFar,21,84):55,near=Number.isFinite(register.melodyNear)?clamp(register.melodyNear,far+12,108):96;
 const chordFar=Number.isFinite(register.chordFar)?clamp(register.chordFar,24,60):36,chordNear=Number.isFinite(register.chordNear)?clamp(register.chordNear,chordFar+12,84):65;
 let min=Math.max(lo,hand==='left'?chordFar:far),max=Math.min(hi,hand==='left'?chordNear:near);
 // A deliberately narrow/high/low user range still wins over the hand split.
 if(max-min<8){min=hand==='left'?lo:lo+(hi-lo)*.35;max=hand==='left'?lo+(hi-lo)*.65:hi;}
 return {note_min:Math.ceil(min),note_max:Math.floor(max)};
}

// The original Genie's scale/range, with a mandatory moving distance window.
// Called again at EVERY attack, including queued typing and chord notes.
export function activityPitch(state,track,bytes=0,freedom=1,reach=1,hand=null,register={}){
 const graph=state?.graph?.graph,raw=graph?.nodes.find(n=>n.id==='genie')?.params||{};
 const music=graph?.studio?.overrides?.[track-1]||graph?.studio?.shared||{};
 const selected={note_min:48,note_max:84,root:0,scale:'minor_pentatonic',...raw,...music};
 const genie={...selected,...pianoHandRange(selected,hand,register)};
 const position=clamp(state?.graph?.tracks?.find(r=>r.track===track)?.closeness??.5,0,1);
 // A full-keyboard setting must never disable distance in this style.
 const span=hand==='left'?Math.min(14,Math.max(4,(genie.note_max-genie.note_min)*.7)):
  clamp(genie.pitch_span||12,4,Math.max(4,(genie.note_max-genie.note_min)/3));
 // A larger Send may spread out, but cannot fill the entire saved keyboard and
 // erase distance. Leave at least 40% of a normal range for register travel.
 const width=Math.min(span*(.5+.5*clamp(freedom,0,1))*clamp(reach,1,3),Math.max(span,(genie.note_max-genie.note_min)*.6));
 const all=pianoKeys(genie),allowed=pitchWindow(all,position,{...genie,pitch_span:width});
 const strength=clamp(Math.log2(1+Math.max(0,bytes||0)/64)/8,0,1);
 const anchor=allowed[Math.min(allowed.length-1,Math.floor(strength*allowed.length))];
 const scale=SCALE_NOTES[genie.scale]||SCALE_NOTES.minor_pentatonic;
 const third=scale.includes(3)?3:scale.includes(4)?4:scale[1],fifth=scale.includes(7)?7:scale.includes(6)?6:scale[3];
 const pcs=[0,third,fifth].map(n=>(n+genie.root)%12),chord=allowed.filter(n=>pcs.includes(n%12));
 return {genie,hand,position,allowed,anchor,chord:chord.length?chord:[anchor],bed:chord.length?chord:[anchor],
  // Distance already owns the moving range. Applying it to the button as well
  // pins the model to button 0/7 at the extremes and erases size differences.
  button:Math.round(strength*7),distanceLed:true};
}
export function pitchFraction(note,palette){const i=palette.indexOf(note);return palette.length<2?.5:Math.max(0,i)/(palette.length-1);}
export function pitchAtFraction(palette,fraction=.5){return palette[Math.round(clamp(fraction,0,1)*(palette.length-1))];}
