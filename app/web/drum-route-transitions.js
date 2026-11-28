import {musicPermission} from './signal-bridge.js';
import {DrumOpeningRequests} from './drum-opening-requests.js';

// Receives already-resolved audio routes, so manual and Auto use one handover.
// Track each phone independently; a second arrival cannot replace the first.
export class DrumRouteTransitions {
 constructor({modes=['earlier','drop'],requests=true}={}){this.modes=modes;this.requests=requests;this.reset();}
 reset(){this.previous=new Map();this.active=new Map();}
 update(state,{enabled=false,now=0}={}){
  const next=new Map(),started=[];
  for(let track=1;track<=5;track++){
   const graph=state?.graph?.graph,instrument=graph?.studio?.assignments?.[track-1];
   const {hard,row,device}=musicPermission(state,track,instrument);
   const ready=enabled&&this.modes.includes(graph?.studio?.traffic_kit?.intro_mode)&&graph?.studio?.interaction_mode==='distance-led'&&!hard&&
    !state.connection_lost&&state.source?.state!=='error'&&device?.admitted&&
    device.wifi?.associated!==false&&row?.fresh&&Number.isFinite(row.closeness)&&
    graph.nodes.find(n=>n.id==='drums')?.params.enabled!==false&&
    state.drumSwitchAudition?.track!==track;
   const identity=ready?`${state.graph.session}|${device.id}|${row.generation}|${device.wifi?.association_epoch}|${device.wifi?.reception_resets}`:null;
   const old=this.previous.get(track),active=this.active.get(track);
   if(!ready||active&&(active.identity!==identity||instrument!=='drums'))this.active.delete(track);
   if(!ready)continue;
   next.set(track,{identity,instrument});
   if(old?.identity===identity&&old.instrument==='neutral'&&instrument==='drums'){
    this.active.set(track,{identity,armed:now,requests:null});started.push(track);
   }
  }
  this.previous=next;return started;
 }
 read(track,now){
  if(!this.requests)return null;
  const entry=this.active.get(track);if(!entry)return null;
  if(!entry.requests){
   // Never replay an old route change after a delayed native connection.
   if(now-entry.armed>2){this.active.delete(track);return null;}
   entry.requests=new DrumOpeningRequests(`route-opening|${entry.identity}`,now);
  }
  return entry.requests.read(now);
 }
}
