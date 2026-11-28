import {soundTailActive} from './sound-transitions.js';
import {SynthActivitySession} from './synth-activity-session.js';
import {spotifyInput} from './spotify-input.js';
import {spotifySynthInput,SpotifySynthGesture,spotifySynthBed,spotifySynthSettings} from './spotify-synth.js';
import {SpotifySynthPlayer} from './spotify-synth-player.js';
import {synthActivitySettings} from './synth-activity-settings.js';
import {PacketNotes} from './packet-notes.js';
import {packetSettings} from './packet-note-settings.js';
import {DetailPositions,detailControl,movingDetails} from './moving-details.js';
import {audioPulse} from './audio-pulse.js';
import {instrumentOutput} from './audio-output.js';
import {DubGesture,dubInputs,DUB_SOUND} from './dub-instrument.js';
import {DistancePulse} from './distance-playing.js';
import {DubMovementPulse} from './distance-movement.js';
import {movementReading} from './movement-expression.js';
import {SynthFieldGesture} from './synth-field-gesture.js';
import {fieldPacketPitch} from './synth-field-packets.js';
import {BowedReedGesture} from './bowed-reed-gesture.js';
import {BowedGesture} from './bowed-gesture.js';
import {loadBowedSamples} from './bowed-samples.js';
import {ReedGesture} from './reed-gesture.js';
import {stringRoom} from './audio-room.js';
import {HARMONIC_VOICES,HarmonicGesture,sharedHarmony,musicFor,chordAt,melodyAt} from './harmonic-structure.js';
import {trafficForInput} from './traffic-playing.js';
import {simulatedTracks} from './movement-simulation.js';

import {dubVoice,resetDubVoice} from './dub-voice.js';
export {dubVoice} from './dub-voice.js';
export class DubSession {
 constructor({api,readMotion,readSpatialMotion=readMotion,readTraffic=()=>null,readSharedChord=()=>[],onStatus=()=>{},now=()=>performance.now(),router=instrumentOutput,spotifyEngineFactory}){
  this.detailPositions=new DetailPositions();
  Object.assign(this,{api,readMotion,readSpatialMotion,readTraffic,readSharedChord,onStatus,now,router});this.enabled=false;this.starting=false;this.epoch=0;this.voices=[];this.owner=crypto.randomUUID();
  this.previewListener=event=>{this.previewParams=event.detail;if(this.enabled)this.tick();};globalThis.addEventListener?.('airfield-synth-preview',this.previewListener);
  this.activity=new SynthActivitySession(this);
  this.spotifyPlayer=new SpotifySynthPlayer({context:()=>this.context,engineFactory:spotifyEngineFactory,
   send:(track,message)=>this.voices[track-1]?.node.port.postMessage(message),onNote:hit=>{
    const voice=this.voices[hit.track-1];if(!voice||!this.enabled)return;
    voice.lastBurst=this.now();voice.notes=hit.chordNotes||[hit.note];
    this.activity.circleNotes.note('synth',hit,this.state,{service:'spotify',part:hit.kind,phrase:hit.layer,
     trigger:hit.kind==='burst'?'group':'cue',progress:voice.spotifyGesture?.build??0});
   }});
  this.channel=new BroadcastChannel('airfield-piano-audio');
  this.channel.onmessage=({data})=>{if(data?.owner===this.owner)return;if(data?.type==='claim')this.stop();if(data?.type==='query'&&this.enabled)this.channel.postMessage({type:'heartbeat',owner:this.owner});};
 }
 update(state){this.state=state;this.receivedAt=this.now();this.params=state.graph?.graph?.nodes.find(n=>n.id==='dub')?.params||{};if(this.enabled)this.tick();else this.status();}
 async warm(){
  // Prepare once while sound starts. Handovers keep the stream open and idle.
  let ctx=this.context;
  if(!ctx||ctx.state==='closed'){
   ctx=this.context=this.router.createContext();this.voices=[];
   this.outputLoading=(async()=>{
    await Promise.all([ctx.resume(),ctx.audioWorklet.addModule(new URL('./dub-worklet.js',import.meta.url))]);
    if(this.context!==ctx)return;
    const room=stringRoom(ctx);
    for(let i=0;i<5;i++){
     if(this.context!==ctx)return;
     const voice=dubVoice(ctx,room);this.router.connectPhone(ctx,voice.output,i+1);
     voice.node.port.onmessage=({data})=>{voice.level=data.level;voice.peak=data.peak||0;voice.roughness=data.roughness||0;};
     voice.node.onprocessorerror=()=>{if(this.context===ctx){this.stop();this.publish('Dub memory audio stopped. Press Start sound to retry.','error');}};
     voice.node.port.postMessage({idle:true});this.voices.push(voice);
     await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(this.context!==ctx)return;
    await this.router.prepare(ctx);
   })();
  }
  try{await this.outputLoading;return this.context===ctx?ctx:null;}
  catch(error){if(this.context===ctx)this.stop();throw error;}
 }
 async start(){
  if(this.enabled||this.starting)return;
  const epoch=++this.epoch;this.starting=true;this.publish('Loading Dub memory…');
  try{
   const ctx=await this.warm();if(!ctx||epoch!==this.epoch)return;
   if(this.state?.graph?.graph?.studio?.assignments.includes('bows'))await this.ensureBows();
   if(epoch!==this.epoch)return;
   if(ctx.state!=='running')throw Error('Press Start sound to resume Dub memory.');
   for(const voice of this.voices)voice.node.port.postMessage({idle:false});
   this.starting=false;this.enabled=true;this.channel.postMessage({type:'claim',owner:this.owner});
   this.tick();this.stopPulse=audioPulse(()=>this.tick());this.publish('Dub memory ready');
  }catch(e){if(epoch===this.epoch){this.stop();this.publish(e.message,'error');}}
 }
 setBackgroundFader(amount){
  this.manualBedAmount=Number.isFinite(amount)?Math.max(0,Math.min(1,amount)):0;
  if(this.enabled)this.tick();
  return this.manualBedAmount;
 }
 async ensureBows(){
  const ctx=this.context,epoch=this.epoch;
  if(!ctx)return;
  if(this.bowContext===ctx)return this.bowLoading;
  this.bowContext=ctx;this.bowsReady=false;
  this.bowLoading=loadBowedSamples(ctx).then(bank=>{
   if(epoch!==this.epoch||this.context!==ctx)return;
   for(const voice of this.voices)voice.node.port.postMessage({bowSamples:bank});
   this.bowsReady=true;
  }).catch(error=>{if(epoch===this.epoch){this.bowContext=null;this.bowError=error.message;this.publish(error.message,'error');}throw error;});
  return this.bowLoading;
 }
 tick(){
  if(!this.enabled)return;
  const now=this.now(),motion=this.readMotion(now),inputs=dubInputs(this.state,motion,this.params,now,this.receivedAt),frames=inputs.filter(f=>f.ready||f.soft);
  this.voices.forEach((voice,i)=>{
   const frame=frames.find(f=>f.track===i+1),instrument=frame?.instrument||voice.control?.instrument||'dub';
   const saved=this.state.graph.graph.nodes.find(n=>n.id===instrument)?.params||this.params;
   const params=instrument==='synth'?{...saved,...this.previewParams}:saved;
   const control=voice.gesture.observe(frame,now,(params.continuity_s??2)*1000);
   const detail=detailControl(this.router.settings,instrument,this.detailPositions.read(i+1,this.readSpatialMotion(now),now));
   if(control.valid&&soundTailActive(this.state,i+1)){
    // Keep the established bed and ringing voices; changing Spotify to the
    // new app's mode would reset the processor before the route fade.
    if(voice.fieldBase)voice.node.port.postMessage({...voice.fieldBase,trigger:false,onset:false,reset:false,leaseMs:250});
    return;
   }
   const spotify=spotifyInput(this.state,i+1,now,this.receivedAt);
   const actions=instrument==='synth'&&!spotify.selected&&synthActivitySettings().enabled;
   const synthMode=instrument==='synth'&&spotify.selected?'spotify':actions?'whatsapp':'ordinary';
   if(synthMode!=='spotify')this.spotifyPlayer.sync(i+1,null,false);
   if(voice.synthMode!==synthMode){voice.synthMode=synthMode;voice.activityMode=actions;voice.node.port.postMessage({reset:true,gate:false});voice.fieldGesture=null;voice.scrubKey=null;voice.spotifyGesture=null;}
   voice.activityBase=null;voice.fieldBase=null;
   const field=instrument==='synth'&&(spotify.selected||actions||packetSettings('synth').enabled||params.voice_mode!=='earlier'),reed=instrument==='reeds',bow=instrument==='bows';
   if(bow&&!this.bowsReady&&!this.bowError)void this.ensureBows().catch(()=>{});
   if(!field)voice.scrubKey=null;
   const tonePosition=control.distanceLed?.5:(control.position??.5);
   voice.movementTone.frequency.setTargetAtTime(field||reed||bow?16000:1200*Math.pow(11000/1200,tonePosition),this.context.currentTime,.035);
   voice.pan.pan.setTargetAtTime(this.router.enabled||control.distanceLed||movingDetails(this.router.settings,instrument)?0:((control.pitchPosition??.5)*2-1)*.8,this.context.currentTime,.035);
   voice.control=control;
   const outputGain=control.valid?(params.volume??.65)*.8*(.65+.35*tonePosition)/(this.router.enabled?1:Math.sqrt(Math.max(1,frames.length))):0;
   if(!bow)voice.output.gain.setTargetAtTime(outputGain,this.context.currentTime,.015);
   const studio=this.state.graph.graph.studio,bpm=instrument==='dub'&&params.phrase_mode==='legacy'?(params.bpm??124):(studio?.overrides?.[i]?.bpm??studio?.shared?.bpm??params.bpm??124);
   voice.wet?.gain.setTargetAtTime(field||reed||bow?0:DUB_SOUND.space*.85,this.context.currentTime,.02);
   voice.compressor?.threshold.setTargetAtTime(field||reed||bow?-3:-12,this.context.currentTime,.02);
   // Spotify uses Laurens' existing Bowed strings packet mapping unchanged.
   const packet=packetSettings(instrument),packetMode=(bow||field)&&packet.enabled&&!actions&&(!spotify.selected||bow);
   if((voice.packetMode??false)!==packetMode||packetMode&&voice.packetInstrument!==instrument){voice.packetMode=packetMode;voice.packetInstrument=instrument;voice.packetNotes=new PacketNotes(instrument,i+1,now/1000);voice.node.port.postMessage({reset:true,gate:false});voice.bowedGesture=null;voice.fieldGesture=null;voice.scrubKey=null;}
   if(packetMode&&bow){
    const ready=control.valid&&control.gate&&!control.bridging&&(!bow||this.bowsReady);
    const sample=ready?trafficForInput(this.readTraffic(i+1,now/1000),simulatedTracks(this.state,HARMONIC_VOICES).has(i+1)):null;
    const hits=(voice.packetNotes??=new PacketNotes(instrument,i+1,now/1000)).take(sample,now/1000,packet,control.position??.5);
    voice.output.gain.setTargetAtTime(outputGain*packet.volume,this.context.currentTime,.015);
    voice.movementTone.frequency.setTargetAtTime(16000,this.context.currentTime,.02);
    const base={...control,...params,gate:!!sample,packetMode:true,voice:instrument,voice_mode:'field',distance_voice:'violin',detailAmount:0,bedNotes:[],bedUpperNotes:[],bed_level:0,dub_burst_level:0,burst_level:1,morph:1,brightness:packet.brightness,body:packet.body,friction:packet.friction,feedback:packet.feedback,pressure:packet.pressure,attack:packet.attack,decay:packet.release,packetRelease:packet.release,echo:packet.echo,space:packet.echo,bpm,leaseMs:250,trigger:false,ringing:false};
    voice.node.port.postMessage(base);
    for(const h of hits){
     voice.lastBurst=now;voice.notes=[h.note];
     voice.node.port.postMessage({...base,trigger:true,onset:packet.articulation==='separate',notes:[h.note],burstNotes:[h.note],dubNotes:[],synthNotes:[h.note],burstBlend:1,strength:h.velocity,holdMs:h.duration*1000,packetDuration:h.duration,sourceIds:h.sourceIds});
    }
    voice.bedNotes=[];return;
   }
   if(bow){
    const mixed=params.distance_voice==='reeds',Gesture=mixed?BowedReedGesture:BowedGesture;
    if(control.reset||!control.valid||voice.bowMixed!==mixed){voice.bowedGesture=new Gesture(now/1000);voice.bowMixed=mixed;}
    const gesture=voice.bowedGesture??=new Gesture(now/1000);
    const ready=this.bowsReady&&control.valid&&control.gate&&!control.bridging;
    const sample=ready?trafficForInput(this.readTraffic(i+1,now/1000),simulatedTracks(this.state,HARMONIC_VOICES).has(i+1)):null;
    // Bowing is an explicitly chosen input, independent of the optional global
    // movement effects toggle. All identity/freshness checks still apply.
    const bowState={...this.state,graph:{...this.state.graph,graph:{...this.state.graph.graph,studio:{...studio,movement_expression:true}}}};
    const reading=ready?movementReading(bowState,motion.find(f=>f.track===i+1),now,this.receivedAt):null;
    const chord=this.voices.find(v=>v.control?.instrument==='synth'&&v.control?.valid&&v.bedNotes?.length)?.bedNotes||this.readSharedChord();
    const plan=gesture.observe({state:this.state,track:i+1,position:control.position??.5,sample,reading,now:now/1000,params,chord});
    voice.bowMovementGain=params.bow_input==='movement'?plan.movementGain:null;
    voice.output.gain.setTargetAtTime(outputGain*(plan.movementGain??1),this.context.currentTime,.015);
    if(plan.trigger){voice.lastBurst=now;voice.notes=mixed&&plan.farGain>plan.nearGain?[plan.reedNote]:plan.notes;}voice.stage=plan.stage;
    voice.node.port.postMessage({...control,...params,...plan,gate:!!ready,voice:'bows',bpm,leaseMs:250});
    return;
   }
   if(reed){
    if(control.reset||!control.valid)voice.reedGesture=new ReedGesture(now/1000);
    const gesture=voice.reedGesture??=new ReedGesture(now/1000);
    const sample=control.valid&&control.gate&&!control.bridging?trafficForInput(this.readTraffic(i+1,now/1000),simulatedTracks(this.state,HARMONIC_VOICES).has(i+1)):null;
    const plan=gesture.observe({state:this.state,track:i+1,position:control.position??.5,sample,now:now/1000,params});
    if(plan.trigger){voice.lastBurst=now;voice.notes=plan.notes;}voice.stage=plan.stage;
    voice.node.port.postMessage({...control,...params,...plan,voice:'reeds',bpm,leaseMs:250});
    return;
   }
   if(field){
    if(control.reset||!control.valid)voice.fieldGesture=new SynthFieldGesture(now/1000);
    if(control.reset)voice.spotifyGesture=null;
    const gesture=voice.fieldGesture??=new SynthFieldGesture(now/1000);
    const ready=control.valid&&control.gate&&!control.bridging;
    const spotifyEvidence=spotify.selected?spotifySynthInput(this.state,i+1,now/1000,this.receivedAt/1000):null;
    const sample=ready?(spotify.selected?spotifyEvidence.sample:trafficForInput(this.readTraffic(i+1,now/1000),simulatedTracks(this.state,HARMONIC_VOICES).has(i+1))):null;
    const position=control.position??.5;
    const plan=gesture.observe({state:this.state,track:i+1,position,sample:actions?null:sample,now:now/1000,params});
    voice.bedNotes=plan.bedNotes;voice.stage=plan.stage;voice.fieldMorph=plan.morph;
    const base={...control,...params,...plan,...detail,voice:'synth',voice_mode:'field',manualBedAmount:this.manualBedAmount||0,bpm,leaseMs:250,ringing:false};
    voice.fieldBase=base;
    if(spotify.selected){
     const input=spotifyEvidence,settings=spotifySynthSettings();
     Object.assign(base,this.activity.bed(i+1),spotifySynthBed(params,settings),{gate:ready,packetMode:false,packetForeground:false});
     voice.bedNotes=base.bedNotes;voice.node.port.postMessage(base);
     const phrase=voice.spotifyGesture??=new SpotifySynthGesture();
     if(ready)void this.spotifyPlayer.start(); // Warm Genie during the opening window.
     this.spotifyPlayer.sync(i+1,input.source,ready&&input.available);
     const hits=phrase.take({...input,available:ready&&input.available},now/1000,base,settings);
     for(const hit of hits)this.spotifyPlayer.play(i+1,hit);
     voice.spotifyStatus=!ready||!input.available?'Waiting for Spotify activity':this.spotifyPlayer.loading||this.spotifyPlayer.error?this.spotifyPlayer.status():now/1000-phrase.lastScroll<=1.15?`Scrolling · ${(2.4+5.2*phrase.build)*settings.pace|0} notes/s`:this.spotifyPlayer.status()+' · steady upper bed';
     return;
    }
    if(actions){
     Object.assign(base,this.activity.bed(i+1),this.activity.colour(),{activityMode:true,trigger:false,onset:false,gate:ready,callFilter:this.activity.filter(i+1)});
     voice.activityBase=base;voice.bedNotes=base.bedNotes;voice.node.port.postMessage(base);return;
    }
    if(packetMode){
     // Preserve the entire original distance field. Only its foreground
     // attacks and within-register note choice use the packet mapper.
     const music=musicFor(this.state,i+1),settings={...packet,anchor:'distance'};
     const hits=(voice.packetNotes??=new PacketNotes('synth',i+1,now/1000)).take(sample,now/1000,settings,position,(bytes,d,p,x)=>fieldPacketPitch(music,plan,bytes,d,p,x));
     Object.assign(base,{packetMode:true,packetForeground:true,fieldActivity:plan.trigger,trigger:false,onset:false});
     voice.node.port.postMessage(base);
     for(const h of hits){
      voice.lastBurst=now;voice.notes=h.burstNotes;
      voice.node.port.postMessage({...base,fieldActivity:false,trigger:true,onset:packet.articulation==='separate',burstNotes:h.burstNotes,dubNotes:h.dubNotes,synthNotes:h.synthNotes,burstBlend:h.burstBlend,strength:h.velocity*packet.volume,holdMs:h.duration*1000,packetDuration:h.duration,packetRelease:packet.release,sourceIds:h.sourceIds});
     }
    }else{
     const result=base;
     if(result.trigger){voice.lastBurst=now;voice.notes=result.burstNotes;}
     voice.node.port.postMessage(result);
    }
    return;
   }
   if(instrument!=='dub'||params.phrase_mode!=='legacy'){
    if(control.reset||!control.valid)voice.burst=new HarmonicGesture(now/1000);
    const burst=voice.burst??=new HarmonicGesture(now/1000);
    const sample=trafficForInput(this.readTraffic(i+1,now/1000),simulatedTracks(this.state,HARMONIC_VOICES).has(i+1));
    const pulse=control.valid&&control.gate&&!control.bridging?burst.take(sample,now/1000,{gap:instrument==='chords'?.22:instrument==='dub'?.16:.1}):null;
    let notes,stage=sharedHarmony.stage;
    if(pulse){
     stage=sharedHarmony.touch(this.state,now/1000);
     const music=musicFor(this.state,i+1),position=burst.position(control.position??.5);
     notes=instrument==='synth'?[melodyAt(music,stage,control.position??.5,pulse.step)]:chordAt(music,stage,position,voice.notes);
     voice.notes=notes;voice.lastBurst=now;voice.stage=stage;
    }
    voice.node.port.postMessage({...control,...params,...detail,voice:instrument,clocked:true,semitones:0,
     trigger:!!pulse,notes,strength:pulse?.strength,step:pulse?.step,bpm,near:.5,position:control.position,leaseMs:250});
    return;
   }
   const baseline=(voice.distancePulse??=new DistancePulse()).observe(control,now,bpm);
   const reading=movementReading(this.state,motion.find(f=>f.track===i+1),now,this.receivedAt);
   const trigger=(voice.movementPulse??=new DubMovementPulse()).observe(control,reading,now,bpm,baseline);
   voice.node.port.postMessage({...control,...(control.distanceLed?{trigger,clocked:true}:{}),voice:'dub',legacy:true,excite:control.valid&&!control.bridging&&(!control.qualifiedOnly||control.moving),observation:control.sampleAt,position:control.pitchPosition,near:tonePosition,friction:params.friction??.4,body:params.body??.52,decay:params.decay??2.1,bpm,leaseMs:250});
  });
  this.activity?.tick();
  if(now-(this.lastStatus??-Infinity)>100){this.lastStatus=now;this.status(inputs);}
  if(now-(this.heartbeat??-Infinity)>1000){this.heartbeat=now;this.channel.postMessage({type:'heartbeat',owner:this.owner});}
 }
 stop({keepOutput=false}={}){
  this.manualBedAmount=0;this.spotifyPlayer?.stop();this.activity?.stop();this.detailPositions.clear();++this.epoch;
  this.stopPulse?.();this.stopPulse=null;clearInterval(this.timer);this.starting=this.enabled=false;
  const ctx=this.context;
  for(const v of this.voices){
   const gain=v.output.gain;gain.cancelScheduledValues?.(ctx?.currentTime??0);
   if(ctx&&gain.setValueAtTime)gain.setValueAtTime(0,ctx.currentTime);else gain.value=0;
   v.node.port.postMessage({idle:true});resetDubVoice(v);
  }
  if(!keepOutput){
   this.voices=[];this.context=null;this.outputLoading=null;this.bowContext=null;this.bowLoading=null;this.bowsReady=false;this.bowError=null;
   if(ctx){this.router.disconnect(ctx);void ctx.close().catch(()=>{});}
  }else if(!this.bowsReady){this.bowContext=null;this.bowLoading=null;this.bowError=null;}
  this.publish('Dub memory stopped');
 }
 status(inputs=dubInputs(this.state,this.readMotion(this.now()),this.params,this.now(),this.receivedAt)){
  const now=this.now();
  this.onStatus({synthActivity:this.activity?.status(),spotifySynth:this.voices.flatMap((v,i)=>v.synthMode==='spotify'?[{track:i+1,message:v.spotifyStatus}]:[]),enabled:this.enabled,starting:this.starting,state:this.statusState||'stopped',message:this.message||'Dub memory stopped',simulations:this.state?.simulations,inputs,
   positions:inputs.filter(f=>f.ready||f.soft&&this.voices[f.track-1]?.control?.valid).map(f=>{const v=this.voices[f.track-1];return {...f,...v?.control,gate:this.enabled&&now<(v?.gesture.until??0),notes:v?.notes||[],bedNotes:v?.bedNotes||[],morph:v?.fieldMorph,movementGain:v?.bowMovementGain,stage:v?.stage??0,freshBurst:now-(v?.lastBurst??-Infinity)<200,accepted:v?.burst?.accepted||0,omitted:v?.burst?.omitted||0,level:v?.level||0,peak:v?.peak||0,roughness:v?.roughness||0};})});
 }
 publish(message,state){this.message=message;this.statusState=state||(this.enabled?'ready':this.starting?'loading':'stopped');this.status();}
 destroy(){globalThis.removeEventListener?.('airfield-synth-preview',this.previewListener);this.stop();this.channel.close();}
}
