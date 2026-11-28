import {NeutralAppLevels} from './neutral-app-levels.js';
import {loadNeutralApps} from './neutral-app-textures.js';
import {FieldChimes,NeutralPacketTone,playFieldChime} from './neutral-field-audio.js';
import {NeutralPacketGlass} from './neutral-packet-glass.js';
import {kineticInputs} from './kinetic/model.js';
import {NeutralKinetic} from './neutral-kinetic.js';
import {musicFor} from './harmonic-structure.js';
import {trafficPlaying} from './traffic-playing.js';
import {instrumentOutput} from './audio-output.js';
import {audioPulse} from './audio-pulse.js';
import {interactionInputs} from './interaction-runtime.js';
import {MovementEnvelope,PianoMovement,movementReading} from './movement-expression.js';

import {loadNeutralSettings} from './neutral-sound.js';
import {NeutralVoice,loadNeutralSample,neutralRoom} from './neutral-audio.js';

export class InteractionAudio{
 constructor({api,makeKinetic=(...args)=>new NeutralKinetic(...args),readBurst=()=>null,readMotion=()=>[],router=instrumentOutput.scoped('neutral'),report=()=>{},now=()=>performance.now(),
  pulse=audioPulse,settings=loadNeutralSettings,loadSample=loadNeutralSample,makeRoom=neutralRoom,createVoice=(...args)=>new NeutralVoice(...args),channelFactory=()=>new BroadcastChannel('airfield-piano-audio')}){
  Object.assign(this,{api,makeKinetic,readBurst,readMotion,router,report,now,pulse,settings,loadSample,makeRoom,createVoice});this.expressions=new Map();this.distortions=new Map();this.appLevels=new NeutralAppLevels();this.epoch=0;this.enabled=false;this.chimes=new FieldChimes();
  this.onLinkedInSite=({detail})=>{
   if(!this.enabled||this.cueOnly||this.context?.state!=='running'||!detail)return;
   const input=interactionInputs(this.neutralState,this.now(),this.receivedAt).find(i=>i.track===detail.track&&i.id===detail.phone);
   if(!input?.ready||input.instrument!=='neutral')return;
   const voice=this.outputs[input.track-1];
   if(!voice.siteRouted){
    this.router.connectPhone(this.context,voice.siteOutput,input.track,{traffic:false,texture:false});
    voice.siteRouted=true;
   }
   // Stagger simultaneous site arrivals within a short accent.
   const count=Math.max(1,Math.min(5,detail.sites?.length??1));
   for(let i=0;i<count;i++)voice.playSite(i*.105);
  };
  globalThis.addEventListener?.('airfield-linkedin-site',this.onLinkedInSite);
  this.owner=crypto.randomUUID();this.channel=channelFactory();
  if(this.channel)this.channel.onmessage=({data})=>{if(data?.owner===this.owner)return;if(data?.type==='claim')this.stop();if(data?.type==='query'&&this.enabled)this.channel.postMessage({type:'heartbeat',owner:this.owner});};
 }
 update(state,{neutralState=state,fieldState=state}={}){
  this.neutralState=neutralState;this.state=state;this.receivedAt=this.now();
  const changes=this.chimes.update(fieldState,this.receivedAt);
  if(!this.enabled)return;
  const live=!!this.chimes.members,at=this.context.currentTime;
  if(live!==this.fieldLive){this.fieldLive=live;this.fieldOutput.gain.setTargetAtTime(live?1:0,at,.01);}
  for(const voice of this.outputs||[]){
   if(!voice.fieldOutput)continue;
   const muted=fieldState.devices?.some(d=>d.track===voice.track-1&&d.muted)||
    fieldState.graph?.graph?.nodes?.find(n=>n.id==='track-'+voice.track)?.params?.muted;
   const open=live&&!muted;
   if(open!==voice.fieldLive){voice.fieldLive=open;voice.fieldOutput.gain.setTargetAtTime(open?1:0,at,.01);}
  }
  this.tick();
  if(this.enabled&&this.context.state==='running'&&changes.length){
   const volume=this.settings().volume/Math.sqrt(changes.length);
   changes.forEach(({track,joined},i)=>{
    const voice=this.outputs?.[track-1];
    if(fieldState.graph?.graph?.nodes?.find(n=>n.id==='track-'+track)?.params?.muted||!volume)return;
    if(voice&&!voice.fieldOutput){
     voice.fieldOutput=this.context.createGain();
     this.router.connectPhone(this.context,voice.fieldOutput,track,{traffic:false,texture:false,transition:false});
    }
    playFieldChime(this.context,voice?.fieldOutput??this.fieldOutput,joined,musicFor(fieldState,track??1).root,volume,i*.065);
   });
  }
 }
 async start(){
  const distanceLed=this.state?.graph?.graph?.studio?.interaction_mode==='distance-led';
  if(this.enabled||this.starting||!distanceLed&&this.state?.source?.mode!=='wifi')return;
  this.cueOnly=!distanceLed;
  const epoch=++this.epoch;this.starting=true;const ctx=this.context=this.router.createContext();
  try{
   this.fieldOutput=ctx.createGain();
   this.router.connectBackground(ctx,this.fieldOutput);
   const [,,sample]=await Promise.all([ctx.resume(),this.router.prepare(ctx),distanceLed?this.loadSample(ctx):null]);
   if(epoch!==this.epoch)return;
   if(distanceLed){
    const room=this.makeRoom(ctx);
    this.outputs=Array.from({length:5},(_,i)=>{
     const voice=this.createVoice(ctx,sample,room,i+1);
     this.router.connectPhone(ctx,voice.output,i+1,{traffic:false});
     voice.packetTone=new NeutralPacketTone(ctx,voice.output,{seed:27+i*107});
     voice.packetGlass=new NeutralPacketGlass(ctx,voice.output);
     return voice;
    });
    if(this.api){
     const kinetic=this.kinetic=this.makeKinetic(ctx,this.outputs,{api:this.api,now:this.now});
     try{await kinetic.start();}
     catch(error){kinetic.stop();if(this.kinetic===kinetic)this.kinetic=null;this.report('Neutral Kinetic could not load: '+error.message);}
     if(epoch!==this.epoch)return;
    }
   }
   if(ctx.state!=='running')throw Error('Audio is paused. Press Start sound to resume the neutral instrument.');
   this.enabled=true;this.starting=false;this.lastHeartbeat=-Infinity;this.channel?.postMessage({type:'claim',owner:this.owner});this.tick();this.stopPulse=this.pulse(()=>this.tick());
  }catch(error){if(epoch===this.epoch){this.stop();this.report(error.message);}}
  finally{if(epoch!==this.epoch&&ctx.state!=='closed')void ctx.close().catch(()=>{});}
 }
 tick(){
  if(!this.enabled)return;
  const now=this.now(),inputs=interactionInputs(this.state,now,this.receivedAt),ctx=this.context;
  if(!ctx||ctx.state!=='running'){this.stop();this.report('Neutral instrument is paused. Press Start sound to resume.');return;}
  if(now-this.lastHeartbeat>=1000){this.lastHeartbeat=now;this.channel?.postMessage({type:'heartbeat',owner:this.owner});}
  if(this.cueOnly)return;
  const neutralInputs=interactionInputs(this.neutralState,now,this.receivedAt);
  const enabled=this.state?.graph?.graph?.studio?.interaction_mode==='distance-led';
  const frames=this.readMotion(now),settings=this.settings(),appSettings=loadNeutralApps(),studio=this.neutralState?.graph?.graph?.studio||{};
  this.kinetic?.update(this.state,this.receivedAt,settings);
  const packetInputs=enabled&&settings.mode!=='tone'
   ?kineticInputs(this.neutralState,now,this.receivedAt,'neutral').filter(i=>i.ready):[];
  const active=neutralInputs.filter(x=>enabled&&x.ready&&x.instrument==='neutral').length;
  const normalise=this.router.enabled?1:1/Math.sqrt(Math.max(1,active));
  for(let track=1;track<=5;track++){
   const input=inputs.find(x=>x.track===track),voice=this.outputs[track-1];
   const neutralInput=neutralInputs.find(x=>x.track===track);
   voice.update({input:enabled?neutralInput:null,now,receivedAt:this.receivedAt,settings:{...settings,volume:this.appLevels.value(track,this.state,this.neutralState,settings.volume,appSettings,now)},normalise,music:{...studio.shared,...studio.overrides?.[track-1]}});
   const candidate=packetInputs.find(i=>i.track===track);
   const toneReady=enabled&&settings.mode!=='tone'&&neutralInput?.instrument==='neutral'&&
    (neutralInput.ready||candidate&&this.chimes.members?.has(candidate.id));
   const burst=toneReady?this.readBurst(track,now/1000):null;
   const music=musicFor(this.neutralState,track);
   const frame=frames.find(f=>f.track===track),lateral=!!frame&&frame.id===neutralInput?.id&&frame.connected&&frame.fresh&&now<frame.deadline&&
    (!neutralInput.radioIdentity||frame.identity===neutralInput.radioIdentity||frame.simulation);
   voice.packetTone.update({
    identity:toneReady?neutralInput.identity:null,now,expires:this.receivedAt+750,music,level:settings.packetLevel,brightness:settings.brightness,
    grainAmount:settings.grainAmount,packetResponse:settings.packetResponse,
    closeness:neutralInput?.ready?neutralInput.closeness:null,balance:lateral?frame.balance:.5,pitchSpan:settings.pitchSpan,
    burst:burst&&burst.phone===neutralInput?.id?burst:null
   });
   voice.packetGlass.update({identity:toneReady?neutralInput.identity:null,now,expires:this.receivedAt+750,
    music,closeness:neutralInput?.ready?neutralInput.closeness:null,level:settings.glassAccentLevel,
    burst:burst&&burst.phone===neutralInput?.id?burst:null});
   this.router.setTraffic?.(track,input?.burst||0,enabled&&!(trafficPlaying(this.state)&&['piano','drums','beat'].includes(input?.instrument)));
   const reading=movementReading(this.state,frames.find(f=>f.track===track),now,this.receivedAt);
   const expression=this.expressions.get(track)||new MovementEnvelope();this.expressions.set(track,expression);
   const gate=this.distortions.get(track)||new PianoMovement();this.distortions.set(track,gate);
   const distortion=gate.update(reading,now);
   this.router.setDistortion?.(track,trafficPlaying(this.state)&&input?.ready&&input.instrument==='piano'?distortion:0);
   const energy=expression.update(reading,now,.35);
   this.router.setMovement?.(track,input?.ready&&!['piano','drums','beat','direct','dub','none'].includes(input.instrument)?energy:0);
  }
 }
 stop(){
  ++this.epoch;this.enabled=this.starting=false;this.stopPulse?.();this.stopPulse=null;this.expressions.clear();this.distortions.clear();this.appLevels.clear();
  for(let i=1;i<=5;i++){this.router.setTraffic?.(i,0,false);this.router.setMovement?.(i,0);this.router.setDistortion?.(i,0);}
  this.kinetic?.stop();this.kinetic=null;
  this.outputs=null;this.fieldOutput=null;this.fieldLive=null;
  const ctx=this.context;this.context=null;if(ctx){this.router.disconnect(ctx);void ctx.close().catch(()=>{});}
 }
 destroy(){globalThis.removeEventListener?.('airfield-linkedin-site',this.onLinkedInSite);this.stop();this.channel?.close();}
}
