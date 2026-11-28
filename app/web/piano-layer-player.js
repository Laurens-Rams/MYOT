import {PianoRolePlayer,roleTrial} from './piano-role-trial.js';
import {phraseContext,typingRequest,typingHits,rulePhrase} from './whatsapp-phrases.js';
import {shapeTyping} from './piano-performance.js';
import {pitchFraction} from './piano-activity-pitch.js';
import {shapeGeniePhrase} from './typing-genie-phrasing.js';

// One bounded scheduler for all audible parts of this phone. Layering appends
// phrases; it never resets Genie or cancels another part just to make an entry.
export class PianoLayerPlayer extends PianoRolePlayer {
 cancel(clear=true,reason){super.cancel(clear,reason);if(clear)this.layers=new Map();}
 prepareCue(cue,now,scene){
  this.layers??=new Map();
  for(const [id,layer] of this.layers)if(layer.end<now)this.layers.delete(id);
  const kind=cue.type,limit=kind==='typing'?(scene?.typingPreview?.rhythm==='answer'?1:3):kind==='send'?4:1;
  const same=[...this.layers.values()].filter(l=>l.kind===kind);
  for(const oldest of same.slice(0,Math.max(0,same.length-limit+1))){
   this.layers.delete(oldest.id);
   // At capacity only the oldest phrase's future attacks retire; its accepted
   // notes finish normally, so rapid cues cannot create a cut or endless stack.
   this.queue=this.queue.filter(h=>h.layerId!==oldest.id);
  }
  const overlap=Math.min(limit-1,same.length);
  this.layers.set(cue.id,{id:cue.id,kind,end:now+2,gain:1/Math.sqrt(1+.65*overlap)});
 }
 queueHits(hits,cue,now){
  const layer=this.layers.get(cue.id);if(!layer)return;
  const accepted=hits.filter(h=>h.at>=now-.06).map((h,i)=>({...h,layerId:cue.id,layerStart:i===0,layered:true,velocity:h.velocity*layer.gain}));
  if(!accepted.length){this.layers.delete(cue.id);return;}
  layer.end=Math.max(...accepted.map(h=>h.at+h.duration+(h.release||0)));
  super.queueHits(accepted);
 }
 enqueueBackground(hits){
  this.queue.push(...hits.map(h=>({...h,track:this.track,layered:true})));
  this.queue.sort((a,b)=>a.at-b.at);this.flush(this.now());
 }
 accept(cue,scene,o,now){
  if(roleTrial(o)||cue.type!=='typing'){super.accept(cue,scene,o,now);return;}
  this.prepareCue(cue,now,scene);
  if(now-this.lastTyping>3){this.heard=[];this.phraseStart=null;}
  this.phraseStart??=cue.at;this.lastTyping=now;
  const context=phraseContext(scene,cue,this.heard.map(h=>h.note));
  const request={...typingRequest(context,cue,o,this.phraseStart),phraseStart:this.phraseStart};
  const epoch=this.epoch,current=()=>this.active&&this.epoch===epoch&&this.layers.has(cue.id);
  const receive=result=>{
   if(!current())return;
   const hits=shapeTyping(typingHits(request,result,o),request,o).map(h=>({...h,bytes:cue.bytes,
    ...(o.method==='genie'?{modelAtAttack:true}:{pitchFraction:pitchFraction(h.note,request.context.allowed)})}));
   const phrase=o.method==='genie'?shapeGeniePhrase(hits,scene):hits;
   this.queueHits(phrase,cue,this.now());
   this.receipt({cue,method:o.method,layered:true,plannedNotes:phrase.length});
  };
  this.message='Typing · overlapping phrases';
  if(o.method==='genie')receive({notes:Array(request.count).fill(context.anchor)});
  else if(o.method==='rules')receive({notes:rulePhrase(request.context,request.count,request.context.tension)});
  else void this.generate(o.method,request,{track:this.track,deadline:Date.now()+300,current}).then(receive).catch(e=>{if(current())this.message=`Phrase unavailable: ${e.message}`;});
 }
}
