import {voiceLimitSettings} from './app-voice-limits.js';
import {interactionAudioState} from './interaction-runtime.js';
export const SOUND_SETTINGS_KEY='airfield-sound-transitions-v1';
export function soundSettings(v={}) {
 const saved=Number.isFinite(v.fadeSeconds)?Math.max(0,Math.min(5,v.fadeSeconds)):1.8;
 // Upgrade the former short symmetric fade once; a deliberately disabled
 // fade stays disabled and subsequent slider choices retain their duration.
 const fadeSeconds=v.handoverVersion===2||saved===0?saved:Math.max(1.8,saved);
 return {...voiceLimitSettings(v),roomVoicePiano:v.roomVoicePiano!==false,secondaryMotifs:v.secondaryMotifs!==false,appCues:v.appCues!==false,appCueLevel:Number.isFinite(v.appCueLevel)?Math.max(0,Math.min(1,v.appCueLevel)):.7,fadeSeconds,handoverVersion:2,appVoicePitchLift:Number.isFinite(v.appVoicePitchLift)?Math.max(0,Math.min(12,v.appVoicePitchLift)):4,appVoices:v.appVoices!==false,journeyLimit:Number.isFinite(v.journeyLimit)?Math.max(0,Math.min(12,v.journeyLimit)):0,voiceMode:v.voiceMode==='quick'?'quick':'journey',journeySpeed:Number.isFinite(v.journeySpeed)?Math.max(1,Math.min(2,v.journeySpeed)):1.15,voiceSeconds:Number.isFinite(v.voiceSeconds)?Math.max(.25,Math.min(12,v.voiceSeconds)):2.5};}
export function loadSoundSettings(){try{return soundSettings(JSON.parse(localStorage.getItem(SOUND_SETTINGS_KEY))||{});}catch{return soundSettings();}}
export function saveSoundSettings(v){const next=soundSettings({...loadSoundSettings(),...v});localStorage.setItem(SOUND_SETTINGS_KEY,JSON.stringify(next));return next;}
export function envelopeValue(e,now){
 if(!e)return 1;
 if(now>=e.start+e.duration)return e.to;
 if(now<=e.start)return e.from;
 return e.from+(e.to-e.from)*(now-e.start)/e.duration;
}
// One independently scheduled envelope per phone and sound. A newly requested
// engine prepares at zero while the old sound remains available. Only once it
// is ready does it enter quickly while the previous sound fades more slowly. Current input is used
// throughout; these are audio routes, never held/fabricated sensor snapshots.
export const SOUND_VOICES=['piano','direct','orbits','drums','string','stringbass','bass','dub','synth','chords','reeds','bows','guitar','kinetic','narrator','bursts','neutral','none'];
// Direct changes start immediately, with only a short edge to avoid a click.
// This never adds an app-confirmation wait or changes the displayed selection.
export const SWITCH_EDGE_SECONDS=.012;
// Shake drums is a playing style of the same physical native drum kit.
export const soundVoice=id=>['beat','jazzdrums'].includes(id)?'drums':id;
export const soundTailActive=(state,track)=>state?.soundTailTracks?.includes(track)===true;
export class SoundTransitions {
 constructor({now=()=>performance.now(),onEnvelope=()=>{},finishingFade=()=>false}={}){Object.assign(this,{now,onEnvelope,finishingFade});this.phones=new Map();}
 set(track,p,id,from,to,duration,start=this.now()){const e={from,to,start,duration};p.envelopes.set(id,e);this.onEnvelope(track,id,e);}
 startFade(track,p,now){
  p.pending=false;p.noteWaitMs=0;
  for(const id of SOUND_VOICES){
   const previous=p.envelopes.get(id),incoming=id===p.target;
   // A third app must not repeatedly extend an older instrument's tail.
   if(!incoming&&previous?.to===0&&previous.duration>0)continue;
   const seconds=incoming?Math.min(.12,p.fadeSeconds):p.fadeSeconds;
   this.set(track,p,id,envelopeValue(previous,now),incoming?1:0,Math.max(SWITCH_EDGE_SECONDS,seconds)*1000,now);
  }
 }
 noteScheduled(track,instrument,leadSeconds=0){
  const p=this.phones.get(track);
  if(!p?.safe||!p.pending||!p.noteWaitMs||p.target!==instrument||!Number.isFinite(leadSeconds))return;
  const now=this.now();
  // A source can be queued well ahead of its audible attack. Leave the
  // outgoing music up until a near attack or the ordinary one-beat deadline.
  p.noteAt=Math.min(p.noteAt,now+Math.max(0,leadSeconds)*1000);
  if(p.noteAt<=now+25)this.startFade(track,p,now);
 }
 update(state,{enabled=false,seconds=1.8,ready=()=>true,waitForNote=()=>0}={}){
  this.state=state;const studio=state?.graph?.graph?.studio;if(!studio)return state;
  const now=this.now();
  for(let track=1;track<=studio.assignments.length;track++){
   const assignment=studio.assignments[track-1],target=soundVoice(assignment),device=state.devices?.find(d=>d.track===track-1),row=state.graph.tracks?.find(r=>r.track===track),node=state.graph.graph.nodes.find(n=>n.id===`track-${track}`);
   const identity=`${state.graph.session}|${device?.id}|${row?.generation}|${device?.wifi?.association_epoch}|${device?.wifi?.reception_resets}`;
   const safe=!!(enabled&&state.running&&!state.connection_lost&&!state.output?.panic&&!node?.params.muted&&!device?.muted&&device?.admitted&&device?.wifi?.associated!==false&&row?.fresh&&state.source?.state!=='error');
   let p=this.phones.get(track);
   if(!p||p.identity!==identity||p.bypass!==!enabled||p.safe!==safe||(!safe&&p.target!==target)){
    p={identity,target,drumMode:target==='drums'?assignment:null,safe,bypass:!enabled,pending:false,envelopes:new Map()};this.phones.set(track,p);
    for(const id of SOUND_VOICES)this.set(track,p,id,!enabled||id===target?1:0,!enabled||id===target?1:0,0,now);
    continue;
   }
   // The MIDI channel is shared, but its playing mode must survive a fade out.
   if(target==='drums')p.drumMode=assignment;
   if(!safe)continue;
   if(target!==p.target){
    p.target=target;p.pending=true;p.noteAt=Infinity;p.readySince=null;
    p.noteWaitMs=seconds>0&&this.gain(track,target,now)===0?waitForNote(assignment,track):0;
   }
   p.fadeSeconds=seconds;
   const disabled=state.graph.graph.nodes.find(n=>n.id===assignment)?.params.enabled===false;
   if(p.pending&&(target==='none'||disabled||ready(assignment,track))){
    p.readySince??=now;
    if(!disabled&&seconds>0&&p.noteWaitMs&&now+25<p.noteAt&&now-p.readySince<p.noteWaitMs)continue;
    this.startFade(track,p,now);
   }
  }
  return state;
 }
 gain(track,instrument,now=this.now()){
  const p=this.phones.get(track);return p?envelopeValue(p.envelopes.get(soundVoice(instrument)),now):1;
 }
 active(track,instrument){
  const p=this.phones.get(track),id=soundVoice(instrument);
  if(!p||p.bypass)return !!p&&p.target===id;
  if(p.target===id||this.gain(track,id)>0)return true;
  const e=p.envelopes.get(id);
  // A busy source can advance the page clock ahead of the output device.
  // Release the old engine after the last running audio ramp has finished.
  return !!(p.safe&&e?.from>0&&e.to===0&&e.duration&&this.finishingFade(track,id));
 }
 view(state,instrument){
  if(!instrument||!state?.graph?.graph?.studio)return state;
  const ids=Array.isArray(instrument)?instrument:[instrument];
  const assignments=state.graph.graph.studio.assignments.map((assignment,i)=>{
   const p=this.phones.get(i+1);if(!p)return ids.includes(assignment)?assignment:'none';
   return ids.find(id=>(soundVoice(id)!=='drums'||id===p.drumMode)&&this.active(i+1,id))||'none';
  });
  const soundTailTracks=assignments.flatMap((id,i)=>id!=='none'&&this.phones.get(i+1)?.safe&&soundVoice(id)!==this.phones.get(i+1)?.target?[i+1]:[]);
  return {...interactionAudioState(state,assignments),soundTailTracks,selectedSoundAssignments:state.graph.graph.studio.assignments};
 }
 signature(){return [...this.phones].map(([track,p])=>[track,p.target,...SOUND_VOICES.filter(id=>this.active(track,id))]);}
}

// The native server normally closes a drum track as soon as its saved route
// changes. Its existing one-second output lease also serves short handovers.
// Acquire while the real drum route is active, before a change, to avoid a
// request gap. This grants audio output only; no simulated input is created.
export function nativeRouteTracks(state){
 if(!state?.running||state.output?.panic||state.connection_lost||state.source?.state==='error')return [];
 const graph=state.graph?.graph;
 return (state.graph?.tracks||[]).filter(row=>{
  const instrument=graph?.studio?.assignments?.[row.track-1],device=state.devices?.find(d=>d.track===row.track-1);
  return ['drums','beat','jazzdrums'].includes(instrument)&&row.fresh&&device?.admitted&&!device.muted&&device.wifi?.associated!==false&&
   !graph.nodes.find(n=>n.id===`track-${row.track}`)?.params.muted&&graph.nodes.find(n=>n.id===instrument)?.params.enabled!==false;
 }).map(row=>row.track);
}
