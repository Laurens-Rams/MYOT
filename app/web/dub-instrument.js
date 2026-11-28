import {HARMONIC_VOICES} from './harmonic-structure.js';
import {DistanceGesture,distanceLed} from './distance-playing.js';
import {simulatedTracks} from './movement-simulation.js';
export const DUB_SOUND=Object.freeze({basePitch:0,range:7,space:.12});
const clamp=v=>Math.max(0,Math.min(1,v));
export const DUB_METHODS={movement:'Movement',distance:'Distance'};
export function dubInputHelp(params={}){
 if(params.phrase_mode==='structured')return 'Fresh traffic groups strike scale-locked chords. Distance selects one of three registers on the next attack. Shared music sets the harmonic path and minimum duration. Quiet adds no strikes; filtered echoes remain. Use Simulate to hear labelled fake bursts.';
 return (params.movement_mode==='movement'
 ? 'Movement · Wi-Fi or simulator. Left / right selects a chord; distance changes brightness and strength.'
 : 'Distance · Bluetooth or Wi-Fi. Distance chooses chords and shapes their brightness together.')+' Each stroke adds a chord. Brief detection gaps leave the existing echoes intact. Echo tempo sets the repeat spacing; Decay sets the memory.';
}
// Use the same eligibility decision for sound and its visible explanation.
export function dubInputs(state,frames=[],fallbackParams={},now=0,receivedAt=now){
 const graph=state?.graph?.graph;
 return (graph?.studio?.assignments||[]).flatMap((assignment,i)=>{
  if(!HARMONIC_VOICES.includes(assignment))return [];
  const params={...fallbackParams,...graph.nodes.find(n=>n.id===assignment)?.params};
  const track=i+1,row=state.graph.tracks?.find(r=>r.track===track);
  const device=state.devices?.find(d=>d.track===i),node=graph.nodes.find(n=>n.id===`track-${track}`);
  const simulated=simulatedTracks(state,HARMONIC_VOICES).has(track);
  const motion=frames.find(f=>f.track===track),horizontal=assignment==='dub'&&params.phrase_mode!=='structured'&&params.movement_mode==='movement';
  let reason='';
  if(state.output?.panic)reason='Output silenced';
  else if(node?.params.muted||device?.muted)reason='Phone muted';
  else if(params.enabled===false)reason='Dub memory disabled';
  else if(!state.running)reason='Start the receiver or use Simulate';
  else if(state.connection_lost||now-receivedAt>1000)reason='Connection lost';
  else if(!simulated&&state.source?.state==='error')reason='Receiver unavailable · use Simulate';
  else if(horizontal&&state.source?.mode==='bluetooth'&&!simulated)reason='Needs Wi-Fi or Simulate · Bluetooth uses Distance';
  else if(!device?.admitted||!row?.fresh||!Number.isFinite(row.closeness))reason='Waiting for a fresh phone reading';
  else if(horizontal&&(!motion||motion.id!==device.id||motion.connected===false||!Number.isFinite(motion.deadline)||motion.deadline<=now||!Number.isFinite(motion.balance)))reason='Waiting for left / right · use Wi-Fi or Simulate';
  const distanceMode=!horizontal&&(distanceLed(state)||assignment!=='dub'||params.phrase_mode==='structured');
  const identity=device?`${device.id}|${assignment}|${row?.generation??''}|${params.movement_mode}${distanceMode?'|distance-led':''}`:null;
  if(reason)return [{track,instrument:assignment,reason,ready:false,identity,generation:row?.generation,soft:!!row&&(reason.startsWith('Waiting for')||reason==='Connection lost')}];
  const position=clamp(row.closeness),pitchPosition=horizontal?clamp(motion.balance):position;
  return [{track,instrument:assignment,ready:true,reason:'',identity,generation:row.generation,qualifiedOnly:horizontal,position,pitchPosition,sampleAt:motion?.at??row.sample_seq,moving:horizontal&&motion.rateFresh!==false&&motion.fresh!==false&&!motion.guarded&&motion.controlRate>3,
   chord:distanceMode?2:Math.min(4,Math.floor(pitchPosition*5)),...(distanceMode?{distanceLed:true,semitones:(pitchPosition*2-1)*7}: {})}];
 });
}

export class DubGesture extends DistanceGesture {}
