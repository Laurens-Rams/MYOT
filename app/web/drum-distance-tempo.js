import {musicPermission} from './signal-bridge.js';
const clamp=x=>Math.max(0,Math.min(1,x));

// Read the selected instrument, before outgoing crossfade routes are added.
// A connected second drum phone prevents either phone taking tempo ownership.
export function drumTempoChoice(state){
 const studio=state?.graph?.graph?.studio,base=studio?.shared?.bpm??142;
 if(!studio?.drum_distance_tempo)return {target:base,reason:'off',phones:[]};
 const phones=[];
 if(state.running&&!state.connection_lost&&!state.output?.panic){
  for(const [i,id] of (studio.assignments||[]).entries()){
   if(!['drums','beat','jazzdrums'].includes(id))continue;
   const p=musicPermission(state,i+1,id);
   if(p.hard||!p.device?.admitted||p.device.wifi?.associated===false)continue;
   phones.push({track:i+1,near:p.row?.fresh&&Number.isFinite(p.row.closeness)?clamp(p.row.closeness):null});
  }
 }
 const one=phones.length===1?phones[0]:null;
 const far=studio.drum_tempo_far??120,close=studio.drum_tempo_close??180;
 return one?.near!=null?{target:far+(close-far)*one.near,reason:'distance',phones,track:one.track,near:one.near}
  :{target:base,reason:phones.length>1?'multiple':one?'unavailable':'none',phones};
}

export class DrumDistanceTempo{
 constructor(){this.bpm=null;this.at=null;this.beat=0;}
 update(state,now){
  const studio=state?.graph?.graph?.studio;if(!studio)return;
  const dt=this.at==null?0:Math.max(0,now-this.at);
  if(this.at!=null)this.beat+=dt*this.bpm/60;
  this.at=now;this.choice=drumTempoChoice(state);this.enabled=!!studio.drum_distance_tempo;
  this.defaultBpm=studio.shared.bpm;
  if(this.bpm==null)this.bpm=this.defaultBpm;
  // Bounded slew prevents signal jitter pitching loops back and forth. Beat
  // position remains continuous, including fallback and switch-off.
  const step=18*Math.min(.25,dt),delta=this.choice.target-this.bpm;
  this.bpm+=Math.sign(delta)*Math.min(Math.abs(delta),step);
 }
 beatAt(at){return this.beat+(at-this.at)*this.bpm/60;}
 timeFor(beat){return this.at+(beat-this.beat)*60/this.bpm;}
 get following(){return this.enabled||Math.abs(this.bpm-this.defaultBpm)>.001;}
 project(state){
  const graph=state?.graph?.graph,studio=graph?.studio;if(!studio||this.bpm==null)return state;
  const following=this.following,shared={...studio.shared,bpm:this.bpm};
  return {...state,musicClock:{bpm:this.bpm,at:this.at,beat:this.beat,following},graph:{...state.graph,graph:{...graph,
   studio:{...studio,shared,overrides:following?studio.overrides.map(v=>v?{...v,bpm:this.bpm}:v):studio.overrides},
   nodes:following?graph.nodes.map(n=>Number.isFinite(n.params?.bpm)?{...n,params:{...n.params,bpm:this.bpm}}:n):graph.nodes
  }}};
 }
 visual(wall=Date.now(),now=performance.now()/1000,playing=true){return {bpm:this.bpm??142,origin:wall-now*1000+this.timeFor(0)*1000,source:playing?'music':'tempo'};}
 status(){return {...this.choice,bpm:this.bpm,defaultBpm:this.defaultBpm,enabled:this.enabled};}
}

export function retimeEvents(events,previous,timing){
 if(!previous||!Number.isFinite(previous.bpm)||!Number.isFinite(previous.at)||!Number.isFinite(previous.beat)||previous.bpm===timing.bpm)return;
 for(const e of events||[]){
  if(!Number.isFinite(e.at))continue;
  const beat=previous.beat+(e.at-previous.at)*previous.bpm/60;
  e.at=timing.timeFor(beat);
 }
}

export function tempoDescription(s){
 if(!s)return 'Waiting for tempo';
 const prefix=`${s.bpm.toFixed(1)} BPM · `;
 return prefix+(s.reason==='distance'?`Phone ${s.track} · ${Math.round(s.near*100)}% close · target ${s.target.toFixed(0)}`:
  `${s.defaultBpm} BPM default · ${s.reason==='multiple'?'several drum phones':s.reason==='unavailable'?'distance unavailable':s.reason==='none'?'no active drum phone':'distance tempo off'}`);
}
