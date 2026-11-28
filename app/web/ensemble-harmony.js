import {PianoSharedHarmony} from './piano-shared-harmony.js';
import {ensembleChordSettings} from './ensemble-chord-colour.js';

// One progression for the sounding, opted-in instruments in this artwork.
// Only accompaniment boundaries advance it. Action phrases follow; each
// instrument still supplies its own current distance window and articulation.
export function ensembleMusicState(state){
 const graph=state?.graph?.graph;if(!graph)return state;
 const studio=graph.studio||{},shared=studio.shared||{};
 return {...state,graph:{...state.graph,graph:{...graph,studio:{...studio,
  overrides:(studio.overrides||[]).map(o=>o?{...o,root:shared.root??0,scale:shared.scale||'minor_pentatonic'}:o)}}}};
}

export class EnsembleHarmony {
 constructor({readSettings=ensembleChordSettings}={}){this.readSettings=readSettings;this.members=new Map();this.harmony=new PianoSharedHarmony();this.signature=null;this.last=-Infinity;}
 join(owner,track,state,now){
  const shared=state?.graph?.graph?.studio?.shared||{},signature=`${state?.graph?.session||''}|${shared.root??0}|${shared.scale||'minor_pentatonic'}`;
  // A session ticks several phones using one captured timestamp, while an
  // attack between them reads the clock again. That small reordering is not
  // a new performance and must not reset everybody else's chord.
  if(signature!==this.signature||now<this.last-.8){this.members.clear();this.harmony.reset();this.signature=signature;this.last=now;}
  now=Math.max(now,this.last);this.last=now;
  for(const [key,tracks] of this.members){for(const [id,m] of tracks)if(now-m.at>.8)tracks.delete(id);if(!tracks.size)this.members.delete(key);}
  if(!this.members.size&&this.harmony.current)this.harmony.reset();
  let tracks=this.members.get(owner);if(!tracks){tracks=new Map();this.members.set(owner,tracks);}
  tracks.set(track,{at:now,position:state?.graph?.tracks?.find(r=>r.track===track)?.closeness??.5});
  return this.harmony;
 }
 leave(owner,track){const tracks=this.members.get(owner);if(track===undefined)this.members.delete(owner);else{tracks?.delete(track);if(!tracks?.size)this.members.delete(owner);}}
 apply(owner,track,state,pitch,hit,now){
  const harmony=this.join(owner,track,state,now),members=[...this.members.values()].flatMap(m=>[...m.values()]);
  const position=members.reduce((sum,m)=>sum+m.position,0)/members.length;
  // The mean distance steers the common choice; it never replaces any
  // phone's pitch window or makes one phone drag another through octaves.
  return {...harmony.apply({...pitch,position},hit,now,this.readSettings()),position:pitch.position};
 }
}
export const ensembleHarmony=new EnsembleHarmony();
