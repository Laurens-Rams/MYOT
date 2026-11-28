import {pianoVideoHits} from './piano-video.js';
import {phraseContext,typingRequest,typingHits,actionHits,rulePhrase} from './whatsapp-phrases.js';
import {WhatsAppCueGate} from './whatsapp-live-cues.js';
import {pitchFraction} from './piano-activity-pitch.js';
import {shapeTyping,shapeAction} from './piano-performance.js';
import {pianoSendHits,pianoSendSize,SEND_GESTURES} from './piano-send.js';
import {pianoPhotoHits} from './piano-photo.js';
import {shapeGeniePhrase} from './typing-genie-phrasing.js';

export class WhatsAppLivePlayer {
 constructor({track,play,release,generate,sendHits=pianoSendHits,photoHits=pianoPhotoHits,videoHits=pianoVideoHits,now=()=>performance.now()/1000}){
  Object.assign(this,{track,play,release,generate,sendHits,photoHits,videoHits,now});this.gate=new WhatsAppCueGate();this.epoch=0;
  this.queue=[];this.heard=[];this.lastTyping=-Infinity;this.lastSend=-Infinity;this.sendMomentum=0;this.until=-Infinity;this.receipts=[];this.message='Waiting for new WhatsApp cues';
 }
 cancel(clear=true,reason){this.epoch++;this.queue=[];this.until=-Infinity;this.release(clear,reason);if(clear){this.typingProgress=null;this.lastTypingChoice=null;this.playing=false;this.flushToken=(this.flushToken||0)+1;this.heard=[];this.phraseStart=null;this.lastTyping=-Infinity;this.lastSend=-Infinity;this.sendMomentum=0;}}
 update({data,identity,active,scene,options,now=this.now()}){
  // Changing the saved typing count affects future phrases. It needn't reset a
  // live Piano voice or skip a fresh cue arriving on this same tick.
  const signature=JSON.stringify(scene.typingPreview?{...options,phraseNotes:undefined}:options);
  if(signature!==this.signature){this.cancel();this.gate=new WhatsAppCueGate();this.signature=signature;this.receipts=[];this.message='Waiting for new WhatsApp cues';}
  const gate=this.gate.update(data,active,identity,now,options);
  // Media can be usable while chat clues are not. Keep the shared scheduler
  // alive for the independently gated duet/call parts without inventing cues.
  const continuous=!!(active&&scene.continuousActive),key=`${identity}|${data?.stream_id}|${data?.chat_clues?.resets}`;
  const reset=continuous?key!==this.sourceIdentity||data.now_ms<this.sourceClock||data.now_ms-this.sourceClock>1500:gate.reset;
  if(reset&&(this.active||this.queue.length))this.cancel();
  this.sourceIdentity=key;this.sourceClock=data?.now_ms;
  this.active=gate.live||continuous;
  if(scene.suppressOrdinary)this.queue=this.queue.filter(h=>h.group!=='ordinary');
  const pickup=scene.voice==='piano'&&(options.layered||options.roleTrial==='roles')?.012:.06;
  if(gate.cue){
   let phraseOptions=options;
   if(gate.cue.type==='typing' && scene.typingPreview){
    const count=scene.typingPreview.phraseNotes??options.phraseNotes;
    phraseOptions={...options,phraseNotes:count};
    this.typingProgress={cue:gate.cue.id,played:0,planned:count};
    this.lastTypingChoice=null;
   }
   this.accept({...gate.cue,at:now+pickup},{...scene,typingGap:now-this.lastTyping},phraseOptions,now);
  }
  if(this.active)this.flush(now);
  return {active:this.active,foreground:this.active&&now<this.until,cue:gate.cue,message:this.message,heard:this.heard.slice(-8),last:this.receipts.at(-1)};
 }
 accept(cue,scene,o,now){
  this.cancel(false,cue.type);const epoch=this.epoch;
  if(now-this.lastTyping>3){this.heard=[];this.phraseStart=null;}
  const context=phraseContext(scene,cue,this.heard.map(h=>h.note));
  this.message=`${cue.type==='typing'?'Typing-like phrase':cue.type==='photo'?'Photo-like bloom':'Send-like chord'} · ${o.method}`;
  if(cue.type!=='typing'){
   const pianoSend=scene.voice==='piano'&&cue.type==='send';
   if(pianoSend){
    const recent=Math.max(0,1-(now-this.lastSend)/(o.sendRepeatWindow??3));
    this.sendMomentum=Math.min(1,(this.sendMomentum+.35)*recent);this.lastSend=now;
    cue={...cue,momentum:this.sendMomentum};
   }
   const hits=scene.voice==='piano'&&cue.type==='video'?this.videoHits(context,cue,o):pianoSend?this.sendHits(context,cue,o):scene.voice==='piano'&&cue.type==='photo'?this.photoHits(context,cue,o):actionHits(context,cue,o);
   this.queue=(!pianoSend&&scene.voice==='piano'?shapeAction(hits,o):hits).map(h=>({...h,pitchFraction:h.synthPhrase?h.pitchFraction:pitchFraction(h.note,context.chord),chordNote:true,bytes:cue.bytes}));
   this.until=Math.max(...this.queue.map(h=>h.at+h.duration))+.25;
   if(cue.type==='video')this.message='Video-like · large media · overlapping chords + rises';
   const size=pianoSend?pianoSendSize(cue,o):null;
   if(size)this.message=`Send-like · ${SEND_GESTURES[o.sendGesture||'rising']} · ${size.characters===null?'size unknown · medium base':`≈${size.characters} characters`} · ${Math.round(hits[0].sendStrength*100)}% flourish${this.sendMomentum>0?` · repeat build ${Math.round(hits[0].sendBuild*100)}%`:''}`;
   this.receipt({cue,method:pianoSend?'Piano size gesture':'shared action',notes:this.queue.map(h=>h.note),anchor:context.anchor,...(size||{}),
    ...(pianoSend?{momentum:this.sendMomentum,strength:hits[0].sendStrength,plannedStrikes:hits[0].strikeCount}:{} )});
   if(hits[0]?.synthPhrase)this.message=`${cue.type} · resonant melody · ${hits.length} notes`;
   if(cue.sourceKind==='media_upload')this.message=`Media upload · ${Math.round(cue.bytes/1000)} kB · type unknown${cue.type==='video'?' · large-media gesture':''}`;
   this.heard=[];this.phraseStart=null;this.lastTyping=-Infinity;return;
  }
  this.phraseStart??=cue.at;this.lastTyping=now;
  const request={...typingRequest(context,cue,o,this.phraseStart),phraseStart:this.phraseStart},current=()=>epoch===this.epoch&&this.active;
  const articulated=result=>{const hits=typingHits(request,result,o);return scene.voice==='piano'?shapeTyping(hits,request,o):hits;};
  this.until=cue.at+request.seconds;
  const receive=result=>{
   if(!current())return;
   try{
    this.queue=articulated(result).map(h=>({...h,pitchFraction:pitchFraction(h.note,request.context.allowed),bytes:cue.bytes})).filter(h=>h.at>=this.now()-.06);
    this.receipt({cue,method:o.method,...result,anchor:context.anchor,startAnchor:request.context.startAnchor,allowed:request.context.allowed});
   }catch(error){this.fail(error);}
  };
  if(o.method==='genie'&&scene.voice==='piano'){
   // These are attack slots, not generated pitches. The original PianoEngine
   // asks its persistent Genie model for a note at the current distance later.
   const slots=articulated({notes:Array(request.count).fill(context.anchor)});
   this.queue=shapeGeniePhrase(slots,scene).map(h=>({...h,modelAtAttack:true,bytes:cue.bytes}));
   if(scene.typingPreview && (scene.typingPreview.speed!==1 || scene.typingPreview.rhythm!=='preset'))
    this.until=Math.max(...this.queue.map(h=>h.at+h.duration))+.25;
   this.receipt({cue,method:'genie',selection:'Original Genie at each attack',notes:[],anchor:context.anchor});
  }else if(o.method==='rules')receive({notes:rulePhrase(request.context,request.count,request.context.tension),inferenceMs:0});
  else void this.generate(o.method,request,{track:this.track,deadline:Date.now()+300,current}).then(receive).catch(error=>{if(current())this.fail(error);});
 }
 enqueueActivity(hits){this.queue.push(...hits);this.queue.sort((a,b)=>a.at-b.at);this.flush(this.now());}
 flush(now){
  if(this.playing||!this.active)return;
  while(this.queue.length&&this.queue[0].at<=now+.015){const hit=this.queue.shift();
   // A hidden/suspended tab cannot release a backlog on return.
   if(now-hit.at>.12)continue;
   const epoch=this.epoch,token=this.flushToken,accept=played=>{
    if(epoch===this.epoch&&played!==null&&played!==false&&hit.kind==='typing'){this.heard.push({note:Number.isInteger(played)?played:hit.note,at:now});this.heard=this.heard.slice(-8);}
   };
   let played;this.playing=true;
   try{played=this.play({...hit,track:this.track});}catch(error){this.playing=false;this.fail(error);return;}
   if(!played?.then){this.playing=false;accept(played);continue;}
   void played.then(accept).catch(error=>{if(epoch===this.epoch)this.fail(error);}).finally(()=>{
    if(token!==this.flushToken)return;this.playing=false;this.flush(this.now());
   });return;
  }
 }
 receipt(value){this.receipts.push(value);if(this.receipts.length>16)this.receipts.shift();}
 fail(error){this.queue=[];this.until=-Infinity;this.message=`Phrase unavailable: ${error.message}`;}
 stop(){this.cancel();this.active=false;this.gate=new WhatsAppCueGate();this.message='Stopped';}
}
