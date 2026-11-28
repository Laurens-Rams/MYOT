import {clearPianoRoom,openPianoRoom} from './piano-stems.js';
import {PianoDiffusion} from './piano-diffusion.js';

// Join AFTER the main Piano compressor: a loud/filtered foreground must not
// reshape the ringtone through shared gain reduction. Keep the ordinary
// distance tone, placement and room; Call filter maximum never enters here.
export class PianoRingtoneBus {
 constructor(audio,index){
  this.audio=audio;this.index=index;this.enabled=true;
  const ctx=audio.context;
  this.input=ctx.createGain();this.filter=ctx.createBiquadFilter();this.filter.type='lowpass';this.filter.Q.value=.25;
  this.pan=ctx.createStereoPanner();this.direct=ctx.createGain();this.room=ctx.createGain();this.roomBus=this.pan;this.wet=this.room;this.reverb=null;
  this.output=ctx.createGain();this.output.connect(audio.stems?.mixes[index].master||audio.master);
  this.input.connect(this.filter);this.filter.connect(this.pan);this.pan.connect(this.direct);this.direct.connect(this.output);
  this.room.connect(this.output);openPianoRoom(ctx,this,audio.impulse);
  this.update(true);
 }
 update(immediate=false){
  const a=this.audio,p=a.params,d=a.tracks[this.index].profile,t=a.currentTime;
  const set=(param,value)=>{if(immediate)param.setValueAtTime(value,t);else param.setTargetAtTime(value,t,.025);};
  set(this.input.gain,p.trackLevels[this.index]*d.levelGain);set(this.filter.frequency,d.cutoffHz);
  set(this.pan.pan,a.outputRouter.enabled?0:p.trackPans[this.index]);
  set(this.direct.gain,d.directGain*(1-p.reverb*.35));set(this.room.gain,d.roomSend*p.reverb*.8);
  if(p.distance_space==='diffuse'){
   this.space??=new PianoDiffusion(a.context,this.pan,this.output);this.space.update(d,immediate);
  }else{this.space?.dispose();this.space=null;}
 }
 resume(){
  if(this.enabled)return;this.enabled=true;clearTimeout(this.clearTail);openPianoRoom(this.audio.context,this,this.audio.impulse);
  this.output.gain.cancelScheduledValues(this.audio.currentTime);this.output.gain.setTargetAtTime(1,this.audio.currentTime,.005);
 }
 stop(duration=.04){
  if(!this.enabled)return;
  this.enabled=false;const at=this.audio.currentTime;
  this.output.gain.cancelScheduledValues(at);this.output.gain.setTargetAtTime(0,at,duration/5);
  clearTimeout(this.clearTail);this.clearTail=setTimeout(()=>clearPianoRoom(this),duration*1000);this.clearTail.unref?.();
 }
}
