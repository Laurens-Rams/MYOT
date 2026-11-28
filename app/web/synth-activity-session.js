import {CircleMusicPublisher} from './circle-music-events.js';
import {synthActionEffects} from './synth-action-effects.js';
import {PianoEngine} from './piano-engine.js';
import {WhatsAppPianoStyle} from './whatsapp-live-session.js';
import {synthActivitySettings} from './synth-activity-settings.js';
import {synthActivityState,synthActivityPitch,synthActivityBed} from './synth-activity-pitch.js';
import {packetSettings} from './packet-note-settings.js';
import {ensembleMusicState} from './ensemble-harmony.js';
import {synthSendHits,synthPhotoHits,synthVideoHits,synthActionColour,synthPerformanceHit} from './synth-media.js';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

// Only a note sink: no Piano samples, audio context, native track or extra voice.
// The same Genie/scheduler drives the existing Synth Field worklet.
export class SynthActivityAudio {
 constructor(session){this.session=session;this.loaded=true;}
 get context(){return this.session.context;}
 get currentTime(){return this.context?.currentTime??0;}
 async resume(){} async load(done){done?.(0,0);} setSound(){} peak(){return 0;}
 play(hit){
  const voice=this.session.voices[hit.track-1],base=voice?.activityBase;
  if(!this.session.enabled||!base?.gate)return null;
  const ring=hit.group==='whatsapp-ring',time=Math.max(this.currentTime,hit.time??this.currentTime);
  voice.node.port.postMessage({activityHit:{note:hit.note,layer:hit.group||'ordinary',ringtone:ring,
   delay:clamp(time-this.currentTime,0,.2),strength:clamp(hit.velocity*(hit.voiceGain??1),0,1),
   brightnessLift:synthActionColour(hit),resonant:!!hit.synthResonant&&!ring,resonantSize:hit.synthSize??.5,
   duration:clamp(hit.duration*(ring||hit.synthMedia||hit.synthResonant||hit.synthRecording?1:.65),.06,1.4),release:hit.synthMedia||hit.synthResonant||hit.synthRecording?hit.release:clamp(.16+.18*base.decay+(hit.release??.2)*.25,.15,1.4),
   burstBlend:hit.synthRecording&&hit.kind==='recordingBass'?Math.min(.25,base.burstBlend):hit.synthResonant?base.burstBlend**2:base.burstBlend,mergeWindow:hit.mergeWindow??0}});
  voice.notes=[hit.note];voice.lastBurst=this.session.now();return time;
 }
 releaseGroup(group,track=null,duration=.12){
  for(let i=0;i<this.session.voices.length;i++)if(track===null||track===i+1)this.session.voices[i].node.port.postMessage({activityRelease:{group,duration}});
 }
 releaseTrack(track){this.releaseGroup(null,track);}
 liftPedal(track,group,duration){this.releaseGroup(group,track,duration);}
 stop(){this.releaseGroup(null);} dispose(){}
}
export class SynthActivitySession {
 constructor(session,{engineFactory=o=>new PianoEngine(o)}={}){
  this.circleNotes=new CircleMusicPublisher();this.epoch=0;this.session=session;this.now=()=>session.now()/1000;
  this.engine=engineFactory({audio:new SynthActivityAudio(session),now:this.now});
  const previousNote=this.engine.onNote;
  this.engine.onNote=event=>{previousNote?.(event);if(!session.enabled||event.silent)return;
   this.circleNotes.synth({...event,delay:Math.max(0,event.time-this.engine.audio.currentTime)},session.state,this.engine.audio,this.style?.activities.get(event.track));};
  this.style=new WhatsAppPianoStyle({engine:this.engine,now:this.now,readTraffic:session.readTraffic,
   readSettings:synthActivitySettings,pitchFor:synthActivityPitch,shapeHit:synthPerformanceHit,sendHits:synthSendHits,photoHits:synthPhotoHits,videoHits:synthVideoHits,
   // Piano's quiet chord is the field's already-sustaining bed. Let that
   // boundary choose harmony without restriking a short foreground chord.
   onAccompaniment:({pitch})=>pitch.chord[0]??pitch.anchor});
 }
 tick(){
  const s=this.session,o=synthActivitySettings();
  if(!o.enabled||!s.enabled){if(this.running)this.stop();return;}
  if(!this.running){this.running=true;this.loading=true;this.error=null;const epoch=++this.epoch;
   void this.engine.start().catch(e=>{if(epoch===this.epoch)this.error=e.message;}).finally(()=>{if(epoch===this.epoch)this.loading=false;});}
  if(this.loading||this.error)return;
  const state=synthActivityState(s.state);this.state=state;
  this.style.tick({state,receivedAt:s.receivedAt/1000,packet:packetSettings('synth'),enabled:true});
  
 }
 shakeChord(track,settings={}){
  const s=this.session,v=s.voices[track-1];if(!s.enabled||!(v?.activityBase||v?.fieldBase)?.gate||!(settings.amount>0))return {message:'Waiting for Synth Field'};
  const state=ensembleMusicState(s.state),pitch=synthActivityPitch(state,track);
  this.style.ensemble.apply(this,track,s.state,pitch,{chordStart:true,advanceHarmony:true},this.now());
  const bed=this.bed(track);v.node.port.postMessage({harmonicShake:{...settings,notes:bed.bedNotes,upper:bed.bedUpperNotes}});
  return {message:'C · Synth notes swell into the next harmony'};
 }
 bed(track){
  const o=synthActivitySettings(),activity=this.style.activities.get(track);
  const linked=o.progression&&!activity?.video,state=linked?ensembleMusicState(this.session.state):this.session.state;
  if(linked&&this.session.enabled&&this.session.voices[track-1]?.synthMode==='spotify')this.style.ensemble.join(this,track,this.session.state,this.now());
  return synthActivityBed(state,track,linked?this.style.ensemble.harmony.current:null,activity?.video,this.session.voices[track-1]?.fieldGesture?.bedBand);
 }
 colour(){const o=synthActivitySettings();return {bedBreathing:o.bedBreathing,bedBreathSeconds:o.bedBreathSeconds};}
 filter(track){const o=synthActivitySettings();if(o.actionEffects?.enabled)return synthActionEffects.read(this.session.state,track,this.now(),this.session.enabled).filter;return (this.style.activities.get(track)?.callFilterGain??0)*synthActivitySettings().callFilterMax;}
 status(){return {...this.style.status(),ready:this.running&&!this.loading&&!this.error,message:this.error|| (this.loading?'Loading local Genie for Synth Field…':this.style.message.replaceAll('Piano','Synth Field'))};}
 stop(){this.style.ensemble.leave(this);this.circleNotes.clear('synth');++this.epoch;this.running=false;this.loading=false;this.style.stop();this.engine.dispose();}
}
