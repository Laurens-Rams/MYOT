import {PianoClock} from './piano-clock.js';

// Musical overrides never enter the receiver or proximity filters.
export function musicalState(state, track=null) {
 const graph=state?.graph?.graph,studio=graph?.studio;
 if(!studio)return state;
 const music=(track&&studio.overrides[track-1])||studio.shared;
 return {...state,graph:{...state.graph,graph:{...graph,nodes:graph.nodes.map(node=>{
  if(['genie','direct'].includes(node.id))return {...node,params:{...node.params,root:music.root,scale:music.scale}};
  if(node.id==='jazz')return {...node,params:{...node.params,root:music.root}};
  if(['rhythm','orbits'].includes(node.id))return {...node,params:{...node.params,bpm:music.bpm}};
  return node;
 })}}};
}
export function phoneState(state,track) {
 const next=musicalState(state,track),graph=next.graph.graph;
 return {...next,graph:{...next.graph,
  tracks:next.graph.tracks.map(t=>t.track===track?t:{...t,piano_active:false,blues_active:false,orbits_active:false}),
  graph:{...graph,edges:graph.edges.filter(e=>!e.source.startsWith('track-')||e.source===`track-${track}`)}}};
}

// Only musical clocks are duplicated for overrides. Samples, inference worker
// and the five phone model memories remain shared in the existing PianoEngine.
export class StudioPianoClock extends PianoClock {
 constructor(options={}){super(options);this.options=options;this.overrides=new Map();}
 update(state,now){
  const wanted=state?.graph?.graph?.studio?.overrides||[];
  for(const [track,clock] of this.overrides)if(!wanted[track-1]){clock.enable(false,now);this.overrides.delete(track);}
  wanted.forEach((value,index)=>{
   if(!value)return;const track=index+1;
   if(!this.overrides.has(track))this.overrides.set(track,new PianoClock({...this.options,onHit:event=>this.options.onHit?.({...event,overrideTrack:track}),onLeftReset:id=>this.options.onLeftReset?.(id??track)}));
   const clock=this.overrides.get(track);clock.enable(this.enabled,now);clock.update(phoneState(state,track),now);
  });
  const next=musicalState(state);
  super.update({...next,graph:{...next.graph,tracks:next.graph.tracks.map(t=>this.overrides.has(t.track)?{...t,piano_active:false,blues_active:false}:t)}},now);
 }
 enable(value,now){super.enable(value,now);for(const clock of this.overrides?.values()||[])clock.enable(value,now);}
 reset(){super.reset();for(const clock of this.overrides?.values()||[])clock.reset();}
 tick(now){super.tick(now);for(const clock of this.overrides.values())clock.tick(now);}
 tickMovement(frames,now){super.tickMovement(frames,now);for(const clock of this.overrides.values())clock.tickMovement(frames,now);}
 played(event,note){if(event.overrideTrack)this.overrides.get(event.overrideTrack)?.played(event,note);else super.played(event,note);}
 snapshot(){return super.snapshot().map(t=>this.overrides.get(t.track)?.snapshot().find(x=>x.track===t.track)||t);}
}
