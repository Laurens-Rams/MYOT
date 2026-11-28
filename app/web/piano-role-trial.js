import {WhatsAppLivePlayer} from './whatsapp-live-player.js';
import {phraseContext} from './whatsapp-phrases.js';
import {pianoSendSize} from './piano-send.js';
import {pitchFraction} from './piano-activity-pitch.js';
import {colourVoicing} from './ensemble-chord-colour.js';
import {shapeGeniePhrase} from './typing-genie-phrasing.js';

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const PIANO_ROLE_TRIALS={current:'A · Current Piano',roles:'B · Calm chords + free Genie'};
export const PIANO_QUIET_STYLES={chords:'Calm held chords',flowing:'Flowing chords · gentle pedal'};
export const roleTrial=o=>o?.roleTrial==='roles';
// Effective audition choices only: switching back never rewrites the saved A settings.
export const roleTrialSettings=o=>roleTrial(o)?{...o,method:'genie',backgroundMode:'gentle',sendGesture:'rising'}:o;

export function trialTypingHits(context,cue,o,energy=0){
 const seconds=clamp(o.phraseSeconds,.35,1.8),count=clamp(Math.round(o.phraseNotes),2,15);
 const expression=o.expression??.75,pedal=o.typingPedal??.65,texture=o.typingTexture||'single';
 const weights=Array.from({length:count},(_,i)=>1+.22*expression*Math.cos(Math.PI*2*i/(count-1)));
 const unit=seconds/weights.reduce((a,b)=>a+b,0);let at=cue.at;
 return weights.map((weight,i)=>{
  const gap=weight*unit,arch=Math.sin(Math.PI*i/(count-1)),role=i===0?'arrival':i===count-1?'resolve':i===Math.round(count/2)?'accent':'passing';
  const chordVoices=texture==='single'?1:Math.min(o.typingVoices??3,texture==='tremolo'?2:role==='accent'?3:2);
  const hit={at,cue:cue.id,note:context.anchor,bytes:cue.bytes,kind:'typing',group:'typing',modelAtAttack:true,trialMelody:true,
   // Saved count and length control the pace. Repetition earns touch, never
   // secretly multiplies the number of notes in a typing phrase.
   chordVoices,role,phraseStep:i,phraseCount:count,texture,tension:(o.tension??.5)*energy,
   recallPair:texture==='tremolo'&&i%2===1,autoTouch:energy,deltaTime:gap,preserveArticulation:true,
   duration:gap*(1+.45*pedal),release:clamp(o.release*(1+.6*pedal),.05,1.2),
   velocity:(.30+.13*energy+.16*arch*expression)*(o.foreground??1)*(i===0&&energy===0?.94:1),
   accent:expression*(role==='accent'?.32+.24*energy:.06+.1*arch+.12*energy)};
  at+=gap;return hit;
 });
}

// The existing gate still owns deduplication, source freshness and phone resets.
// Only B's musical lanes differ: Send never cancels the unfinished Genie line.
export class PianoRolePlayer extends WhatsAppLivePlayer {
 cancel(clear=true,reason){
  super.cancel(clear,reason);
  if(clear){this.typingEnergy=0;this.playing=false;this.flushToken=(this.flushToken||0)+1;}
 }
 prepareCue(cue){this.queue=this.queue.filter(h=>cue.type==='typing'?h.kind!=='typing':h.kind==='typing');}
 queueHits(hits){
  this.queue.push(...hits);this.queue.sort((a,b)=>a.at-b.at);
  this.until=Math.max(...this.queue.map(h=>h.at+h.duration))+.25;
 }
 enqueueBackground(hits){this.queue.push(...hits);this.queue.sort((a,b)=>a.at-b.at);this.flush(this.now());}
 accept(cue,scene,o,now){
  const context=phraseContext(scene,cue,this.heard.map(h=>h.note));let hits;
  this.prepareCue(cue,now,scene);
  if(cue.type==='typing'){
   const recent=Math.max(0,1-(now-this.lastTyping)/3);
   this.typingEnergy=Math.min(1,((this.typingEnergy||0)+.3)*recent);
   if(!recent)this.heard=[];
   this.lastTyping=now;
   // A fresh cue renews the line; an already playing Send retains its own lane.
   hits=shapeGeniePhrase(trialTypingHits(context,cue,o,this.typingEnergy),scene);
   this.message=`Typing · right-hand Genie · automatic touch ${Math.round(this.typingEnergy*100)}%`;
   this.receipt({cue,method:'Original Genie · automatic touch',energy:this.typingEnergy,plannedNotes:hits.length});
  }else{
   if(cue.type==='send'){
    const recent=Math.max(0,1-(now-this.lastSend)/(o.sendRepeatWindow??3));
    this.sendMomentum=Math.min(1,(this.sendMomentum+.35)*recent);this.lastSend=now;
    cue={...cue,momentum:this.sendMomentum};hits=this.sendHits(context,cue,o);
    const size=pianoSendSize(cue,o);
    this.message=`Send over Genie · ${size.characters===null?'size unknown · medium base':`≈${size.characters} characters`} · ${Math.round(hits[0].sendStrength*100)}% flourish`;
    this.receipt({cue,method:'Layered Send',...size,strength:hits[0].sendStrength,momentum:this.sendMomentum,plannedStrikes:hits[0].strikeCount});
   }else if(cue.type==='video'){hits=this.videoHits(context,cue,o);this.message='Video-like · large media · overlapping chords + rises';this.receipt({cue,method:this.message});
   }else{hits=this.photoHits(context,cue,o);this.message=hits[0]?.photoRole?'Photo · full chords + rising roll':'Photo · rising chord bloom';this.receipt({cue,method:this.message});}
   if(hits[0]?.synthPhrase)this.message=`${cue.type} · resonant melody · ${hits.length} notes`;
   if(cue.sourceKind==='media_upload')this.message=`Media upload · ${Math.round(cue.bytes/1000)} kB · type unknown${cue.type==='video'?' · large-media gesture':''}`;
   hits=hits.map(h=>({...h,bytes:cue.bytes,chordNote:true,pitchFraction:h.synthPhrase?h.pitchFraction:pitchFraction(h.note,context.chord)}));
  }
  this.queueHits(hits,cue,now);
 }
 flush(now){
  if(this.playing||!this.active)return;
  while(this.queue.length&&this.queue[0].at<=now+.015){
   const hit=this.queue.shift();if(now-hit.at>.12)continue;
   // After a short main-thread delay, preserve this phrase's spacing instead
   // of firing several overdue roll/typing attacks on top of one another.
   if(hit.layerId&&now-hit.at>.025){
    const delay=now-hit.at;hit.at=now;
    for(const next of this.queue)if(next.layerId===hit.layerId)next.at+=delay;
    const layer=this.layers?.get(hit.layerId);if(layer)layer.end+=delay;
    this.until+=delay;this.queue.sort((a,b)=>a.at-b.at);
   }
   const epoch=this.epoch,token=this.flushToken;this.playing=true;
   // Serialize accepted attacks, not whole phrases: a simultaneous Send waits
   // for the current inference, then sounds without being dropped as "busy".
   let played;try{played=this.play({...hit,track:this.track});}catch(e){this.playing=false;this.fail(e);return;}
   void Promise.resolve(played).then(note=>{
    if(epoch===this.epoch&&Number.isInteger(note)&&hit.kind==='typing'){
     this.heard.push({note,at:now});this.heard=this.heard.slice(-8);
    }
   }).catch(e=>{if(epoch===this.epoch)this.fail(e);}).finally(()=>{
    if(token!==this.flushToken)return;this.playing=false;this.flush(this.now());
   });
   return;
  }
 }
}

export const trialChord=(pitch,previous=[])=>colourVoicing(pitch,previous);
export class PianoRoleBackground {
 constructor(track){this.track=track;this.reset();}
 reset(){this.active=false;this.identity=null;this.lastAt=-Infinity;this.resumeAt=-Infinity;this.step=0;this.nextAt=-Infinity;}
 take({now,active,identity,foreground,options,state}){
  if(!active){this.reset();return [];}
  if(this.identity!==identity){this.reset();this.identity=identity;}
  this.active=true;
  if(foreground){this.resumeAt=now+.35;this.lastAt=-Infinity;this.step=0;this.nextAt=-Infinity;return [];}
  if(now<this.resumeAt)return [];
  const position=clamp(state?.graph?.tracks?.find(t=>t.track===this.track)?.closeness??.5,0,1);
  const interval=3.8-2.2*position;
  if(options.quietStyle==='flowing'){
   if(now<this.nextAt)return [];
   // Each cycle is one pedalled broken chord. Slow arrival and departure around
   // a connected middle; no gain/attack modulation of the whole instrument.
   const step=this.step%6,weights=[1.15,.95,.88,.92,1,1.1],gap=interval*weights[step]/6;
   this.step++;this.nextAt=now+gap;
   return [{at:now,kind:'backgroundFlow',group:'ordinary',flowingChord:true,chordStep:step,
    chordStart:step===0,pedal:true,pedalLift:step===0,bytes:0,
    velocity:(.21+.035*position)*(options.ordinaryLevel??.55)*(step===0?1.08:step===5?.8:.92),accent:step===0?.05:.01,
    duration:interval+.2,release:.45,preserveArticulation:true}];
  }
  if(now-this.lastAt<interval)return [];this.lastAt=now;
  return [{at:now,kind:'backgroundChord',group:'ordinary',trialChord:true,bytes:0,
   velocity:(.18+.04*position)*(options.ordinaryLevel??.55),accent:.02,
   duration:interval*.62,release:Math.min(1.4,interval*.42),preserveArticulation:true}];
 }
 get build(){return 0;}
 get phrase(){return 'calm chords';}
}
