import {soundTailActive} from './sound-transitions.js';
import {shakeTarget} from './harmonic-shake.js';
import {shakeGuitarVoices} from './guitar-shake.js';
import {CircleMusicPublisher} from './circle-music-events.js';
import {guitarCircleStart,guitarCircleNote,guitarCircleState} from './guitar-circle.js';
import {GuitarTransform,transformVoicing} from './guitar-transform-model.js';
import {GuitarTransformAudio,loadTransformBank} from './guitar-transform-audio.js';
import {GuitarReply} from './guitar-reply.js';
import {GuitarBandAudio} from './guitar-band-audio.js';
import {GuitarPerformance,directPerformancePlan,performanceRoleMix,performanceEntry} from './guitar-performance.js';
import {instrumentOutput} from './audio-output.js';
import {audioPulse} from './audio-pulse.js';
import {musicPermission} from './signal-bridge.js';
import {GuitarAudio,loadGuitars} from './guitar-audio.js';
import {ScrollInput,ScrollPhrase,planScroll,guitarDistanceParams,GUITAR_DEFAULTS,clamp} from './guitar-model.js';
import {ensembleHarmony,ensembleMusicState} from './ensemble-harmony.js';
import {activityPitch} from './piano-activity-pitch.js';
import {InstagramGuitarGate,InstagramReactionGate,loadGuitarInstagram,INSTAGRAM_GUITAR_ACTIONS} from './guitar-instagram-model.js';
import {InstagramGuitarAudio} from './guitar-instagram-audio.js';
import {guitarActionReports} from './guitar-action-reports.js';
import {GuitarActionSignal} from './guitar-action-signal.js';
import {GuitarPacketGate,guitarPacketVisual} from './guitar-packets.js';
import {GuitarPacketFeed} from './guitar-packet-feed.js';
import {appOpeningActive} from './app-opening-policy.js';
import {GuitarPacketAudio} from './guitar-packet-audio.js';
export class GuitarSession {
 constructor({api,readTraffic,onStatus=()=>{},router=instrumentOutput.scoped('guitar'),ensemble=ensembleHarmony}={}){
  this.circleNotes=new CircleMusicPublisher();this.circlePhraseSequence=0;Object.assign(this,{onStatus,router,ensemble});this.packetFeed=api?new GuitarPacketFeed(api):null;this.readTraffic=readTraffic??((track,now)=>this.packetFeed?.read(track,now));this.enabled=false;this.starting=false;this.epoch=0;this.voices=[];this.owner=crypto.randomUUID();
  this.channel=new BroadcastChannel('airfield-piano-audio');this.channel.onmessage=({data})=>{if(data?.owner!==this.owner&&data?.type==='claim')this.stop();};
  this.test=e=>this.testScroll(e.detail?.distance);addEventListener('airfield-guitar-pluck',this.test);
  this.demo=e=>this.testDemo(e.detail||{});addEventListener('airfield-guitar-demo',this.demo);
  this.instagramSettings=loadGuitarInstagram();
  this.packetTest=()=>this.testPackets();addEventListener('airfield-guitar-packet-audition',this.packetTest);
  this.instagramEdit=()=>{const before=this.instagramSettings;this.instagramSettings=loadGuitarInstagram();for(const v of this.voices.filter(Boolean)){v.packetAudio?.level(this.params,this.instagramSettings);if(before.packets!==this.instagramSettings.packets||before.packetLevel!==this.instagramSettings.packetLevel){v.packetGate?.reset();v.packetAudio?.silence();}if(before.enabled!==this.instagramSettings.enabled)v.instagramGate=new InstagramGuitarGate();if(before.reaction!==this.instagramSettings.reaction)v.instagramReactionGate=new InstagramReactionGate();if(before.enabled!==this.instagramSettings.enabled||before.reaction!==this.instagramSettings.reaction){v.instagramAudio?.silence();v.instagramManualUntil=0;}}};addEventListener('airfield-guitar-instagram-settings',this.instagramEdit);
  this.instagramTest=e=>this.testInstagram(e.detail||{});addEventListener('airfield-guitar-instagram-audition',this.instagramTest);
 }
 update(state){this.state=state;this.receivedAt=performance.now();this.params={...GUITAR_DEFAULTS,...state?.graph?.graph?.nodes.find(n=>n.id==='guitar')?.params};if(this.enabled)this.tick();}
 publish(message,state='ready'){this.onStatus({enabled:this.enabled,starting:this.starting,message,state});}
 prepareSamples(sampleRate){
  return Promise.all([loadGuitars({sampleRate}),loadTransformBank({sampleRate})]);
 }
 prepareTrack(track){
  const i=track-1;if(this.voices[i]||!this.banks)return this.voices[i];
  const ctx=this.ctx,{samples,transformBank}=this.banks;
  const audio=new GuitarAudio(ctx,samples),band=new GuitarBandAudio(ctx);
  const transformAudio=new GuitarTransformAudio(ctx,transformBank),mixed=ctx.createWaveShaper();
  transformAudio.onError=error=>{if(this.ctx===ctx)this.publish(error.message,'error');};
  mixed.curve=band.peakGuard.curve;mixed.oversample='2x';
  audio.output.connect(mixed);band.output.connect(mixed);transformAudio.output.connect(mixed);
  this.router.connectPhone(ctx,mixed,track,{traffic:false});
  const voice={audio,band,transformAudio,mixed,transform:new GuitarTransform(),performance:new GuitarPerformance(),
   input:new ScrollInput(),phrase:new ScrollPhrase(),reply:new GuitarReply(),index:0,testLevel:0,testAt:0,
   packetGate:new GuitarPacketGate(),packetAudio:new GuitarPacketAudio(ctx,samples),
   instagramGate:new InstagramGuitarGate(),instagramReactionGate:new InstagramReactionGate(),
   instagramAudio:new InstagramGuitarAudio(ctx,transformBank)};
  voice.packetAudio.output.connect(mixed);voice.instagramAudio.output.connect(mixed);
  transformAudio.onVisualNote=e=>guitarCircleNote(this,voice,track,e);
  voice.instagramSignal=new GuitarActionSignal(ctx,voice.instagramAudio.output,mixed,
   this.router.fadeRoutes?.find(r=>r.context===ctx&&r.phone===track)?.gain);
  this.voices[i]=voice;return voice;
 }
 async warm(tracks=[]){
  // Keep one hardware stream through app changes. Opening/closing a stream
  // during the first Instagram fade coincided with gaps in the native take.
  let ctx=this.ctx;
  if(!ctx||ctx.state==='closed'){
   ctx=this.ctx=this.router.createContext();this.voices=[];this.banks=null;
   const resumed=ctx.resume();
   this.outputLoading=Promise.all([this.prepareSamples(ctx.sampleRate),resumed]).then(async([[samples,transformBank]])=>{
    if(this.ctx!==ctx)return;
    this.banks={samples,transformBank};await this.router.prepare(ctx);
   });
  }
  try{
   await this.outputLoading;
   if(this.ctx!==ctx)return null;
   for(const track of new Set(tracks)){
    if(!Number.isInteger(track)||track<1||track>5||this.voices[track-1])continue;
    this.prepareTrack(track);
    await new Promise(resolve=>setTimeout(resolve,0));
    if(this.ctx!==ctx)return null;
   }
   return ctx;
  }catch(error){
   if(this.ctx===ctx)this.stop();
   throw error;
  }
 }
 async start(){
  if(this.enabled||this.starting)return;const epoch=++this.epoch;this.starting=true;this.publish('Loading Scroll guitar','loading');
  try{
   const tracks=(this.state?.graph?.graph?.studio?.assignments||[]).flatMap((id,i)=>id==='guitar'?[i+1]:[]);
   const ctx=await this.warm(tracks);if(!ctx||epoch!==this.epoch)return;
   if(epoch!==this.epoch)return;
   this.starting=false;this.enabled=true;this.channel.postMessage({type:'claim',owner:this.owner});this.tick();this.stopPulse=audioPulse(()=>this.tick());this.publish('Scroll guitar ready');
  }catch(e){if(epoch===this.epoch){this.stop();this.publish(e.message,'error');}}
 }
 play(v,track,strength,distance,test=false){
  const studio=this.state.graph.graph.studio,linked=this.params.chord_every>0,music={...studio.shared,...studio.overrides?.[track-1],...(linked?{root:studio.shared.root,scale:studio.shared.scale}:{})};
  const now=performance.now(),source=test?'test':'live';if(v.source!==source){v.phrase.reset();v.reply?.reset();v.transform?.reset();v.transformAudio?.silence();v.performance?.reset();v.band?.silence();v.source=source;}const expression=v.phrase.strike(strength,now,this.params);if(!expression)return;
  v.performance?.strike(strength,now/1000,this.params);
  if(linked){
   const pitch=activityPitch(ensembleMusicState(this.state),track);pitch.position=distance;
   this.ensemble.apply(this,track,this.state,pitch,{group:'guitar',chordStart:v.index%this.params.chord_every===0,bytes:Math.round(strength*4096)},now/1000);
   expression.harmony=this.ensemble.harmony.current;
  }else this.ensemble.leave(this,track);
  v.testDistance=test?distance:null;v.phase='playing';guitarCircleStart(this,v,track,now/1000);
  if(this.params.performance_mode==='transform'){v.transform.strike(now/1000,this.params);const state=v.transform.state(now/1000,this.params,distance);v.audio.silence();v.band.silence();v.transformAudio.set(this.params,state,music.bpm);v.transformAudio.brush(transformVoicing(music,expression.harmony,{distance,far:this.params.transform_far_note,near:this.params.transform_near_note}),strength);v.music=music;v.distance=distance;v.index++;dispatchEvent(new CustomEvent('airfield-guitar-status',{detail:{track,test,stage:state.stage,intensity:Math.round(state.build*100)}}));return;}
  const playing={...this.params,...(v.demo?{performance_mode:v.demo.mode}:{})};const plan=directPerformancePlan(expression.strength,v.index++,playing,music,distance,{...expression,deferAnswers:playing.performance_mode==='off'});v.audio.set(guitarDistanceParams(this.params,distance),music.bpm);v.audio.cancelReplies();v.audio.play(plan);if(playing.performance_mode==='off')v.reply.strike(now/1000,plan);v.music=music;v.distance=distance;
  dispatchEvent(new CustomEvent('airfield-guitar-status',{detail:{track,intensity:Math.round(strength*100),position:plan.position,notes:plan.notes,count:v.index,test,distance:plan.distance,build:plan.build,stage:v.performance?.state(now/1000,playing).stage,mode:playing.performance_mode,slots:plan.slots,hitDelays:plan.hits.filter(h=>h.layer==='main').map(h=>h.delay)}}));
 }
 shakeChord(track,settings={}){
  const v=this.voices[track-1];if(!this.enabled||!v||!(settings.amount>0))return {message:'Waiting for Guitar strings'};
  const audios=[v.transformAudio,v.instagramAudio,v.packetAudio,v.audio,v.band];
  if(!audios.some(a=>[...(a?.voices||[])].some(n=>(n.shakeInfo||n.osc)&&!n.released&&n.start<=a.ctx.currentTime&&n.end>a.ctx.currentTime+.03)))return {message:'Waiting for a ringing Guitar note'};
  const pitch=activityPitch(ensembleMusicState(this.state),track),next=this.ensemble.apply(this,track,this.state,pitch,{chordStart:true,advanceHarmony:true},performance.now()/1000);
  const count=audios.reduce((sum,a)=>sum+shakeGuitarVoices(a,next.chord,settings),0);
  if(v.transformAudio.notes){const previous=v.transformAudio.notes,notes=previous.map(n=>shakeTarget(n,next.chord)),prepared=v.transformAudio.bank.prepareBrush?.(notes);
   if(prepared)void prepared.then(()=>{if(this.enabled&&v.transformAudio.notes===previous)v.transformAudio.notes=notes;}).catch(()=>{});else v.transformAudio.notes=notes;
  }
  return {message:`C · ${count} Guitar voices swell and resolve`};
 }
 tick(){
  if(!this.enabled)return;const now=performance.now();
  for(const [i,id] of (this.state?.graph?.graph?.studio?.assignments||[]).entries())
   if(id==='guitar'&&!this.voices[i])this.prepareTrack(i+1);
  this.voices.forEach((v,i)=>{
   const p=musicPermission(this.state,i+1,'guitar'),fresh=now-this.receivedAt<750&&!this.state.connection_lost;
   const phone=this.state.wifi?.phones?.find(x=>x.id===p.device?.id),eligible=!p.hard&&fresh&&p.device?.admitted&&p.row?.fresh&&phone?.associated;
   if(v.music){const current=this.state.graph.graph.studio;v.music={...v.music,bpm:(current.overrides?.[i]||current.shared).bpm,transport:this.state.musicClock?.following?this.state.musicClock:null};}
   const identity=p.key+'|'+(p.device?.id||'')+'|'+this.params.performance_mode+'|'+this.params.transform_path;
   if(v.identity!==identity){v.instagramAudio?.silence();v.instagramGate=new InstagramGuitarGate();v.instagramReactionGate=new InstagramReactionGate();v.instagramManualUntil=0;v.audio.silence();v.input=new ScrollInput();v.phrase.reset();v.reply?.reset();v.transform?.reset();v.transformAudio?.silence();v.performance?.reset();v.band?.silence();v.demo=null;v.index=0;v.identity=identity;v.testLevel=0;v.circlePhrase=null;this.circleNotes?.clear('guitar',i+1);}
   const blocked=this.state.output?.panic||this.params.enabled===false||this.state.graph.graph.studio.assignments[i]!=='guitar'||p.device?.muted||this.state.graph.graph.nodes.find(n=>n.id===`track-${i+1}`)?.params.muted;
   if(!blocked&&fresh&&this.params.chord_every>0&&(eligible||v.source==='test'&&v.phrase.state(now,this.params).active))this.ensemble.join(this,i+1,this.state,now/1000);
   else this.ensemble.leave(this,i+1);
   const simulated=p.device?.simulation||(this.state.simulations||(this.state.simulation?[this.state.simulation]:[])).some(s=>s.track===i+1);
   // Existing strings/effect tails belong to the outgoing route. A new
   // app's opening guard must not silence them before its gain ramp ends.
   if(eligible&&!blocked&&soundTailActive(this.state,i+1))return;
   const packetReady=!blocked&&fresh&&!p.hard&&p.device?.admitted&&phone?.associated&&!simulated&&this.params.input==='instagram'&&this.state.source?.mode==='wifi'&&this.state.source?.state!=='error';
   this.updatePackets(v,i+1,packetReady,identity,now,p.row?.closeness??.5);
   if(blocked||!fresh){guitarActionReports.status(i+1,{phone:p.device?.id,stream:phone?.phone_activity?.stream_id,ready:false,reason:!fresh?'Input missing':this.state.output?.panic?'Sound silenced':'Guitar inactive / muted'},now);v.instagramAudio?.silence();v.instagramGate?.update(null,false,identity,now/1000);v.instagramReactionGate?.update(null,false,identity,now/1000);v.instagramManualUntil=0;this.circleNotes?.clear('guitar',i+1);v.circlePhrase=null;v.audio.silence();v.band?.silence();v.input.observe(null,false);v.phrase.reset();v.reply?.reset();v.transform?.reset();v.transformAudio?.silence();v.performance?.reset();v.demo=null;return;}
   this.updateInstagram(v,i+1,phone?.phone_activity,eligible&&!simulated&&this.params.input==='instagram',identity,now,p.row?.closeness??.5);
   const signal=v.instagramSignal?.read(now);if(signal)guitarActionReports.signal(i+1,signal);
   const cue=v.input.observe(phone?.phone_activity,eligible&&this.params.input==='instagram');
   if(this.params.performance_mode==='transform'){
    if(v.source==='live'&&!eligible){if(p.hard||!phone?.associated||!p.device?.admitted){v.circlePhrase=null;this.circleNotes?.clear('guitar',i+1);v.transform.reset();v.transformAudio.silence();}else v.transformAudio.finish();}
    if(v.demo){if(now>=v.demo.until)v.demo=null;else if(!(now-v.demo.start>=28000&&now-v.demo.start<32000)&&now>=v.demo.next){v.demo.next=now+320;this.play(v,i+1,.75,v.demo.distance,true);}}
    if(cue&&!v.demo)this.play(v,i+1,cue.strength,p.row.closeness);
    const distance=v.source==='test'?v.testDistance??.5:p.row?.closeness??.5,state=v.transform.state(now/1000,this.params,distance),music=v.music||this.state.graph.graph.studio.shared;
    v.transformAudio.set(this.params,state,music.bpm);guitarCircleState(this,v,i+1,state,now/1000);
    if(state.active&&(v.source==='test'||eligible)){for(const h of v.transform.advance(now/1000,this.params,distance,music.bpm))v.transformAudio.pulse(h,this.ctx.currentTime+h.at-now/1000);}
    else v.transformAudio.finish();
    if(now-(v.statusAt||0)>200){v.statusAt=now;dispatchEvent(new CustomEvent('airfield-guitar-status',{detail:{message:state.active?`${state.stage} · ${Math.round(state.build*100)}% built · ${Math.round(state.chaos*100)}% chaos`:state.remaining>0?`${this.ctx.currentTime<v.transformAudio.finishAt?'Strings finishing':'Quiet'} · intensity held for ${Math.ceil(state.remaining)} s`:'Quiet · next scroll starts fresh'}}));}
    return;
   }
   if(v.source==='live'&&!eligible){if(p.hard||!phone?.associated||!p.device?.admitted){v.audio.silence();v.band?.silence();}else{v.audio.finish(this.params.quiet_release);v.band?.finish();}v.phrase.reset();v.reply?.reset();v.transform?.reset();v.transformAudio?.silence();v.performance?.reset();}
   const phrase=v.phrase.state(now,this.params);if(!phrase.active){v.audio.finish(this.params.quiet_release);v.band?.finish();const phase=this.ctx.currentTime<Math.max(v.audio.finishAt??-Infinity,v.band?.finishAt??-Infinity)?'ringing':phrase.build>0?'held':'quiet';if(v.index&&v.phase!==phase){v.phase=phase;dispatchEvent(new CustomEvent('airfield-guitar-status',{detail:{message:phase==='ringing'?`Phone ${i+1} · strings finishing · no new strikes`:phase==='held'?`Phone ${i+1} · quiet · buildup ${Math.round(phrase.build*100)}% held briefly`:`Phone ${i+1} · quiet · next scroll starts a new phrase`}}));}}
   const studio=this.state.graph.graph.studio;v.audio.set(guitarDistanceParams(this.params,v.source==='test'?v.testDistance??.5:p.row?.closeness??.5),(studio.overrides?.[i]||studio.shared).bpm);
   if(v.demo){if(now>=v.demo.until){v.demo=null;v.phrase.reset();v.reply?.reset();v.transform?.reset();v.transformAudio?.silence();v.performance?.reset();v.audio.finish();v.band?.finish();}else if(now>=v.demo.next){v.demo.next=now+320;this.play(v,i+1,.5+.45*Math.min(1,(now-v.demo.start)/8000),v.demo.distance,true);}}
   if(cue&&!v.demo)this.play(v,i+1,cue.strength,p.row.closeness);
   const reply=v.reply?.advance(now/1000,this.params);if(reply)v.audio.play(reply);
   if(v.performance&&v.band){
    const playing={...this.params,...(v.demo?{performance_mode:v.demo.mode}:{})},music=v.music||studio.shared,distance=v.source==='test'?v.testDistance??.5:p.row?.closeness??.5;
    const soundMode=playing.performance_engine;if(v.bandMode!==soundMode){v.band.silence();v.bandMode=soundMode;}
    v.band.set(playing,music.bpm,distance);
    const hits=v.performance.advance(now/1000,playing,music,distance,this.params.chord_every>0?this.ensemble.harmony.current:null);
    if(hits.length)v.band.play(hits.map(h=>({...h,at:this.ctx.currentTime+h.at-now/1000})));
   }
  });
  
 }
 updatePackets(v,track,active,identity,now,distance){
  if(!v.packetGate)return;
  const device=this.state.devices?.find(d=>d.track===track-1),phone=this.state.wifi?.phones?.find(p=>p.id===device?.id),data=phone?.phone_activity;
  const enabled=active&&!appOpeningActive(data)&&this.instagramSettings.packets&&this.instagramSettings.packetLevel>0&&data?.capture_health?.capture_ready!==false&&data?.reader_recovery?.state!=='recovering';
  this.packetFeed?.sync(track,{active:enabled,phone:device?.id,epoch:data?.stream_id,identity},now/1000);
  const sample=enabled?this.readTraffic(track,now/1000):null;
  const result=v.packetGate.update(sample,enabled,identity,now/1000);
  if(result.reset)v.packetAudio.silence();
  v.packetAudio.level(this.params,this.instagramSettings);
  if(result.cue)this.playPackets(v,track,result.cue,distance);
 }
 playPackets(v,track,cue,distance,test=false){
  const studio=this.state.graph.graph.studio,music={...studio.shared,...studio.overrides?.[track-1]};
  const harmony=this.params.chord_every>0?this.ensemble.harmony.current:null;
  const hit=v.packetAudio.play(cue,this.params,music,harmony,distance,this.instagramSettings);
  if(!hit)return;
  // These packets may include background services on the same phone. Do not
  // relabel them as an identified Instagram action in the musical display.
  if(!test)this.circleNotes?.note('guitar',{...hit,track,velocity:hit.gain},this.state,{...guitarPacketVisual(cue),delay:Math.max(0,hit.time-this.ctx.currentTime)});
  dispatchEvent(new CustomEvent('airfield-guitar-packet-status',{detail:{message:`${test?'Audition':'Phone '+track} · muted bass · ${cue.count} packet${cue.count===1?'':'s'} · ${Math.round(cue.bytes)} bytes`,note:hit.note,bytes:cue.bytes}}));
 }
 testPackets(){
  const status=message=>dispatchEvent(new CustomEvent('airfield-guitar-packet-status',{detail:{message}}));
  if(!this.enabled||this.state.output?.panic||performance.now()-this.receivedAt>750||this.state.connection_lost){status('Choose Scroll guitar on a phone and Start sound, or open Compare bass and scroll.');return;}
  const track=this.state.graph.graph.studio.assignments.findIndex((a,i)=>a==='guitar'&&!musicPermission(this.state,i+1,'guitar').hard)+1;
  if(!track){status('Unmute a phone using Scroll guitar, or open Compare bass and scroll.');return;}
  if(!this.instagramSettings.packetLevel||!this.params.volume){status('Raise Packet bass level and Guitar volume to hear the audition.');return;}
  const distance=this.state.graph.tracks.find(r=>r.track===track)?.closeness??.5;
  const voice=this.prepareTrack(track);
  if(voice)this.playPackets(voice,track,{bytes:1800,up:0,down:1800,count:1},distance,true);
 }
 updateInstagram(v,track,data,eligible,identity,now,distance){
  if(!v.instagramGate)return;
  const settings=this.instagramSettings||loadGuitarInstagram();
  const gate=v.instagramGate.update(data,eligible&&settings.enabled,identity,now/1000);
  const reaction=(v.instagramReactionGate??=new InstagramReactionGate()).update(data,eligible&&settings.reaction,identity,now/1000);
  const audibleLevel=settings.level>0&&this.params.volume!==0;
  guitarActionReports.status(track,{phone:this.state?.devices?.find(d=>d.track===track-1)?.id,stream:data?.stream_id,
   ready:audibleLevel&&(gate.live||reaction.live),testReady:audibleLevel&&this.ctx.state==='running',reason:!audibleLevel?'Action volume is zero':!settings.enabled&&!settings.reaction?'Actions switched off':'Waiting for fresh input'},now);
  const ready=`${gate.live}|${reaction.live}|${settings.enabled}|${settings.reaction}`;
  if(v.instagramReady!==ready){v.instagramReady=ready;dispatchEvent(new CustomEvent('airfield-guitar-instagram-status',{detail:{message:`Phone ${track} · ${gate.live?'Text listening':settings.enabled?'Text waiting for fresh input':'Text off'} · ${reaction.live?'Experimental Like listening':settings.reaction?'Like waiting for fresh input':'Like off'}`}}));}
  if(gate.reset&&reaction.reset&&now>(v.instagramManualUntil||0))v.instagramAudio?.silence();
  // Each reader has already advanced its cursor. Choosing only one here lost
  // a valid reaction permanently when a text cue arrived in the same poll.
  const cues=[gate.cue,reaction.cue].filter(Boolean);
  if(cues.length)v.instagramManualUntil=0;
  cues.forEach((cue,i)=>this.playInstagram(v,track,cue,distance,false,i*.12));
 }
 playInstagram(v,track,cue,distance,test,delay=0){
  if(!v.instagramAudio)return;
  const studio=this.state.graph.graph.studio,music={...studio.shared,...studio.overrides?.[track-1]},harmony=this.params.chord_every>0?this.ensemble.harmony.current:null;
  const phrase=`instagram/${track}/${++this.circlePhraseSequence}`,settings=this.instagramSettings||loadGuitarInstagram();
  v.instagramAudio.onVisualNote=test?null:event=>this.circleNotes?.note('guitar',{...event,track},this.state,{delay:Math.max(0,event.time-this.ctx.currentTime),phrase,part:event.part,trigger:'cue',sourceMs:cue.sourceMs,sourceEndMs:cue.sourceMs+250});
  const hits=v.instagramAudio.playAction(cue.type,this.params,music,harmony,distance,settings,v.instagramVariation=(v.instagramVariation||0)+1,this.ctx.currentTime+.006+delay);
  guitarActionReports.played(track,{type:cue.type,test,sourceMs:cue.sourceMs,notes:hits.length});
  if(test)v.instagramManualUntil=performance.now()+(Math.max(0,...hits.map(h=>h.delay+h.duration))+.8)*1000;
  dispatchEvent(new CustomEvent('airfield-guitar-instagram-status',{detail:{message:`${test?'Audition': 'Instagram clue'} · ${cue.experimental?'possible reaction':cue.type} · ${hits.length} guitar notes`}}));
 }
 testInstagram({type,stop=false,track:requestedTrack}={}){
  if(stop){for(const v of this.voices.filter(Boolean)){v.instagramAudio?.silence();v.instagramManualUntil=0;}return;}
  if(!INSTAGRAM_GUITAR_ACTIONS.includes(type))return;
  const track=this.state?.graph?.graph?.studio?.assignments.findIndex((a,i)=>(requestedTrack==null||requestedTrack===i+1)&&a==='guitar'&&!this.state.graph.graph.nodes.find(n=>n.id===`track-${i+1}`)?.params.muted&&!this.state.devices?.find(d=>d.track===i)?.muted)+1;
  if(!this.enabled||!track||this.state.output?.panic||this.params.enabled===false||performance.now()-this.receivedAt>=750||this.state.connection_lost){dispatchEvent(new CustomEvent('airfield-guitar-instagram-status',{detail:{message:'Choose Scroll guitar on an unmuted phone and press Start sound first.'}}));return;}
  const voice=this.prepareTrack(track);
  if(voice)this.playInstagram(voice,track,{type},this.state.graph.tracks?.find(r=>r.track===track)?.closeness??.5,true);
 }
 testScroll(testDistance){
  if(!this.enabled){dispatchEvent(new CustomEvent('airfield-guitar-status',{detail:{message:'Choose Scroll guitar on a phone and press Start sound first.'}}));return;}
  const track=this.state.graph.graph.studio.assignments.findIndex((a,i)=>a==='guitar'&&!this.state.graph.graph.nodes.find(n=>n.id===`track-${i+1}`)?.params.muted&&!this.state.devices?.find(d=>d.track===i)?.muted)+1;
  if(!track||this.state.output?.panic){dispatchEvent(new CustomEvent('airfield-guitar-status',{detail:{message:'Unmute a phone using Scroll guitar, then press Start sound.'}}));return;}
  const v=this.prepareTrack(track),now=performance.now(),row=this.state.graph.tracks?.find(r=>r.track===track);
  if(!v)return;
  v.testLevel=clamp(v.testLevel*Math.exp(-(now-v.testAt)/1000/this.params.test_decay)+this.params.test_step);v.testAt=now;
  this.play(v,track,v.testLevel,Number.isFinite(testDistance)?clamp(testDistance):Number.isFinite(row?.closeness)?row.closeness:.5,true);
 }
 testDemo({mode='layered',distance=.5,stop=false}={}){
  if(stop){for(const v of this.voices.filter(Boolean)){v.demo=null;v.phrase.reset();v.reply?.reset();v.transform?.reset();v.transformAudio?.silence();v.performance?.reset();v.audio.finish();v.band?.finish();}return;}
  if(!['solo','heavy','layered','transform'].includes(mode))return;
  this.testScroll(distance);if(!this.enabled)return;
  const v=this.voices.find(v=>v?.source==='test'&&performance.now()-v.testAt<100);
  if(v){const now=performance.now();v.phrase.reset();v.reply?.reset();v.transform?.reset();v.transformAudio?.silence();v.performance.reset();v.demo={mode,distance:clamp(distance),start:now,until:now+(mode==='transform'?40000:15000),next:now};}
 }
 stop({keepOutput=false}={}){
  this.packetFeed?.clear();guitarActionReports.clear();this.circleNotes?.clear('guitar');this.ensemble.leave(this);
  ++this.epoch;this.enabled=this.starting=false;this.stopPulse?.();this.stopPulse=null;
  this.voices.forEach(v=>{v.packetAudio?.silence();v.instagramAudio?.silence();v.audio.silence();v.band?.silence();v.transformAudio?.silence();v.identity=null;v.source=null;v.demo=null;});
  if(!keepOutput){
   this.voices=[];this.banks=null;this.outputLoading=null;const ctx=this.ctx;this.ctx=null;
   if(ctx){this.router.disconnect(ctx);void ctx.close().catch(()=>{});}
  }
  this.publish('Scroll guitar stopped','stopped');
 }
 destroy(){this.stop();this.circleNotes?.close();this.channel.close();removeEventListener('airfield-guitar-packet-audition',this.packetTest);removeEventListener('airfield-guitar-pluck',this.test);removeEventListener('airfield-guitar-demo',this.demo);removeEventListener('airfield-guitar-instagram-settings',this.instagramEdit);removeEventListener('airfield-guitar-instagram-audition',this.instagramTest);}
}
