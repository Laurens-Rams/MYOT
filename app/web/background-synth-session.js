import {audioPulse} from './audio-pulse.js';
import {instrumentOutput} from './audio-output.js';
import {dubVoice} from './dub-voice.js';
import {stringRoom} from './audio-room.js';
import {synthActivitySettings} from './synth-activity-settings.js';
import {backgroundPlan,loadBackgroundSettings} from './background-synth.js';
import {ensembleHarmony} from './ensemble-harmony.js';

export class BackgroundSynth {
 constructor({router=instrumentOutput,readChord=()=>({}),settings=loadBackgroundSettings,now=()=>performance.now(),pulse=audioPulse,
  makeVoice=dubVoice,makeRoom=stringRoom,channelFactory=()=>new BroadcastChannel('airfield-piano-audio'),report=()=>{},onStatus=()=>{}}={}){
  Object.assign(this,{router,readChord,settings,now,pulse,makeVoice,makeRoom,report,onStatus});this.epoch=0;this.enabled=this.starting=false;this.owner=crypto.randomUUID();
  this.channel=channelFactory();if(this.channel)this.channel.onmessage=({data})=>{if(data?.owner===this.owner)return;if(data?.type==='claim')this.stop();if(data?.type==='query'&&this.enabled)this.channel.postMessage({type:'heartbeat',owner:this.owner});};
 }
 update(state){this.state=state;this.receivedAt=this.now();if(state?.output?.panic)this.stop();else if(this.enabled)this.tick();}
 async start(){
  if(this.enabled||this.starting||!this.settings().enabled||this.state?.output?.panic)return;
  const epoch=++this.epoch;this.starting=true;let ctx;
  try{
   ctx=this.context=this.router.createContext();await Promise.all([ctx.resume(),ctx.audioWorklet.addModule(new URL('./dub-worklet.js',import.meta.url))]);if(epoch!==this.epoch)return;
   const v=this.voice=this.makeVoice(ctx,this.makeRoom(ctx));
   // Match the finished Synth Field path; its own engine supplies the stereo
   // echoes. No additional Dub room, phone texture, motion or native filter.
   v.wet.gain.value=0;v.compressor.threshold.value=-3;v.movementTone.frequency.value=16000;
   if(ctx.createAnalyser){v.meter=ctx.createAnalyser();v.meter.fftSize=256;v.samples=new Float32Array(v.meter.fftSize);v.output.connect(v.meter);}
   this.router.connectBackground(ctx,v.output);await this.router.prepare(ctx);if(epoch!==this.epoch)return;
   if(ctx.state!=='running')throw Error('Press Start sound to resume the background synth.');
   v.node.onprocessorerror=()=>{this.stop();this.report('Background synth stopped. Press Start sound to retry.');};
   this.enabled=true;this.starting=false;this.lastHeartbeat=-Infinity;this.channel?.postMessage({type:'claim',owner:this.owner});this.tick();this.unpulse=this.pulse(()=>this.tick());
  }catch(e){if(epoch===this.epoch){this.stop();this.report(e.message);}}
  finally{if(epoch!==this.epoch&&ctx&&ctx.state!=='closed')void ctx.close().catch(()=>{});}
 }
 tick(){
  if(!this.enabled)return;if(!this.settings().enabled||this.state?.output?.panic){this.stop();return;}
  const ctx=this.context;if(ctx?.state!=='running'){this.stop();this.report('Background synth is paused. Press Start sound to resume.');return;}
  const now=this.now(),at=ctx.currentTime,colour=synthActivitySettings();
  const plan=backgroundPlan(this.state,this.settings(),{harmony:ensembleHarmony.harmony.current,...this.readChord()},{bedBreathing:colour.bedBreathing,bedBreathSeconds:colour.bedBreathSeconds});
  const gate=!!this.state&&!this.state.connection_lost&&now-this.receivedAt<1500;
  this.voice.node.port.postMessage({...plan.message,gate});
  const g=this.voice.output.gain;if(g.cancelAndHoldAtTime)g.cancelAndHoldAtTime(at);else g.cancelScheduledValues(at);
  g.setTargetAtTime(gate?plan.gain:0,at,gate?(plan.phones ? .45 : 1.2):.05);
  // An audio-thread lease also silences the background if the UI stops.
  g.setTargetAtTime(0,at+1,.08);
  if(this.voice.meter&&now-(this.voice.meterAt??-Infinity)>=250){this.voice.meterAt=now;this.voice.meter.getFloatTimeDomainData(this.voice.samples);const peak=this.voice.samples.reduce((m,x)=>Math.max(m,Math.abs(x)),0);this.voice.level=peak>1e-6?Math.round(20*Math.log10(peak)):null;}
  const status={enabled:true,phones:plan.phones,ducked:this.settings().duck&&plan.phones>0,waiting:!gate,level:this.voice.level??null};
  if(JSON.stringify(status)!==JSON.stringify(this.status)){this.status=status;this.onStatus(status);}
  if(now-this.lastHeartbeat>=1000){this.lastHeartbeat=now;this.channel?.postMessage({type:'heartbeat',owner:this.owner});}
 }
 stop(){++this.epoch;this.unpulse?.();this.unpulse=null;this.enabled=this.starting=false;this.voice=null;const ctx=this.context;this.context=null;if(ctx){this.router.disconnect(ctx);void ctx.close().catch(()=>{});}this.status={enabled:false};this.onStatus(this.status);}
 destroy(){this.stop();this.channel?.close();}
}
