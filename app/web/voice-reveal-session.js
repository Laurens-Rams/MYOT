import {instrumentOutput} from './audio-output.js';
import {fromBase64} from './string-audio.js';
import {audioPulse} from './audio-pulse.js';
import {stringRoom} from './audio-room.js';
import {voiceEffects} from './voice-effects-settings.js';
import {revealPlan,limitReveal,voiceAnchor} from './voice-reveal-plan.js';

export const VOICE_RELEASE_SECONDS=.02;
// App voices bypass the instrument fade, so replacing one needs its own short
// output release. The new app/instrument can start while this edge finishes.
export function releaseVoiceGain(context,output){
 const gain=output?.gain;
 if(context?.state!=='running'||!gain?.linearRampToValueAtTime)return 0;
 const at=context.currentTime;
 if(gain.cancelAndHoldAtTime)gain.cancelAndHoldAtTime(at);
 else{const value=gain.value;gain.cancelScheduledValues(at);gain.setValueAtTime(value,at);}
 gain.linearRampToValueAtTime(0,at+VOICE_RELEASE_SECONDS);
 return VOICE_RELEASE_SECONDS;
}

export class VoiceRevealSession {
 constructor({api,clock=()=>null,onStatus=()=>{},router=instrumentOutput,appOutput=null,now=()=>performance.now()/1000,
  onPitchTake=()=>{},defer=(...args)=>setTimeout(...args),cancelDeferred=id=>clearTimeout(id),createNode=ctx=>new AudioWorkletNode(ctx,'voice-reveal',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1]})}){
  Object.assign(this,{api,clock,onStatus,router,appOutput,now,createNode,onPitchTake,defer,cancelDeferred});this.epoch=0;this.enabled=false;this.starting=false;this.owner=crypto.randomUUID();this.retiring=new Set();
  this.channel=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('airfield-piano-audio');
  if(this.channel)this.channel.onmessage=({data})=>{if(data?.owner!==this.owner&&data?.type==='claim')this.stop();};
 }
 update(state){
  this.state=state;this.received=this.now();
  if((this.enabled||this.starting||this.retiring.size)&&!this.allowed())this.stop();
  const pitch=state?.graph?.graph?.studio?.traffic_kit?.intro_reveal_pitch??0;
  // Polling the unchanged saved value must not undo a slider drag in progress.
  if(pitch!==this.savedPitch){this.savedPitch=pitch;this.setPitch(pitch);}
  const effects=voiceEffects(state?.graph?.graph?.studio?.traffic_kit),changed={};
  for(const [key,value] of Object.entries(effects))if(value!==this.savedEffects?.[key])changed[key]=value;
  this.savedEffects=effects;if(Object.keys(changed).length)this.setEffects(changed);
 }
 setEffects(values){
  this.liveEffects=voiceEffects({...this.liveEffects,...values});
  if(this.enabled)this.node?.port.postMessage({effects:this.liveEffects});
 }
 setPitch(value){
  if(!Number.isFinite(value))return;
  this.livePitch=Math.max(-12,Math.min(12,value+(this.pitchOffset||0)));
  if(this.enabled)this.node?.port.postMessage({pitch:this.livePitch});
 }
 allowed(){
  const state=this.state,node=state?.graph?.graph?.nodes.find(n=>n.id===`track-${this.track}`);
  return state&&!state.output?.panic&&!state.connection_lost&&state.graph?.session===this.session&&
   (this.appSample||state.graph.graph.studio.traffic_kit?.intro_layer_engine==='string')&&this.now()-this.received<.9&&
   !node?.params.muted&&!state.devices?.some(d=>d.track===this.track-1&&d.muted);
 }
 async play(track,{repeat=false,recordPitch=false,sample=null,quickSeconds=null,journeySpeed=1,maxSeconds=null,fadeInSeconds=0,pitchOffset=0}={}){
  if(!Number.isInteger(track)||track<1||track>5)throw Error('Choose a phone from 1 to 5.');
  this.stop({release:true});this.pitchOffset=sample&&!recordPitch&&Number.isFinite(pitchOffset)?Math.max(0,Math.min(12,pitchOffset)):0;this.appSample=sample;this.repeat=repeat&&!recordPitch;this.recording=recordPitch;this.pitchPoints=[];this.track=track;this.session=this.state?.graph?.session;
  if(!this.allowed()){this.recording=false;this.repeat=false;throw Error('The voice is muted or Mind Your Own Traffic is disconnected.');}
  const epoch=++this.epoch,p={...this.state.graph.graph.studio.traffic_kit};
  this.arrangement=sample?null:p.intro_voice_style;
  if(quickSeconds!==null){p.intro_quick_seconds=quickSeconds;p.intro_pitch_auto=false;}
  // App journeys keep the saved sound design. Pace changes repeat timing and
  // pitch-gesture timing, not the recording or any instrument clock.
  const pace=sample&&quickSeconds===null&&Number.isFinite(journeySpeed)?Math.max(1,Math.min(2,journeySpeed)):1;
  const pitchTake=(!recordPitch&&p.intro_pitch_auto?p.intro_pitch_take||[]:[]).map(([at,pitch])=>[at/pace,Math.max(-12,Math.min(12,pitch+this.pitchOffset))]);
  this.livePitch=pitchTake.length?pitchTake[0][1]:Math.max(-12,Math.min(12,(p.intro_reveal_pitch??0)+this.pitchOffset));this.liveEffects=voiceEffects(p);
  const ctx=this.context=this.appOutput?.open()??this.router.createContext();this.starting=true;this.publish({phase:'loading',message:sample?'Preparing app voice…':'Loading the String recording…'});
  try{
   const ready=this.appOutput?this.appOutput.prepare(ctx):Promise.all([ctx.resume(),ctx.audioWorklet.addModule(new URL('./voice-reveal-worklet.js',import.meta.url))]);
   const [saved]=await Promise.all([sample??Promise.reject(new Error('Choose an app voice sample before playback.')),ready]);
   if(epoch!==this.epoch)return;
   const buffer=await (this.appOutput?this.appOutput.decode(ctx,saved):ctx.decodeAudioData(fromBase64(saved.audio).buffer));
   if(epoch!==this.epoch)return;
   const node=this.node=this.createNode(ctx),high=ctx.createBiquadFilter(),low=this.low=ctx.createBiquadFilter();
   const dry=ctx.createGain(),wet=ctx.createGain(),room=ctx.createConvolver(),compressor=ctx.createDynamicsCompressor(),output=this.output=ctx.createGain();
   high.type='highpass';high.frequency.value=100;low.type='lowpass';low.frequency.value=1800;low.Q.value=.5;
   dry.gain.value=.92;wet.gain.value=p.intro_reveal_space??.18;room.buffer=this.appOutput?.room??stringRoom(ctx);
   Object.entries({threshold:-12,knee:12,ratio:3,attack:.006,release:.15}).forEach(([k,v])=>compressor[k].value=v);
   node.connect(high);high.connect(low);low.connect(dry);dry.connect(compressor);low.connect(room);room.connect(wet);wet.connect(compressor);compressor.connect(output);
   output.gain.value=.55*(p.intro_gain??.55);
   const transition=this.transition=ctx.createGain();transition.gain.value=fadeInSeconds>0?0:1;output.connect(transition);
   if(this.appOutput)this.appOutput.connect(ctx,transition,track);
   else{this.router.connectPhone(ctx,transition,track,{traffic:false,transition:false});await this.router.prepare(ctx);}
   if(epoch!==this.epoch)return;
   if(!this.allowed())throw Error('The voice was stopped before playback.');
   if(ctx.state!=='running')throw Error('Press Play voice now again to allow audio.');
   const clock=this.clock(track),now=this.now(),delay=sample?.015:.08,bpm=(clock?.bpm||this.state.graph.graph.studio.shared.bpm)*pace;
   const origin=Number.isFinite(clock?.origin)?clock.origin-now-delay:0;
   this.plan=limitReveal(revealPlan(buffer.duration,bpm,origin,{...p,intro_reveal_pitch:this.livePitch}),maxSeconds);
   const mono=new Float32Array(buffer.getChannelData(0)),anchor=voiceAnchor(mono,buffer.sampleRate||ctx.sampleRate,this.plan.fragment);
   this.end=this.plan.end;this.startedAt=ctx.currentTime+delay;this.sampleName=saved.name;
   this.fadeDeadline=null;this.fadeEnvelope={from:fadeInSeconds>0?0:1,to:1,start:this.startedAt,duration:Math.max(0,fadeInSeconds)};
   if(fadeInSeconds>0){transition.gain.setValueAtTime(0,ctx.currentTime);transition.gain.setValueAtTime(0,this.startedAt);transition.gain.linearRampToValueAtTime(1,this.startedAt+fadeInSeconds);}
   // Include the room tail inside an explicit app-voice length limit.
   this.limitFadeStart=null;
   if(this.plan.maximum){const end=this.startedAt+this.plan.end;this.limitFadeStart=Math.max(this.startedAt+fadeInSeconds,end-.16);transition.gain.setValueAtTime(1,this.limitFadeStart);transition.gain.linearRampToValueAtTime(0,end);}
   node.port.onmessage=({data})=>{
    if(epoch!==this.epoch)return;
    if(data.pitchPoint){this.pitchPoints.push(data.pitchPoint);return;}
    if(data.phase==='finished')this.finishPitchTake();
    if(Number.isFinite(data.loopAt))this.plan.loopAt=data.loopAt;
    if(Number.isFinite(data.seconds))this.end=data.seconds;
    this.publish({...data,recording:!!this.recording,sample:saved.name,bpm});
   };
   node.onprocessorerror=()=>{if(epoch===this.epoch){this.stop();this.publish({phase:'error',message:'Voice audio stopped. Press Play voice now to retry.'});}};
   node.port.postMessage({sample:mono,anchor,pitchTake,recordPitch,effects:this.liveEffects,plan:this.plan,startAt:this.startedAt,leaseMs:500},[mono.buffer]);
   this.enabled=true;this.starting=false;this.channel?.postMessage({type:'claim',owner:this.owner});
   this.stopPulse=audioPulse(()=>this.tick());this.tick();
  }catch(error){if(epoch===this.epoch){this.stop();this.publish({phase:'error',message:error.message});throw error;}}
  finally{if(!this.appOutput&&epoch!==this.epoch&&ctx.state!=='closed')void ctx.close().catch(()=>{});}
 }
 fadeOut(seconds=.15){
  if(!this.enabled||!this.context||!this.transition){this.stop();return;}
  if(this.fadeDeadline!==null)return;
  const now=this.context.currentTime,e=this.fadeEnvelope;
  let value=e?e.from+(e.to-e.from)*Math.max(0,Math.min(1,(now-e.start)/Math.max(.001,e.duration))):1;
  if(this.plan?.maximum)value*=Math.max(0,Math.min(1,(this.startedAt+this.plan.end-now)/Math.max(.001,this.startedAt+this.plan.end-(this.limitFadeStart??this.startedAt+this.plan.end-.16))));
  const gain=this.transition.gain;gain.cancelScheduledValues(now);gain.setValueAtTime(value,now);gain.linearRampToValueAtTime(0,now+seconds);
  this.fadeEnvelope={from:value,to:0,start:now,duration:seconds};this.fadeDeadline=now+seconds;
 }
 tick(){
  if(!this.enabled)return;
  if(this.fadeDeadline!==null&&this.context.currentTime>=this.fadeDeadline){this.stop();return;}
  if(!this.allowed()){this.stop();return;}
  const age=this.context.currentTime-this.startedAt;
  if(age>this.end+.4){
   const track=this.track,repeat=this.repeat;this.stop();
   if(repeat)void this.play(track,{repeat:true}).catch(()=>{});
   return;
  }
  this.node.port.postMessage({leaseMs:500});
  const clear=this.plan.style==='quick'?1:Math.min(1,Math.max(0,age/this.plan.clearAt));
  this.low.frequency.setTargetAtTime(1800+8200*clear*clear,this.context.currentTime,.04);
 }
 drumDrop(){
  if(this.arrangement!=='dj'||(!this.starting&&!this.enabled))return null;
  return {id:this.epoch,at:this.starting?Infinity:this.now()+this.plan.loopAt-(this.context.currentTime-this.startedAt)};
 }
 finishPitchTake(){
  if(this.recording&&this.pitchPoints?.length)this.onPitchTake(this.pitchPoints.map(p=>[...p]));
  this.recording=false;
 }
 stop({release=false}={}){
  this.finishPitchTake();
  const playing=this.enabled;
  ++this.epoch;this.repeat=false;this.stopPulse?.();this.stopPulse=null;this.enabled=false;this.starting=false;
  if(!release)for(const finish of [...this.retiring])finish();
  const ctx=this.context,node=this.node,output=this.output,transition=this.transition;this.context=this.node=this.output=this.transition=this.low=null;this.fadeDeadline=null;this.fadeEnvelope=null;
  let timer,closed=false;
  const finish=()=>{if(closed)return;closed=true;this.cancelDeferred(timer);this.retiring.delete(finish);
   if(this.appOutput){node?.port.postMessage({dispose:true});node?.disconnect();transition?.disconnect();}
   else{node?.port.postMessage({stop:true});if(ctx){this.router.disconnect(ctx);void ctx.close().catch(()=>{});}}};
  const seconds=release&&playing?releaseVoiceGain(ctx,output):0;
  if(seconds){this.retiring.add(finish);timer=this.defer(finish,seconds*1000+5);}
  else finish();
  this.publish({phase:'ready',message:this.appSample?'App voice ready':'Ready · String recording → searching → clear → in time'});
 }
 publish(data){this.onStatus({enabled:this.enabled,starting:this.starting,repeat:!!this.repeat,recording:!!this.recording,track:this.track,...data});}
 destroy(){this.stop();this.channel?.close();}
}
