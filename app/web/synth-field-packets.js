import {fieldAnswer,fieldBurstPlan} from './synth-field-gesture.js';
import {sizeStrength} from './packet-notes.js';

// Reuse the original chord-tone register. Packet size selects within that
// palette, never advances the old eight-event contour or extends its range.
export function fieldPacketPitch(music,plan,bytes,direction,p,position){
 const band=plan.band===4?4:3,bed=plan.bedNotes;
 const palette=[...new Set(Array.from({length:8},(_,episode)=>fieldAnswer(music,plan.stage,band,episode,'answer',bed)).flat())].sort((a,b)=>a-b);
 const target=fieldAnswer(music,plan.stage,band,0,'held',bed)[0];
 const centre=palette.reduce((best,n,i)=>Math.abs(n-target)<Math.abs(palette[best]-target)?i:best,0);
 const strength=sizeStrength(bytes,p['reference_'+direction],p),map=p[direction+'_map'];
 const sizeBand=Math.min(map.length-1,Math.floor(strength*map.length));
 const offset=Math.max(-p.field_steps,Math.min(p.field_steps,map[sizeBand]));
 const index=Math.max(0,Math.min(palette.length-1,centre+offset)),note=palette[index];
 const original=fieldBurstPlan(music,plan.stage,plan.bedBand,position,0,'held',plan.band);
 const synthNotes=[note],burstNotes=original.burstBlend<.5?original.dubNotes:synthNotes;
 return {...original,synthNotes,burstNotes,note,anchor:palette[centre],offset:index-centre,band:sizeBand,strength};
}
