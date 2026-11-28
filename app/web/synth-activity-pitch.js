import {SCALE_NOTES} from './piano-scales.js';
import {activityPitch} from './piano-activity-pitch.js';
import {fieldBurstPlan,fieldVoicing,fieldUpperNotes} from './synth-field-gesture.js';
import {musicFor} from './harmonic-structure.js';
import {musicPermission} from './signal-bridge.js';

// Project only eligible Synth phones into the existing interaction scheduler.
// This is an in-memory view, never a graph/assignment write or Piano route.
export function synthActivityState(state){
 const graph=state?.graph?.graph;if(!graph)return state;
 const permissions=Array.from({length:5},(_,i)=>state.interaction?.routes?.some(r=>r.track===i+1&&r.label==='spotify')?{hard:true}:musicPermission(state,i+1,'synth'));
 return {...state,graph:{...state.graph,tracks:state.graph.tracks?.map(r=>({...r,piano_active:!permissions[r.track-1]?.hard})),graph:{...graph,
  studio:{...graph.studio,assignments:permissions.map(p=>p.hard?'none':'piano')},
  nodes:graph.nodes.map(n=>n.id==='piano'?{...n,params:{...n.params,enabled:graph.nodes.find(n=>n.id==='synth')?.params.enabled!==false,output:'piano'}}:n),
  edges:[...(graph.edges||[]).filter(e=>e.target!=='genie'&&e.target!=='piano'),
   {source:'genie',target:'piano',targetPort:'notes'},...permissions.flatMap((p,i)=>p.hard?[]:[{source:`track-${i+1}`,sourcePort:'out',target:'genie',targetPort:'track'}])]}}};
}
export function synthActivityPitch(state,track,bytes=0,freedom=1,reach=1,hand=null,hit={}){
 const graph=state.graph.graph,music=musicFor(state,track);
 const far=fieldBurstPlan(music,0,0,0).dubNotes;
 const near=Array.from({length:8},(_,i)=>fieldBurstPlan(music,0,8,1,i).synthNotes).flat();
 const lo=Math.min(...far),hi=Math.max(lo+12,...near);
 const range={note_min:lo,note_max:hi,pitch_span:8};
 const mapped={...state,graph:{...state.graph,graph:{...graph,nodes:graph.nodes.map(n=>n.id==='genie'?{...n,params:{...n.params,...range}}:n)}}};
 // Keep the original field register; the Piano hand split would force the
 // right voice above this instrument's accepted range.
 const pitch=activityPitch(mapped,track,bytes,freedom,Math.min(reach,1.5),null);
 if(hit.synthPhrase||hit.synthRecording){
  // Sends/recording need room for a melody/chord. Typing retains its exact
  // original narrow palette. Range still travels and never exceeds the field.
  const center=lo+(hi-lo)*pitch.position;
  const scale=Array.from({length:hi-lo+1},(_,i)=>lo+i).filter(n=>(SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic).includes((n-music.root+120)%12));
  const allowed=scale.filter(n=>Math.abs(n-center)<=7&&(hit.kind!=='recordingMelody'||n>=center-1));
  if(allowed.length){const pcs=new Set(pitch.chord.map(n=>n%12)),chord=allowed.filter(n=>pcs.has(n%12));
   return {...pitch,hand,allowed,anchor:allowed.reduce((a,b)=>Math.abs(b-pitch.anchor)<Math.abs(a-pitch.anchor)?b:a),chord:chord.length?chord:[allowed[0]],bed:chord.length?chord:[allowed[0]]};}
 }
 return {...pitch,hand};
}
export function synthActivityBed(state,track,harmony,free=false,heldBand){
 const music=musicFor(state,track),position=state.graph.tracks.find(r=>r.track===track)?.closeness??.5,band=heldBand??Math.round(position*8);
 const original=fieldVoicing(music,0,band),upper=fieldUpperNotes(music,0,band);
 if(!harmony||free)return {bedNotes:original,bedUpperNotes:upper};
 const tune=notes=>[...new Set(notes.map(note=>{
  const pool=Array.from({length:13},(_,i)=>note-6+i).filter(n=>n>=24&&n<=100&&harmony.tones.includes(n%12));
  return pool.reduce((a,b)=>Math.abs(b-note)<Math.abs(a-note)?b:a,pool[0]??note);
 }))];
 return {bedNotes:tune(original),bedUpperNotes:tune(upper)};
}
