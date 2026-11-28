import {interactionInputs} from './interaction-runtime.js';
import {neutralChordNotes} from './neutral-grains.js';
import {transformVoicing} from './guitar-transform-model.js';
const expected={whatsapp:'piano',instagram:'guitar',google_maps:'drums',spotify:'synth'};
export const OPENING_WAIT_MS=700;
export function drumOpeningTiming(music={},beat=0){
 const quarter=60/Math.max(40,Math.min(220,music.bpm||125)),phase=Number.isFinite(beat)?beat:0;
 let step=quarter;while(step>.65)step/=2;while(step<.35)step*=2;
 const kitAt=(Math.ceil(phase+(.35+2*step)/quarter)-phase)*quarter;
 return {delays:[0,kitAt-2*step,kitAt-step],kitAt,leadMs:(kitAt-.12)*1000};
}
export function appOpeningRows(state,now,receivedAt){
 const graph=state?.graph?.graph;
 return interactionInputs(state,now,receivedAt).map(row=>{
  const route=state.interaction?.routes?.find(r=>r.track===row.track);
  const simulated=state.devices?.find(d=>d.id===row.id)?.simulation||(state.simulations||(state.simulation?[state.simulation]:[])).some(s=>s.track===row.track);
  const ready=row.ready&&state.source?.mode==='wifi'&&!simulated&&route?.selection_source==='app-title'&&route.valid===true;
  const service=ready?row.label:null,instrument=expected[service];
  const params=graph.nodes.find(n=>n.id===row.instrument)?.params||{};
  return {...row,ready,service,identity:row.identity+'|'+(route?.selection_stream??''),
   cue:instrument===row.instrument&&params.enabled!==false?instrument:null};
 });
}
// Observe the existing accepted app title. Startup/recovery are baselines, not
// invented openings. Each phone owns one cancellable, short-lived request.
export class AppOpeningGate {
 constructor(){this.previous=new Map();this.pending=new Map();this.serial=0;}
 update(rows,enabled,now){
  const current=new Map(rows.map(r=>[r.track,r]));
  for(const [track,p] of this.pending){const r=current.get(track);if(!enabled||!r?.ready||r.identity!==p.identity||r.service!==p.service||r.cue!==p.cue||now>p.until)this.pending.delete(track);}
  for(const row of rows){
   const old=this.previous.get(row.track);
   if(!row.ready){this.previous.delete(row.track);continue;}
   this.previous.set(row.track,row);
   if(enabled&&row.cue&&old?.identity===row.identity&&old.service!==row.service)
    this.pending.set(row.track,{...row,at:now,until:now+OPENING_WAIT_MS,serial:++this.serial});
  }
  for(const track of this.previous.keys())if(!current.has(track))this.previous.delete(track);
  return [...this.pending.values()];
 }
 consume(track){this.pending.delete(track);}
 reset(){this.previous.clear();this.pending.clear();}
}
export function appOpeningPlan(instrument,{music={},closeness=.5,beat=0}={}){
 const near=Math.max(0,Math.min(1,closeness)),bpm=Math.max(40,Math.min(220,music.bpm||125)),quarter=60/bpm;
 const chord=neutralChordNotes(music,Math.min(2,Math.floor(near*3)));
 if(instrument==='piano')return [chord[0]-12,chord[1]-12,chord[0],chord[1],chord[2],chord[3],chord[1]+12].map((note,i)=>({kind:'piano',note,delay:[0,.15,.31,.48,.67,.88,1.12][i],duration:.3,release:.45,gain:[.17,.13,.15,.13,.14,.12,.11][i],pan:(i-3)*.065}));
 if(instrument==='guitar'){
  const notes=transformVoicing(music,null,{distance:near,far:40,near:48});
  const picked=[0,2,4].map((slot,i)=>({kind:'guitar',note:notes[slot],delay:[0,.18,.34][i],duration:.23,release:.26,gain:[.05,.043,.038][i],pan:(slot/5-.5)*.45}));
  const brushed=[.52,.88,1.36].flatMap((delay,strum)=>(strum===1?[5,4,3,2,1,0]:[0,1,2,3,4,5]).map((slot,i)=>({kind:'guitar',note:notes[slot],delay:delay+i*.026,duration:strum===2?.48:.22,release:.26,gain:[.031,.021,.03][strum],pan:(slot/5-.5)*.45})));
  return [...picked,...brushed];
 }
 if(instrument==='drums'){
  // Descend into the existing pulse; the regular kick supplies the landing.
  const {delays}=drumOpeningTiming(music,beat);
  return [
   {kind:'drum-tom',delay:delays[0],duration:.23,release:.12,gain:.31,rate:1.5,pan:-.06},
   {kind:'drum-tom',delay:delays[1],duration:.24,release:.13,gain:.36,rate:1.1,pan:0},
   {kind:'drum-tom',delay:delays[2],duration:.23,release:.11,gain:.72,rate:.75,pan:0}
  ];
 }
 if(instrument==='synth')return [chord[0]+12,chord[2]+12].map((note,i)=>({kind:'synth',note,delay:i*.14,duration:.35,release:.25,gain:i?.11:.14,pan:i?.18:-.18}));
 return [];
}
