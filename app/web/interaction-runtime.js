// Resolve only audio routing. The editor retains Auto/manual assignments.
const amount=value=>Number.isFinite(value)?Math.max(0,Math.min(1,value)):0;
const simulated=(state,track)=>(state.simulations||(state.simulation?[state.simulation]:[])).some(s=>s.track===track);
const instruments=new Set(['piano','direct','orbits','drums','jazzdrums','string','stringbass','bass','dub','synth','chords','reeds','bows','guitar','kinetic','narrator','beat','bursts','neutral','none']);
export function routedInstrument(assignment, route){
 if (assignment !== 'auto') return assignment;
 return route?.valid && instruments.has(route.instrument) ? route.instrument : 'neutral';
}
export function interactionAudioState(state,overrideAssignments=null){
 const graph=state?.graph?.graph,studio=graph?.studio;
 if(!studio||!overrideAssignments&&studio.interaction_mode!=='distance-led')return state;
 const routes=state.interaction?.routes||[],byTrack=new Map(routes.map(r=>[r.track,r]));
 const assignments=overrideAssignments||studio.assignments.map((value,i)=>{
  const route=byTrack.get(i+1);
  return routedInstrument(value,route);
 });
 const generator=studio.piano_style?.startsWith('jazz')?'jazz':'genie';
 const targets=new Set(['genie','jazz','blues','direct','orbits','drums','jazzdrums','string','stringbass','bass','dub','synth','chords','reeds','bows','guitar','kinetic','narrator','beat','bursts']);
 const edges=graph.edges.filter(e=>!(e.source.startsWith('track-')&&targets.has(e.target)));
 assignments.forEach((instrument,i)=>{
  if(['auto','none','neutral'].includes(instrument))return;
  const target=instrument==='piano'?generator:instrument;
  edges.push({id:`activity-${i+1}-${target}`,source:`track-${i+1}`,sourcePort:'out',target,targetPort:'track'});
  if(instrument==='piano'&&studio.piano_style==='jazz_duet')edges.push({id:`activity-${i+1}-blues`,source:`track-${i+1}`,sourcePort:'out',target:'blues',targetPort:'track'});
 });
 const tracks=state.graph.tracks.map(row=>{
  const device=state.devices?.find(d=>d.track===row.track-1&&d.admitted);
  const node=graph.nodes.find(n=>n.id===`track-${row.track}`);
  const ready=!!(device&&row.fresh&&state.running&&!state.output?.panic&&!state.connection_lost&&!device.muted&&!node?.params.muted&&
   device.wifi?.associated!==false&&(simulated(state,row.track)||state.source?.state!=='error'));
  const instrument=assignments[row.track-1],route=byTrack.get(row.track);
  return {...row,network_burst:ready&&studio.network_bursts?amount(route?.network_burst):0,
   piano_active:ready&&instrument==='piano',orbits_active:ready&&instrument==='orbits',
   blues_active:ready&&instrument==='piano'&&studio.piano_style==='jazz_duet'};
 });
 return {...state,graph:{...state.graph,tracks,graph:{...graph,edges,studio:{...studio,assignments}}}};
}

export function interactionInputs(state,now,receivedAt){
 const graph=state?.graph?.graph,studio=graph?.studio;
 if(studio?.interaction_mode!=='distance-led')return [];
 return (state.graph.tracks||[]).map(row=>{
  const device=state.devices?.find(d=>d.track===row.track-1&&d.admitted);
  const muted=device?.muted||graph.nodes.find(n=>n.id===`track-${row.track}`)?.params.muted;
  const simulation=simulated(state,row.track),route=state.interaction?.routes?.find(r=>r.track===row.track);
  const elapsed=Number.isFinite(now)&&Number.isFinite(receivedAt)?now-receivedAt:Infinity;
  const ready=!!(state.running&&!state.output?.panic&&!state.connection_lost&&now-receivedAt<1000&&device&&row.fresh&&!muted&&
   elapsed>=0&&device.wifi?.associated!==false&&Number.isFinite(row.closeness)&&
   (simulation||state.source?.state!=='error'&&route?.valid!==false));
  const activity=device?.wifi?.activity||row.activity;
  const selection=state.app_selection?.tracks?.find(r=>r.track===row.track);
  const sharedTitle=route?.selection_source==='app-title'&&selection?.measured&&selection.phone_id===device?.id&&
   selection.stream_id===route.selection_stream&&selection.now_ms===route.selection_ms;
  const classificationFresh=ready&&!simulation&&route?.valid===true&&(sharedTitle||Number.isFinite(activity?.age_s)&&
   activity.age_s>=0&&activity.age_s+elapsed/1000<=2&&activity.label===route.label);
  const assignment=studio.assignments[row.track-1],instrument=routedInstrument(assignment,route);
  const wifi=device?.wifi,radioIdentity=wifi&&wifi.association_epoch!==undefined?`${device.id}|${wifi.association_epoch}|${wifi.reception_resets??0}`:null;
  return {track:row.track,id:device?.id,identity:`${device?.id}|${row.generation}|${wifi?.association_epoch??''}|${wifi?.reception_resets??''}|${state.graph.session??''}`,radioIdentity,ready,
   closeness:row.closeness,instrument,label:classificationFresh?route.label:'unknown',
   burst:ready&&studio.network_bursts?amount(row.network_burst):0};
 });
}

export class ShakeSpeechGate{
 constructor(){this.phones=new Map();this.next=0;}
 reset(){this.phones.clear();this.next=0;}
 update(inputs,motion,now){
  const candidates=[];
  const present=new Set(inputs.map(input=>input.track));
  for(const track of this.phones.keys())if(!present.has(track))this.phones.delete(track);
  for(const input of inputs){
   const frame=motion.find(f=>f.track===input.track),old=this.phones.get(input.track);
   if(!input.ready||input.instrument==='none'){this.phones.delete(input.track);continue;}
   const p=old?.identity===input.identity?old:{identity:input.identity,armed:true,last:-Infinity,seq:null,motionIdentity:null};
   this.phones.set(input.track,p);
   if(!frame||frame.id!==input.id||frame.connected!==true||frame.fresh!==true||frame.rateFresh!==true||frame.guarded||
    !Number.isFinite(frame.deadline)||frame.deadline<=now||input.radioIdentity&&frame.identity!==input.radioIdentity)continue;
   if(p.motionIdentity!==frame.identity){p.motionIdentity=frame.identity;p.seq=null;p.armed=true;}
   // PerformRoster returns PhoneRadioMotion.view(): `at` is the qualified
   // radio reading time in seconds; deadline and this clock are milliseconds.
   // Never fall back to a visual rate or a fabricated sample counter.
   const seq=frame.at,rate=frame.controlRate;
   if(!Number.isFinite(seq)||p.seq!==null&&seq<=p.seq||!Number.isFinite(rate)||rate<0)continue;
   p.seq=seq;
   if(rate<4)p.armed=true;
   if(p.armed&&rate>=9){
    // Consume the gesture even during cooldown. A held high reading must not
    // become a delayed announcement when the cooldown happens to expire.
    p.armed=false;
    if(now-p.last>=1800){p.last=now;candidates.push(input);}
   }
  }
  if(now<this.next||!candidates.length)return null;
  this.next=now+1600;
  return candidates[0]; // No queue: a crowded room cannot build stale speech.
 }
}
