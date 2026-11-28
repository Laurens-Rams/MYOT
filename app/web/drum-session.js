import {MapsMRT2Stream} from './maps-mrt2.js';
import {LiveRavePhrases} from './maps-live-rave.js';
import {drumVolume} from './instrument-levels.js';
import {retimeEvents} from './drum-distance-tempo.js';
import {JazzDrums,jazzDrumControls,JAZZ_DEFAULTS} from './jazz-drums.js';
import {CircleMusicPublisher} from './circle-music-events.js';
import {genreDrumHits} from './maps-genre-groove.js';
import {loadDrumSpace,closeGenreStyle,genrePacketHit,drumKitAudition,genreDrumDepth} from './drum-space.js';
import {mapsDrumDepth} from './maps-drum-depth.js';
import {nativeRouteTracks} from './sound-transitions.js';
import {scaleGainCC} from './drum-expression.js';
import {instrumentOutput} from './audio-output.js';
import {DetailPositions,detailControl} from './moving-details.js';
import {referenceProgression,ReferenceLevelHandover,referenceLabels,originalLevel,discardReferenceBurst} from './drum-reference-levels.js';
import {BurstColours,makeSpace,pulseFillGain,labels as EXPRESSIVE_LABELS} from './drum-expressive.js';
import {drumDepthCC,backingVelocity} from './drum-depth.js';
import {closeKickPattern,closeKickOriginal,originalLevelCC} from './close-kick-original.js';
import {BurstKickSource} from './drum-focused-bursts.js';
import {ReferenceRhythm} from './drum-reference-rhythm.js';
import {PacketDrums} from './packet-drums.js';
import {mapsDrumCues} from './maps-drum-cues.js';
import {DrumOpeningWindow} from './drum-opening-window.js';
import {spotifyJazzInput} from './spotify-jazz-input.js';
import {mapsBurstSettings,mapsBurstTestCue} from './maps-burst-settings.js';
import {PACKET_DRUM_MODES,packetDrumLabel} from './packet-drum-settings.js';
import {TrafficDrumCombined,combinedBar,queueCombinedAccents} from './traffic-combined.js';
import {TrafficDrumAnswers} from './traffic-answers.js';
import {TrafficArrivalToms} from './traffic-toms.js';
import {VoiceLayer} from './voice-layer.js';
import {DrumDrop} from './drum-drop.js';
import {DrumIntro} from './drum-intro.js';
import {DrumRouteTransitions} from './drum-route-transitions.js';
import {TrafficKit,kitSettings} from './traffic-kit.js';
import {SignalBridge,musicPermission} from './signal-bridge.js';
import {ShakeBuild} from './shake-build.js';
import {DrumLab} from './drum-lab.js';
import {MovementLevel,LEVELS,clamp,closeDrive,stylePosition,styleName,grooveInputDetails,composeBar} from './drum-patterns.js';
import {gainCC,drumExpression,drumRoutingCC,technoLevelTone,closeBattleTone,drumVelocity,drumTrafficTone} from './drum-expression.js';
import {trafficPlaying,trafficDrumLevels,trafficDrumBurst,trafficDrumSustain,trafficDrumDirect,drumBurstLabel,trafficForInput,TrafficDrumLevel,TrafficDrumBurst,TrafficDrumSustain,TrafficDrumDirect,TrafficDrumAccents,queueTrafficAccents} from './traffic-playing.js';
import {PianoMovement,movementReading} from './movement-expression.js';
import {distanceDrums,distanceDrumStyle,distanceDrumEnergy,DrumDistanceTravel,drumDistanceFrame,DistanceDrumLevel} from './drum-distance.js';
import {focusDrums,accompanyPiano} from './drum-arrangement.js';
import {GestureLevel,shakeResponse,queueShakeResponse,levelUpCue,DistanceDrumGesture,distanceDrumResponse} from './drum-shake.js';
import {linkedSound} from './drum-gestures.js';
import {styleFamily} from './drum-style.js';
import {simulatedTracks} from './movement-simulation.js';
import {resonatorHarmonies} from './drum-resonator.js';

const rhythmKit=p=>Object.fromEntries(Object.entries(p||{}).filter(([key])=>!key.startsWith('intro_')));
const drumPlayingParams=p=>Object.fromEntries(Object.entries(p||{}).filter(([key])=>!key.startsWith('resonator_')));

const attacks=new Set(['note','bass','tone','reference','intro']);
const midiPriority=event=>event.type==='release'?0:attacks.has(event.type)?2:1;

// A delayed HTTP response can leave several ticks waiting together. Keep the
// current mixer positions, then the still-playable hits, on their original grid.
function orderPending(events,now){
 const latestCC=new Map();
 for(const event of events){
  if(event.type==='cc'&&event.at<=now){
   const key=event.track*128+event.cc,previous=latestCC.get(key);
   if(!previous||previous.at<=event.at)latestCC.set(key,event);
  }
 }
 const ready=events.filter(event=>{
  if(event.type==='cc'&&event.at<=now)return latestCC.get(event.track*128+event.cc)===event;
  return !attacks.has(event.type)||event.at>=now-.025;
 });
 return ready.sort((a,b)=>Math.max(now,a.at)-Math.max(now,b.at)||midiPriority(a)-midiPriority(b)||a.at-b.at);
}

export class DrumSession {
 constructor({readRouteGain=()=>1,api,readMotion,readSpatialMotion=readMotion,router=instrumentOutput,readTraffic=()=>null,readVoiceDrop=()=>null,readResonator=null,cue=null,onStatus=()=>{},clock=()=>null,now=()=>performance.now()/1000}={}){
  this.mrt2=new MapsMRT2Stream((request,signal)=>api.request('/api/drums',request,{signal,timeoutMs:30000}),
   (track,delay)=>this.cue?.releaseJourney?.(track,delay));
  this.liveRave=new LiveRavePhrases((request,signal)=>api.request('/api/drums',request,{signal,timeoutMs:12000}));
  this.circleNotes=new CircleMusicPublisher();this.detailPositions=new DetailPositions();
  Object.assign(this,{readRouteGain,api,readMotion,readSpatialMotion,router,readTraffic,readVoiceDrop,readResonator,cue,onStatus,clock,now});this.parameterVersion=0;this.owner=crypto.randomUUID();this.epoch=0;this.enabled=false;this.starting=false;this.sequence=0;this.tracks=new Map();this.onsets=[];this.clear=new Set();this.pending=[];this.resonatorTracks=new Set();
  this.intros=new Map();this.routeTransitions=new DrumRouteTransitions();
  this.channel=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('airfield-drums');
  if(this.channel)this.channel.onmessage=({data})=>{if(data.owner!==this.owner&&data.type==='claim')this.stop('Drums moved to another tab.');};
 }
 update(state,{transitions=this.enabled||this.starting}={}){
  if(this.state?.graph?.session&&state?.graph?.session===this.state.graph.session&&state.graph.revision<this.state.graph.revision)return;
  for(const track of this.routeTransitions.update(state,{enabled:transitions,now:this.now()}))this.finishOpeningAudition(track);
  if(trafficPlaying(state)!==trafficPlaying(this.state)||trafficDrumLevels(state)!==trafficDrumLevels(this.state)||JSON.stringify(rhythmKit(state?.graph?.graph?.studio?.traffic_kit))!==JSON.stringify(rhythmKit(this.state?.graph?.graph?.studio?.traffic_kit))||state?.graph?.graph?.studio?.traffic_drum_response!==this.state?.graph?.graph?.studio?.traffic_drum_response){for(const track of this.tracks.keys()){this.clear.add(track);this.cue?.release(track);this.mrt2.release(track);}this.tracks.clear();this.pending=[];this.modelError=null;}
  this.state=state;this.received=this.now();
  // Only a Neutral-to-drums handover or an explicit test plays the voice.
  for(const [track,entry] of this.intros){
   if(state.graph?.graph?.studio?.assignments?.[track-1]!==entry.instrument){entry.engine.cancelPending();this.intros.delete(track);}
  }
  const oldParams=this.params;this.params=state.graph?.graph.nodes.find(n=>n.id==='drums')?.params||{};this.beatParams=state.graph?.graph.nodes.find(n=>n.id==='beat')?.params||{};
  if(oldParams&&JSON.stringify(drumPlayingParams(oldParams))!==JSON.stringify(drumPlayingParams(this.params))){this.parameterVersion++;for(const t of this.tracks.values()){t.replan=true;t.pianoDirty=true;if(oldParams.piano_mode!==this.params.piano_mode||oldParams.piano_follow!==this.params.piano_follow){t.model=this.initialModel;t.modelInfo=null;}if(oldParams.lab_seed!==this.params.lab_seed)t.lab?.reset();}}
  if(state.output?.panic||(!state.running&&!this.directTrack&&!this.voiceLayer&&!this.referenceRhythm)||state.connection_lost||this.directTrack&&state.graph?.graph?.nodes?.find(n=>n.id===`track-${this.directTrack}`)?.params.muted||(this.params.enabled===false&&this.beatParams.enabled===false&&!(state.graph?.graph?.studio?.assignments?.includes('jazzdrums')&&state.graph.graph.nodes.find(n=>n.id==='jazzdrums')?.params.enabled!==false))){if(this.enabled||this.starting)this.stop();}
  else if(this.enabled)void this.syncAudition().catch(e=>{this.stop();this.publish('error',e.message);});
 }
 async syncAudition(){
  const tracks=[...(this.referenceRhythm?[this.referenceRhythm.track]:this.directTrack?[this.directTrack]:new Set([...nativeRouteTracks(this.state),...simulatedTracks(this.state,['drums','beat','jazzdrums']),...(this.voiceLayer?[this.voiceLayer.track]:[])]))].sort(),key=JSON.stringify(tracks);
  if(key===this.auditionKey||key===this.auditionPending)return;
  if(!tracks.length&&!this.audition){this.auditionKey=key;return;}
  const epoch=this.epoch,owner=this.owner;this.auditionPending=key;
  try{await this.lifecycle(async()=>{
   if(epoch!==this.epoch)return;
   const audition=await this.api.request('/api/drums',{action:'audition',owner,tracks});
   if(epoch===this.epoch){this.audition=audition.token;this.auditionKey=key;this.auditionTracks=new Set(tracks);}
  });}catch(e){if(epoch===this.epoch)throw e;}finally{if(this.auditionPending===key)this.auditionPending=null;}
 }
 lifecycle(operation){const result=(this.lifecycleQueue||Promise.resolve()).catch(()=>{}).then(operation);this.lifecycleQueue=result;return result;}
 async playReferenceRhythm(track,options={}){
  if(!Number.isInteger(track)||track<1||track>5)throw Error('Choose a phone from 1 to 5.');
  if(this.state?.output?.panic||this.state?.connection_lost)throw Error('Resume the Mind Your Own Traffic connection and sound output first.');
  if(this.referenceRhythm){this.endReferenceRhythm();return;}
  const resume=(this.enabled||this.starting)&&!this.directTrack&&!this.voiceOnly;
  if(this.directTrack||this.voiceOnly){this.stop();await this.lifecycleQueue;}
  this.endVoiceLayer();
  for(let i=1;i<=5;i++){this.clear.add(i);this.cue?.release(i);}
  this.tracks.clear();this.pending=[];this.intros.clear();
  const preview=new ReferenceRhythm({track,state:this.state,params:this.params,options,now:this.now(),resume});
  preview.readyAt=Infinity;
  this.referenceRhythm=preview;
  await this.start();
  if(this.referenceRhythm!==preview||!this.enabled)return;
  await this.syncAudition();
  preview.readyAt=this.now()+Math.max(.15,1-(this.now()-this.started));
 }
 endReferenceRhythm(){
  const preview=this.referenceRhythm;if(!preview)return;
  this.referenceRhythm=null;this.pending=[];this.tracks.clear();
  for(let i=1;i<=5;i++)this.clear.add(i);
  if(!preview.resume){this.stop('Rhythm test finished · previous setup retained');return;}
  this.flush(this.now());void this.syncAudition().catch(e=>{this.stop();this.publish('error',e.message);});
  this.publish('ready','Returned to your current drums');
 }
 tickReferenceRhythm(now){
  const preview=this.referenceRhythm,track=preview.track;
  const muted=this.state?.graph?.graph?.nodes.find(n=>n.id===`track-${track}`)?.params.muted||this.state?.devices?.find(d=>d.track===track-1)?.muted;
  if(now-this.received>.9||this.state?.graph?.session!==preview.session||muted){this.endReferenceRhythm();return;}
  if(preview.finished(now)){this.endReferenceRhythm();return;}
  if(this.auditionTracks?.has(track))this.pending.push(...preview.take(now));
  this.flush();
  if(!this.lastStatus||now-this.lastStatus>.1){this.lastStatus=now;this.publish('ready','3:14 rhythm test · current Ableton kit');}
 }
 async playVoiceLayer(track,{onlyVoice=false}={}){
  if(!Number.isInteger(track)||track<1||track>5)throw Error('Choose a phone from 1 to 5.');
  if(this.state?.output?.panic)throw Error('Resume sound output before playing the voice.');
  if(this.directTrack){this.stop();await this.lifecycleQueue;}
  if(this.voiceLayer)this.endVoiceLayer();
  const layer=new VoiceLayer(track,this.state?.graph?.session,kitSettings(this.state?.graph?.graph?.studio?.traffic_kit));
  this.voiceLayer=layer;this.voiceOnly=onlyVoice;
  await this.start();
  if(this.voiceLayer!==layer||!this.enabled)return;
  await this.syncAudition();
  if(this.voiceLayer!==layer||!this.enabled)return;
  // A newly created MIDI port needs a brief discovery interval in Live.
  layer.readyAt=this.now()+Math.max(.06,1-(this.now()-this.started));
 }
 endVoiceLayer(){
  if(!this.voiceLayer)return;
  this.pending=this.pending.filter(e=>!(e.track===this.voiceLayer.track&&(e.type==='intro'||e.type==='cc'&&[92,93,94,95].includes(e.cc))));
  this.pending.push({type:'cc',track:this.voiceLayer.track,cc:94,value:0,at:this.now()});
  this.voiceLayer=null;this.flush(this.now());
 }
 tickVoiceLayer(now,valid){
  const layer=this.voiceLayer;if(!layer)return;
  const track=layer.track,node=this.state?.graph?.graph?.nodes.find(n=>n.id===`track-${track}`),device=this.state?.devices?.find(d=>d.track===track-1);
  if(now-this.received>.9||this.state?.output?.panic||this.state?.connection_lost||this.state?.graph?.session!==layer.session||node?.params.muted||device?.muted){this.endVoiceLayer();return;}
  if(!this.auditionTracks?.has(track))return;
  const events=layer.take(now);
  if(events.some(e=>e.type==='intro')&&!valid.has(track)){
   // Other instruments have their own audio output. Only open this otherwise
   // unused native track; do not touch the gains of a playing drum kit.
   events.unshift({type:'cc',track,cc:7,value:gainCC(.56*(this.params?.volume??.65),'track'),at:now});
  }
  this.pending.push(...events);
  if(layer.finished)this.voiceLayer=null;
 }
 async playDirect(track){
  if(!Number.isInteger(track)||track<1||track>5)throw Error('Choose a phone from 1 to 5.');
  this.stop();const epoch=this.epoch;
  await this.lifecycleQueue;
  if(epoch!==this.epoch)return;
  this.directTrack=track;this.directSession=this.state?.graph?.session;this.directOpened=false;
  await this.start();
 }
 tickDirect(now){
  const track=this.directTrack;
  if(now-this.received>.9||this.state?.output?.panic||this.state?.connection_lost||this.state?.graph?.session!==this.directSession){this.stop();return;}
  this.directReadyAt??=now+.25;
  if(!this.directOpened&&now>=this.directReadyAt||this.directOpened&&!this.directRetried&&now>=this.directReadyAt+.9){
   if(this.directOpened)this.directRetried=true;this.directOpened=true;
   // Open only the voice branch. Knob values, pad tuning and sample position
   // remain entirely manual; the lease sends no generated MIDI notes. One
   // brief gain retry lets Live discover a newly created MIDI port.
   for(const [cc,value] of [[7,gainCC(.56*(this.params?.volume??.65),'track')],[94,gainCC(.7)],...[80,81,82,83,77,78,89,90,91,79].map(cc=>[cc,0])])this.pending.push({type:'cc',track,cc,value,at:now});
  }
  this.flush();this.publish('ready',`Phone ${track}: play the Intro VRAC pads directly. Automatic drums paused.`);
 }
 async prepareMappedAudio(studio){
  if(!this.cue||!studio?.assignments)return;
  const hasGroove=studio.assignments.includes('drums')||
   (studio.assignments.includes('auto')&&Object.values(studio.activity_map||{}).includes('drums'));
  const kit=rhythmKit(studio.traffic_kit);
  if(!hasGroove||kit.combined_response!=='packets'||kit.packet_arrangement!=='groove'||kit.packet_mode!=='fragments'||!mapsBurstSettings().enabled)return;
  // Open the browser return and decode the mapped bank at sound-on. The first
  // phone's app change must not also be the moment a hardware stream is opened.
  await this.cue.start();
  if(mapsBurstSettings().drumJourney)await this.cue.prepareJourney?.();
  else await this.cue.prepareMaps();
 }
 async start(){
  if(this.enabled||this.starting)return;
  const epoch=++this.epoch,owner=this.owner=crypto.randomUUID();this.starting=true;this.publish('loading','Preparing browser drums…');
  this.cueError=null;
  // Native hits must not wait for the unrelated browser sample library.
  // Its cue methods already check readiness and can finish warming in parallel.
  void this.cue?.start().catch(e=>{if(epoch===this.epoch)this.cueError=e.message;});
  try{
   if(epoch!==this.epoch)return;
   // Fixed traffic grooves do not use GrooveTransformer. Connect their MIDI
   // output immediately; model-based modes request it from generate() when a
   // track actually needs it and can play their existing backbone meanwhile.
   this.initialModel=null;this.modelError=null;
   await this.lifecycle(async()=>{
    if(epoch!==this.epoch)return;
    await this.api.request('/api/drums',{action:'start',owner});
    if(epoch!==this.epoch)return;
   });
   if(epoch!==this.epoch)return;
   await this.syncAudition();
   if(epoch!==this.epoch)return;
   this.sequence=0;this.intros.clear();this.enabled=true;this.starting=false;this.started=this.now();this.anchor=this.started+.12;this.beat=0;this.bpm=this.state.graph.graph.studio.shared.bpm;
   this.channel?.postMessage({type:'claim',owner:this.owner});
   this.ticker=new Worker(new URL('./piano-ticker.js',import.meta.url));this.ticker.onmessage=()=>this.tick();this.ticker.postMessage('start');
   this.tick();this.publish('ready','Browser drums ready');
  }catch(e){if(epoch===this.epoch){this.stop();this.publish('error',e.message);}}
 }
 pianoNote(event){
  if(event.silent||!Number.isFinite(event.velocity)||event.velocity<=0)return;
  const at=this.now()+Math.max(0,event.delay||0),last=this.onsets.at(-1);
  if(Number.isFinite(event.note??event.midi)){const pitch=Math.min(event.note??event.midi,...(event.chordNotes||[]).filter(Number.isFinite));this.pianoPitch=at-(this.pianoPitch?.at??-Infinity)<.03?{at,note:Math.min(pitch,this.pianoPitch.note)}:{at,note:pitch};}
  // Piano chords and duet voices at one instant become one rhythmic onset.
  if(last&&Math.abs(last.at-at)<.015){last.velocity=Math.max(last.velocity,event.velocity);return;}
  this.onsets.push({at,velocity:clamp(event.velocity)});this.onsets=this.onsets.filter(e=>e.at>at-40).slice(-512);
 }
 timing(now,track){
  const studio=this.state.graph.graph.studio,music=studio.overrides[track-1]||studio.shared;
  const shared=this.clock(track);
  if(shared&&Number.isFinite(shared.beatAt(now))&&shared.bpm===music.bpm)return {bpm:music.bpm,beat:shared.beatAt(now),timeFor:b=>shared.timeFor(b),origin:shared.timeFor(0)};
  if(now>this.anchor){this.beat+=(now-this.anchor)*this.bpm/60;this.anchor=now;}
  this.bpm=studio.shared.bpm;
  const beat=this.beat*(music.bpm/this.bpm),origin=this.anchor-this.beat*60/this.bpm;
  return {bpm:music.bpm,beat,timeFor:b=>origin+b*60/music.bpm,origin};
 }
 valid(frame,now){
  if(frame.simulation&&!this.auditionTracks?.has(frame.track))return false;
  const instrument=this.state?.graph?.graph?.studio?.assignments?.[frame.track-1];
  const p=musicPermission(this.state,frame.track,instrument,frame.id);
  if(!['drums','beat','jazzdrums'].includes(instrument)||p.hard)return false;
  return !!frame.id&&(frame.signalHeld||frame.signalExpired||
   !this.state.connection_lost&&now-this.received<.75&&p.device?.admitted&&p.row?.fresh&&frame.connected&&frame.fresh&&now*1000<frame.deadline);
 }
 tick(){
  if(!this.enabled)return;
  this.cue?.shaker?.tick(this.now(),track=>this.timing(this.now(),track));
  this.resonatorTracks=new Set();
  const now=this.now();if(this.directTrack){this.tickDirect(now);return;}
  if(this.referenceRhythm){this.tickReferenceRhythm(now);return;}
  if(this.voiceOnly){
   this.tickVoiceLayer(now,new Set());this.flush();
   this.publish('ready',this.voiceLayer?'One voice phrase · instruments stay stopped':'Voice phrase finished');
   if(!this.voiceLayer&&!this.sending&&!this.pending.length)this.stop();
   return;
  }
  const rhythmParams=rhythmKit(this.state.graph.graph.studio.traffic_kit);
  const mapsBurst=mapsBurstSettings();
  if(!this.mrt2Wanted&&mapsBurst.mrt2Trial)this.mrt2.retry=0;
  this.mrt2Wanted=mapsBurst.mrt2Trial;
  if(this.mrt2Wanted){mapsBurst.drumJourney=true;mapsBurst.enabled=true;}
  else if(this.mrt2.voice)this.mrt2.stop();
  const raveWanted=mapsBurst.drumJourney&&mapsBurst.liveRaveTimbres&&!mapsBurst.mrt2Trial;
  if(!raveWanted&&this.raveWanted)this.liveRave.stop();
  this.raveWanted=raveWanted;
  const mapsBurstActive=mapsBurst.enabled&&rhythmParams.combined_response==='packets'&&rhythmParams.packet_arrangement==='groove'&&rhythmParams.packet_mode==='fragments';
  if(mapsBurstActive)rhythmParams.maps_burst=mapsBurst;
  const mapsBurstKey=JSON.stringify(mapsBurstActive?{enabled:true,drumJourney:mapsBurst.drumJourney,mrt2Trial:mapsBurst.mrt2Trial,connectedActions:mapsBurst.connectedActions,musicalDrop:mapsBurst.musicalDrop}:null);
  if(this.mapsBurstKey!==undefined&&this.mapsBurstKey!==mapsBurstKey){for(const track of this.tracks.keys()){this.clear.add(track);this.cue?.release(track);this.mrt2.release(track);}this.tracks.clear();this.pending=[];this.mapsPrepared=false;}
  this.mapsBurstKey=mapsBurstKey;
  if(mapsBurstActive&&!this.mapsPrepared&&this.state.graph.graph.studio.assignments.includes('drums')){
   this.mapsPrepared=true;
   if(mapsBurst.drumJourney&&!mapsBurst.mrt2Trial)void this.cue?.prepareJourney?.().catch(e=>{this.cueError=e.message;this.mapsPrepared=false;});
   else if(!mapsBurst.drumJourney)void this.cue?.prepareMaps?.().catch(e=>{this.cueError=e.message;this.mapsPrepared=false;});
  }
  const drumSpace=loadDrumSpace(),spatialFrames=drumSpace.enabled?this.readSpatialMotion(now*1000):[];
  const raw=this.readMotion(now*1000).map(f=>this.params.motion_response===false?{...f,balance:.5,controlRate:0,controlLevel:0}:f),valid=new Set();
  this.signalBridges??=new Map();
  const frames=Array.from({length:5},(_,i)=>{
   const track=i+1,instrument=this.state?.graph?.graph?.studio?.assignments?.[i],motion=raw.find(f=>f.track===track);
   const distance=instrument==='jazzdrums'||trafficPlaying(this.state)||distanceDrums(instrument==='beat'?this.beatParams:this.params);
   const f=distance?drumDistanceFrame(this.state,track,instrument,now,this.received,drumSpace.enabled&&instrument==='drums'?spatialFrames.find(f=>f.track===track):motion):motion,p=musicPermission(this.state,track,instrument,f?.id);
   const bridge=this.signalBridges.get(track)||new SignalBridge();this.signalBridges.set(track,bridge);
   const fresh=!!f?.id&&p.device?.admitted&&p.row?.fresh&&f.connected&&f.fresh&&now*1000<f.deadline&&!this.state?.connection_lost&&now-this.received<.75;
   return bridge.observe(f,{...p,hard:p.hard||!['drums','beat','jazzdrums'].includes(instrument)||f?.simulation&&!this.auditionTracks?.has(track),fresh,now:now*1000,holdMs:1000*(instrument==='beat'?(this.beatParams.continuity_s??2):2)});
  }).filter(Boolean);
  const journeyPhoneCount=mapsBurst.drumJourney?frames.filter(f=>{
   const route=this.state.interaction?.routes?.find(r=>r.track===f.track);
   return this.state.graph.graph.studio.assignments[f.track-1]==='drums'&&
    (route?.label==='google_maps'||this.tracks.get(f.track)?.trafficAccents?.journey);
  }).length:0;
  for(const f of frames){
   if(!this.valid(f,now))continue;
   const instrument=this.state.graph.graph.studio.assignments[f.track-1],isBeat=instrument==='beat',distance=instrument==='jazzdrums'||trafficPlaying(this.state)||distanceDrums(isBeat?this.beatParams:this.params);
   const packetResponse=kitSettings(rhythmParams).combined_response==='packets'&&this.state.graph.graph.studio.traffic_drum_response==='combined';
   const traffic=trafficPlaying(this.state),trafficLevels=trafficDrumLevels(this.state),sustainResponse=trafficDrumSustain(this.state),directResponse=trafficDrumDirect(this.state),combinedResponse=trafficLevels&&this.state.graph.graph.studio.traffic_drum_response==='combined',mappedKit=combinedResponse||directResponse&&kitSettings(rhythmParams).engine==='mapped',burstResponse=trafficDrumBurst(this.state)||sustainResponse||combinedResponse;
   const selected=this.state.selectedSoundAssignments?.[f.track-1]??instrument;
   const outgoing=!f.simulation&&selected!==instrument;
   valid.add(f.track);let t=this.tracks.get(f.track);
   if(t&&(t.identity!==f.identity||t.instrument!==instrument||t.distance!==distance)){this.cue?.release(f.track);this.mrt2.release(f.track);this.clear.add(f.track);this.pending=this.pending.filter(e=>e.track!==f.track);this.tracks.delete(f.track);t=null;}
   if(instrument==='jazzdrums'){
    this.tickJazz(f,now,t,outgoing);continue;
   }
   let trafficSample=traffic&&!outgoing&&!f.signalHeld&&!f.signalExpired?trafficForInput(this.readTraffic(f.track,now),f.simulation):null;
   if(typeof trafficSample?.identity!=='string'||!trafficSample.identity.trim())trafficSample=null;
   const LevelClass=distance?DistanceDrumLevel:this.params.shake_mode==='build'?MovementLevel:GestureLevel;
   if(!t){t={track:f.track,identity:f.identity,instrument,distance,trafficLevels,burstResponse,sustainResponse,directResponse,combinedResponse,mappedKit,movement:combinedResponse?new TrafficDrumCombined(now):sustainResponse?new TrafficDrumSustain(now):burstResponse?new TrafficDrumBurst(now):trafficLevels?new TrafficDrumLevel(now):distance?new DistanceDrumLevel(instrument):isBeat?new ShakeBuild():new LevelClass(),lab:new DrumLab(),distanceTravel:new DrumDistanceTravel(),style:.5,near:distance&&Number.isFinite(f.closeness)?f.closeness:.5,nextBar:null,events:[],model:this.initialModel,lastCC:-Infinity,lastKickAt:-Infinity};this.tracks.set(f.track,t);}
   if(!distance&&!isBeat&&t.movement.constructor!==LevelClass){const level=t.movement.level;t.movement=new LevelClass();t.movement.identity=f.identity;t.movement.level=level;}
   // Scheduled piano notes become input when they actually sound, not when
   // the piano's look-ahead scheduler first announces them.
   const heard=this.onsets.findLast(e=>e.at<=now),stamp=heard?`${heard.at}:${heard.velocity}`:null;
   if(t.pianoStamp!==stamp){t.pianoStamp=stamp;if(this.params.piano_mode!=='off'){t.pianoDirty=true;t.replan=true;}}
   const timing=this.timing(now,f.track);
   const introParams=kitSettings(this.state.graph.graph.studio.traffic_kit);
   const manualIntro=this.state.drumSwitchAudition?.track===f.track&&this.state.drumSwitchAudition.phase==='playing';
   const routeSample=packetResponse?null:this.routeTransitions.read(f.track,now);
   const introEnabled=manualIntro||!!routeSample;
   let entry=this.intros.get(f.track);
   if(!entry||entry.identity!==f.identity||entry.instrument!==instrument||entry.enabled!==introEnabled||entry.seed!==introParams.intro_seed||entry.mode!==introParams.intro_mode){
    entry?.engine.cancelPending();entry={identity:f.identity,instrument,enabled:introEnabled,seed:introParams.intro_seed,mode:introParams.intro_mode,engine:new (introParams.intro_mode==='drop'?DrumDrop:DrumIntro)(now)};this.intros.set(f.track,entry);
   }
   t.packetResponse=packetResponse;
   t.intro=entry.engine;t.simulation=!!f.simulation;t.manualIntro=manualIntro;t.routeIntro=!!routeSample;
   const introEvents=t.intro.update(manualIntro?trafficSample:routeSample||trafficSample,now,timing,{...introParams,intro_enabled:introEnabled});
   const appRoute=this.state.interaction?.routes?.find(r=>r.track===f.track);
   const mapsOpening=instrument==='drums'&&packetResponse&&!manualIntro&&!outgoing&&!f.simulation&&appRoute?.selection_source==='app-title'&&appRoute.label==='google_maps';
   const phraseRoute=mapsBurstActive&&mapsBurst.drumJourney&&(mapsOpening||outgoing&&t.trafficAccents?.journey);
   if(!phraseRoute||f.signalHeld||outgoing)this.mrt2.release(f.track);
   if(t.phraseRoute&&!phraseRoute||f.signalHeld&&phraseRoute)this.cue?.releaseJourney?.(f.track);
   t.phraseRoute=phraseRoute;
   if(mapsOpening&&!phraseRoute)t.openingWindow??=new DrumOpeningWindow(now);else t.openingWindow=null;
   const liveMaps=!outgoing&&(rhythmParams.packet_mode==='maps'||mapsBurstActive)&&!trafficSample?.simulation?mapsDrumCues(this.state,f.track,now-this.received,phraseRoute&&mapsBurst.mrt2Trial):null;
   const opening=t.openingWindow?.filter(trafficSample,liveMaps,now);
   const rhythmTraffic=manualIntro||routeSample&&!t.intro.finished?null:opening?.traffic??trafficSample;
   if(t.timing&&(Math.abs(timing.beat-(t.timing.beat+(now-t.timing.at)*t.timing.bpm/60))>.1)){
    t.events=[];t.nextBar=null;t.lastCC=-Infinity;this.pending=this.pending.filter(e=>e.track!==f.track);this.clear.add(f.track);
   }
   retimeEvents(t.events,t.timing,timing);
   this.cue?.tempoMaps?.(f.track,timing.bpm);
   t.timing={bpm:timing.bpm,beat:timing.beat,at:now};
   const dt=Math.min(.1,now-(t.lastTick??now));
   if(distance){
    t.near=t.distanceTravel.update(f.closeness,dt,this.params.distance_release_s??0)??t.near;
    const target=drumSpace.enabled&&!isBeat?closeGenreStyle(t.near,f.balance,drumSpace.zone):this.params.distance_sound==='two'?.5:distanceDrumStyle(this.params.style,t.near);
    t.style=drumSpace.enabled&&!isBeat?t.style+(target-t.style)*(1-Math.exp(-dt/.2)):target;
   }else{
    const target=stylePosition(this.params.style,Number.isFinite(f.balance)?f.balance:t.style);
    t.style+=(target-t.style)*(1-Math.exp(-dt/.25));
    t.near+=((Number.isFinite(f.closeness)?f.closeness:t.near)-t.near)*(1-Math.exp(-dt/.22));
   }
   // Lock both distance and movement playing to the native Techno bank.
   // Explicit temporary kit auditions below remain available.
   if(drumSpace.enabled&&drumSpace.technoOnly&&!isBeat)t.style=.5;
   const kitTest=!isBeat?drumKitAudition(f.track,now):null;
   if(t.kitTest!==kitTest?.kit){this.clear.add(f.track);this.pending=this.pending.filter(e=>e.track!==f.track);this.cue?.release(f.track);t.testStep=null;t.lastCC=-Infinity;}
   t.kitTest=kitTest?.kit;
   if(kitTest)t.style=({funk:0,techno:.5,jazz:1})[kitTest.kit];
   t.balance=Number.isFinite(f.balance)?f.balance:null;
   t.lastTick=now;
   const reading=movementReading(this.state,raw.find(r=>r.track===f.track),now*1000,this.received*1000);
   const threshold=(isBeat?this.beatParams:this.params).shake_threshold??7;
   const before=t.movement.level;
   const shake=directResponse?false:burstResponse?t.movement.update(rhythmTraffic,now,timing,this.state.graph.graph.studio.traffic_burst_beats,rhythmParams):trafficLevels?t.movement.update(rhythmTraffic,now):distance?t.movement.update({...f,closeness:t.near}):isBeat?t.movement.update({...f,fresh:f.fresh&&now*1000<f.deadline&&this.state.graph.tracks?.find(r=>r.track===f.track)?.fresh},now,threshold,this.beatParams.build_s??5,this.beatParams.reset_s??1,this.beatParams.continuity_s??2):t.movement.update(f,now,threshold,LevelClass===GestureLevel?(this.params.light_shakes??3):(this.params.shakes_per_level??2),this.params.shake_window_s??1.5,this.params.strong_shake_threshold??14);
   if(!distance&&!isBeat&&this.params.level_mode==='fixed')t.movement.level=Math.round(clamp(this.params.manual_level??3,0,6));
   const referenceActive=!phraseRoute&&combinedResponse&&referenceProgression(rhythmParams);
   const handover=referenceActive?(t.referenceHandover??=new ReferenceLevelHandover()).update(t.movement.level,timing,now):null;
   t.playLevel=referenceActive?t.referenceHandover.level:t.movement.level;
   const upgraded=referenceActive?handover.changed&&t.playLevel>(t.referenceHandover.previous??0):t.movement.level>before;
   if(distance&&(referenceActive?handover.changed:t.movement.level!==before))t.replan=true;
   // A changing genre should reach the next unsent beat even within one level.
   // A small threshold and 200 ms interval keep receiver jitter from replanning.
   if(distance&&t.plannedStyle!=null&&Math.abs(t.style-t.plannedStyle)>=.025&&now-(t.lastStylePlan??-Infinity)>=.2)t.replan=true;
   if(f.signalExpired||isBeat&&!t.movement.active){
    if(!t.quiet){
     this.cue?.release(f.track);
     this.pending=this.pending.filter(e=>e.track!==f.track);t.fadeAt=now;t.fadeGain=t.lastGain??0;
    }
    // A real stop gets a short musical fade, not an instantaneous native mute.
    const fade=clamp((now-t.fadeAt)/.4),gain=Math.round(t.fadeGain*(1-fade*fade*(3-2*fade)));
    if(!t.quiet||fade<1)this.pending.push({type:'cc',track:f.track,cc:7,value:gain,at:now});
    if(fade>=1&&!t.faded){this.clear.add(f.track);this.pending.push({type:'cc',track:f.track,cc:7,value:0,at:now});t.faded=true;}
    t.quiet=true;t.events=[];t.nextBar=null;t.response=null;t.lastCC=-Infinity;continue;
   }
   t.quiet=false;t.faded=false;
   if(!phraseRoute)for(const event of introEvents)this.pending.push({...event,track:f.track});
   t.distortion=!opening?.holding&&this.params.motion_response!==false&&traffic&&!f.signalHeld&&!f.signalExpired?(t.trafficMovement??=new PianoMovement()).update(reading,now*1000):0;
   if(traffic){
    const answers=combinedResponse&&['answers','fills','pocket','probability','responsive'].includes(kitSettings(rhythmParams).combined_response);
    const expressive=combinedResponse&&kitSettings(rhythmParams).combined_response==='expressive';
    const arrival=combinedResponse&&kitSettings(rhythmParams).combined_response==='arrival';
    const response=(t.trafficAccents??=packetResponse?new PacketDrums(now):expressive?new BurstColours(now):arrival?new TrafficArrivalToms(now):answers?new TrafficDrumAnswers(now):mappedKit?new TrafficKit(now):directResponse?new TrafficDrumDirect(now):new TrafficDrumAccents(now)).take(rhythmTraffic,now,timing,rhythmParams,this.state.graph.graph.studio.overrides[f.track-1]||this.state.graph.graph.studio.shared,{combined:combinedResponse,...(packetResponse?{connected:!manualIntro&&!f.signalHeld&&!f.signalExpired,identity:f.identity,soundTail:outgoing,journeyRoute:mapsOpening,maps:opening?.maps??liveMaps,panningOpening:opening?.panning,mapsTest:mapsBurstActive&&!opening?.holding?mapsBurstTestCue(f.track,now):null,genreStyle:drumSpace.enabled&&!isBeat?t.style:.5}:{}),...(expressive?{level:originalLevel(t.playLevel,rhythmParams)}:{})})
     .map(e=>e.type!=='maps-journey'&&drumSpace.enabled&&!isBeat?genrePacketHit(e,t.style,{...timing,now}):e)
     .filter(e=>referenceActive&&t.referenceHandover.levelAt(e.at)>=7?discardReferenceBurst(t.trafficAccents,e,now):!t.sentPads?.has(e.note)||Math.abs(t.sentPads.get(e.note)-e.at)>=.08);
    if(response.length)t.response=response;
   }
   if(distance&&!traffic){
    const answer=(t.distanceGesture??=new DistanceDrumGesture()).update(reading,now*1000,timing.bpm);
    if(answer!==null)t.response=distanceDrumResponse({timing,now,index:answer,amount:this.params.shake_accent??.6})
     .filter(e=>!t.sentPads?.has(e.note)||Math.abs(t.sentPads.get(e.note)-e.at)>=.08);
   }
   if(shake&&!traffic){
    if(isBeat)t.kickBoostUntil=now+.55;
    t.response=isBeat?[{note:36,at:now,velocity:106,cue:true}]:shakeResponse({timing,now,amount:this.params.shake_accent??.6,style:t.style,kind:this.params.shake_sound??'style',upgraded,strong:t.movement.lastGesture?.strong});
    if(t.response.length)t.shakeBeat=timing.beat+(t.response[0].at-now)*timing.bpm/60;
    t.levelCue=levelUpCue({shake:shake&&!isBeat,upgraded,mode:this.params.level_mode,kind:this.params.shake_sound,timing,now,amount:this.params.cue_amount??.6});
    if(upgraded)t.upgradedUntil=now+1;
   }
   const bar=Math.floor(timing.beat/4);
   if(t.nextBar===null||t.nextBar<bar){t.events=[];t.nextBar=bar;this.clear.add(f.track);}
   while(timing.timeFor(t.nextBar*4)<now+.14){
    const b=t.nextBar++,level=t.playLevel;
    // Release lingering instrument voices just before the downbeat. Unlike
    // clearing a track, this keeps the preceding fill and future notes queued.
    // Packet grooves and expressive bursts drive the same native voices and
    // need this cleanup too, even while only the resting kick is playing.
    // Otherwise MIDI can continue while the native rack produces silence.
    if(!isBeat||timing.timeFor(b*4)-.005>now)t.events.push({type:'release',at:Math.max(now,timing.timeFor(b*4)-.005)});
    t.events.push(...this.barEvents(t,b,level,timing).filter(e=>e.at>=now-.025));
    if(!directResponse&&!combinedResponse&&b%2===0&&!t.generating)this.generate(t,timing,now);
   }
   if(upgraded||t.replan){
    t.replan=false;
    // Replace only unsent future beats, so the higher groove arrives within
    // one beat instead of waiting for the next bar. Keep timed voice releases.
    // Direct bursts must reach the next safe sixteenth, not wait a beat.
    // At release, remove unsent ornaments now; already sent notes may ring.
    const cut=referenceActive&&handover.changed&&handover.quantized?Math.max(now,handover.at):burstResponse?(t.movement.level<before?now+.091:timing.timeFor(Math.ceil((timing.beat+.1*timing.bpm/60)*4-1e-9)/4)):timing.timeFor(Math.ceil(timing.beat+.12*timing.bpm/60));
    t.events=t.events.filter(e=>e.cue||e.type==='release'||e.type==='level-cue'||e.at<cut);
    for(let b=bar;b<t.nextBar;b++){
     const replanned=this.barEvents(t,b,t.playLevel,timing).filter(e=>e.at>=cut);
     // A fill kick close to the pulse must join it, never suppress the next
     // foundation kick when continuing traffic changes the build level.
     if(combinedResponse&&['fills','pocket','probability','responsive','expressive'].includes(kitSettings(rhythmParams).combined_response)){
      const accents=t.events.filter(c=>c.cue&&c.at>=cut);
      t.events=t.events.filter(c=>!accents.includes(c));t.events.push(...replanned);
      if(t.trafficAccents instanceof BurstColours)t.events=makeSpace(t.events,accents);else queueCombinedAccents(t,accents);
     }else t.events.push(...replanned.filter(e=>!t.events.some(c=>c.cue&&c.note===e.note&&Math.abs(c.at-e.at)<.10)));
    }
   }
   if(t.response?.length){
    if(packetResponse)t.events.push(...t.response);
    else if(t.trafficAccents instanceof BurstColours)t.events=makeSpace(t.events,t.response);
    else if(t.trafficAccents instanceof TrafficArrivalToms)t.events.push(...t.response);
    else if(combinedResponse)queueCombinedAccents(t,t.response);else if(traffic)queueTrafficAccents(t,t.response);else queueShakeResponse(t,t.response);
    t.response=null;
   }
   if(t.levelCue){t.events.push(t.levelCue);t.levelCue=null;}
   if(t.trafficAccents instanceof TrafficDrumAnswers)t.events=t.trafficAccents.makeSpace(t.events);
   if(!directResponse&&!combinedResponse&&t.pianoDirty&&!t.generating&&now-(t.lastGenerate??-Infinity)>.5)this.generate(t,timing,now);
   // The optional DJ voice opens this phone's drums at its ending loop.
   // Keep the groove clock and traffic accumulation running during the lead-in.
   const voiceDrop=this.readVoiceDrop(f.track),voiceGainAt=at=>!voiceDrop||at>=voiceDrop.at?1:0;
   if(voiceDrop&&t.voiceDropId!==voiceDrop.id){
    t.voiceDropId=voiceDrop.id;t.voiceDropKicked=false;this.clear.add(f.track);this.cue?.release(f.track);
    this.pending=this.pending.filter(e=>e.track!==f.track);t.lastCC=-Infinity;
   }
   if(voiceDrop&&!t.voiceDropKicked&&Number.isFinite(voiceDrop.at)&&voiceDrop.at<=now+.09){
    if(voiceDrop.at>=now-.025&&!t.events.some(e=>e.note===36&&Math.abs(e.at-voiceDrop.at)<.045))t.events.push({type:'note',note:36,velocity:96,at:voiceDrop.at,length:.12});
    t.voiceDropKicked=true;t.lastCC=-Infinity;
   }
   const drive=trafficLevels?0:closeDrive(t.near,this.params.distance_amount??1);
   const kickPattern=closeKickPattern(this.params);
   (t.burstKickSource??=new BurstKickSource(now)).update(rhythmTraffic,now,timing,rhythmParams,kickPattern);
   if(t.kickPattern!==kickPattern){
    if(!kickPattern)for(const e of this.pending)if(e.track===f.track){delete e.kickSource;delete e.kickAccent;}
    if(kickPattern||t.kickPattern===true)this.pending.push({type:'kick-source',track:f.track,value:kickPattern?originalLevelCC(this.params.close_kick_quiet_db??-36):-1,at:now});
    t.kickPattern=kickPattern;
   }
   t.circleSample=rhythmTraffic;const mapsState=mapsBurstActive?t.trafficAccents?.status(now):null;
   if(mapsState&&!t.simulation&&!this.referenceRhythm&&!this.directTrack)this.circleNotes?.state('drums',f.track,this.state,{phrase:'drums/'+f.identity,
    phase:mapsState.phase,stage:mapsState.voiceEngaged?'Voice search':mapsState.activityFamily||'',strength:mapsState.searchEnergy??mapsState.energy,
    progress:mapsState.phase==='build'?mapsState.regularTension:Math.min(1,(mapsState.activitySeconds||0)/8),typing:mapsState.phase==='build',voice:mapsState.voiceEngaged,pan:t.balance},now);
   this.router.textures?.setDrumActivity?.(f.track,mapsState,now);
   this.cue?.transitionMaps?.(f.track,Math.max(mapsState?.voiceMix||0,mapsState?.rollingPanMix||0,mapsState?.currentMix||0),mapsState?.voiceGain??0);
   this.cue?.transitionMapsPan?.(f.track,mapsState?.rollingPanGain??0,mapsState?.rollingPanMix??0);
   this.cue?.transitionMapsChop?.(f.track,mapsState?.panningChopGain||0);
   this.cue?.transitionMapsPackets?.(f.track,mapsState?.packetLayerGain||0);
   this.cue?.transitionMapsCurrent?.(f.track,mapsState?.currentGain||0,mapsState?.currentMix||0);
   if(mapsState&&t.mapsGenre!==mapsState.genre){if(t.mapsGenre)this.cue?.cutMaps?.(f.track);t.mapsGenre=mapsState.genre;}
   if(mapsState)this.cue?.motionMaps?.(f.track,['build','search'].includes(mapsState.phase)?1:(mapsState.activityGain??0));
   if(now-t.lastCC>.05||t.depthPhase!==mapsState?.phase){
    // Send depth before this tick's drop note, so the first kick has its low body.
    const depth=mapsBurstActive?mapsDrumDepth(this.params,mapsBurst,mapsState?.phase):this.params;
    for(const [cc,value] of drumDepthCC(t.near,(drumSpace.enabled||kitTest)&&!isBeat?genreDrumDepth(depth,t.style):depth,rhythmParams))this.pending.push({type:'cc',track:f.track,cc,value,at:now});
    t.depthPhase=mapsState?.phase;
   }
   if(kitTest){
    // Twelve-second style-specific check through the real native kit. It does not
    // invent phone traffic, bypass mute/connection permission, or persist.
    t.events=t.events.filter(e=>e.kitCheck);
    const sec=60/timing.bpm;
    if(t.testStep==null)t.testStep=Math.ceil((timing.beat+.02/sec)*4);
    while(timing.timeFor(t.testStep/4)<now+.09){
     const step=t.testStep++,at=timing.timeFor(step/4),pos=((step%16)+16)%16;
     const notes=kitTest.kit==='techno'?(pos%2===0?[{note:pos%4===2?38:pos%8===4?41:36,velocity:96,length:.12}]:[]):genreDrumHits({genre:kitTest.kit,pos,bar:Math.floor(step/16),movement:.7,stage:3,progress:.7,phase:'regular'});
     for(const h of notes)if(at>=now-.025)t.events.push({type:'note',...h,kitCheck:true,...(kitTest.kit==='techno'?{}:{genre:kitTest.kit}),at:at+(h.offsetBeats||0)*sec});
    }
   }
   t.events=t.events.filter(e=>{
    if(phraseRoute&&!kitTest&&!['maps-journey','release','cc'].includes(e.type))return false;
    if(e.at>now+.09)return true;
    if(referenceActive&&e.traffic&&t.referenceHandover.levelAt(e.at)>=7)return discardReferenceBurst(t.trafficAccents,e,now);
    if(!['release','cc'].includes(e.type)&&!voiceGainAt(e.at))return false;
    if(!['release','level-cue','cc'].includes(e.type)){
     if(e.pulseFill){
      const velocity=Math.round(e.velocity*pulseFillGain(t.near,t.movement.level));
      if(velocity<=0)return false;
      e={...e,velocity};
     }
     const gain=e.type==='maps-journey'?1:t.intro.gainAt(e.at);if(gain<=0)return false;
     if(gain<1&&!t.intro.morph)e={...e,velocity:Math.max(1,Math.round(e.velocity*gain))};
    }
    if(e.type==='release'){
     // Keep the outgoing native tail under A's first recorded kick. Other bar
     // cleanups still run so the native rack cannot accumulate held voices.
     const rollingEntry=(mapsState?.rollingPanStart!==null&&mapsState?.rollingPanStart!==undefined&&Math.abs(e.at-timing.timeFor(mapsState.rollingPanStart))<.06)||mapsState?.voiceEngaged&&mapsBurst.voiceSource===5&&Math.abs(e.at-timing.timeFor(mapsState.voiceStartBeat))<.06;
     if(!rollingEntry&&this.voiceLayer?.track!==f.track&&(!t.intro.enabled||t.intro.finished))this.pending.push({type:'release',track:f.track,at:Math.max(now,e.at)});
    }
    else if(e.type==='level-cue'){if(e.at>=now-.025&&this.cue?.play({track:f.track,kind:e.kind,amount:e.amount,volume:this.params.volume??.65,delay:Math.max(0,e.at-now)}))t.lastCueAt=e.at;}
    else if(e.type==='cc'){this.pending.push({type:'cc',track:f.track,cc:e.cc,value:e.value,at:Math.max(now,e.at)});}
    else if(e.type==='bell'){if(e.at>=now-.025)this.cue?.playBell?.({track:f.track,note:e.note,velocity:e.velocity,colour:e.colour,colourAmount:e.colourAmount,volume:this.params.volume??.65,delay:Math.max(0,e.at-now)});}
    else if(e.type==='maps-selected-release')this.cue?.fadeMapsSelected?.(f.track,e.group,e.length,Math.max(0,e.at-now));
    else if(e.type==='maps-current-release')this.cue?.fadeMapsCurrent?.(f.track,e.length,Math.max(0,e.at-now));
    else if(e.type==='maps-pan-release')this.cue?.fadeMapsPan?.(f.track,e.length,Math.max(0,e.at-now));
    else if(e.type==='maps-voice-release')this.cue?.fadeMapsVoice?.(f.track,e.length,Math.max(0,e.at-now));
    else if(e.type==='maps-cut'){this.cue?.cutMaps?.(f.track,Math.max(0,e.at-now));if(!e.keepNative)this.pending.push({type:'release',track:f.track,at:Math.max(now,e.at)});}
    else if(e.type==='maps-journey'){
     if(mapsBurst.mrt2Trial && f.signalHeld && !outgoing)return false;
     if(mapsBurst.mrt2Trial && outgoing && !this.cue?.journeyPlaying?.has(f.track))return false;
     if(mapsBurst.mrt2Trial && !this.mrt2.failed && (this.mrt2.voice?.track??f.track)===f.track && !outgoing){
      if(e.at<now-.025)return false;
      this.mrt2.renew(this.cue,{...e,track:f.track,identity:f.identity,volume:(this.params.volume??.65)*voiceGainAt(e.at)});
      if(this.mrt2.voice?.ends>0)return false;
     }
     if(mapsBurst.mrt2Trial&&!this.cue?.journeyKit)void this.cue?.prepareJourney?.().catch(e=>{this.cueError=e.message;});
     if(e.at>=now-.025&&this.cue?.playJourney?.({...e,track:f.track,identity:f.identity,liveRave:this.raveWanted&&!outgoing?this.liveRave:null,phoneCount:journeyPhoneCount,volume:(this.params.volume??.65)*voiceGainAt(e.at),delay:Math.max(0,e.at-now)}))
      this.circleNotes?.drum({...e,track:f.track},this.state,now,{received:this.received,sample:t.circleSample,phrase:'drums/'+f.identity});
    }
    else if(e.type==='maps-sample'){if(e.at>=now-.025){const accepted=this.cue?.playMaps?.({...e,track:f.track,near:t.near,bpm:timing.bpm,volume:(this.params.volume??.65)*voiceGainAt(e.at),delay:Math.max(0,e.at-now)});
     if(accepted)this.circleNotes?.drum({...e,track:f.track},this.state,now,{received:this.received,sample:t.circleSample,phrase:'drums/'+f.identity,progress:mapsState?.regularTension});}}
    else if(e.type==='reference'){if(e.at>=now-.025)this.pending.push({type:'reference',track:f.track,note:e.note,velocity:e.velocity,length:e.length,...(e.pan===undefined?{}:{pan:e.pan}),at:Math.max(now,e.at),circleVisual:e});}
    else if(e.type==='bass'||e.type==='tone'){if(e.at>=now-.025)this.pending.push({type:e.type,track:f.track,note:e.note,velocity:e.velocity,length:e.length,at:Math.max(now,e.at),circleVisual:e});}
    else if(e.at>=now-.025){const burstAmount=(e.genre?0:t.burstKickSource.take(e,timing))*(e.backingGain===undefined?1:0);this.note(f.track,e.note,backingVelocity(this.voiceVelocity(e,e.genre?e.velocity:(e.preserveAccent?Math.min(122,Math.round(e.velocity*(1+.5*drive))):drumVelocity(e.velocity+(e.note===36&&now<t.kickBoostUntil?Math.round(14*(this.params.shake_accent??.6)):0),drive))*(distance&&!trafficLevels?distanceDrumEnergy(t.near).velocity:1),t.style),e),e.at,now,t.trafficAccents instanceof BurstColours||packetResponse?e.length:undefined,e.genre?undefined:closeKickOriginal(e,timing,this.params,burstAmount),burstAmount>0,e);if(e.note===36)t.lastKickAt=e.at;(t.sentPads??=new Map()).set(e.note,e.at);}
    return false;
   });
   if(now-t.lastCC>.05){
    t.lastCC=now;

    if(this.voiceLayer?.track===f.track){/* The manual phrase owns only this voice branch. */}
    else if(t.intro.enabled){
     const morph=t.intro.controlsAt(now);
     // Each phone owns its intro controls; gain automation also works when a
     // VRAC pad has velocity-to-volume disabled. The ordinary kit is separate.
     for(const [cc,value] of [...(t.intro.morph?[[92,Math.round(127*morph.drumify)],[93,Math.round(127*((morph.pitch??(1-3*morph.pitchProgress))+12)/24)],...(morph.sampleStart===undefined?[]:[[95,Math.round(127*morph.sampleStart)]])]:[]),[94,gainCC(t.intro.morph?morph.voiceGain:.7)]])
      this.pending.push({type:'cc',track:f.track,cc,value,at:now});
    }else if(t.introControls){
     this.pending.push({type:'cc',track:f.track,cc:94,value:0,at:now});
    }
    t.introControls=t.intro.enabled;
    const expression=drumExpression({near:t.near,style:t.style,volume:(this.params.volume??.65)*(isBeat?(this.beatParams.volume??1):1)*(1-Math.max(mapsState?.currentMix||0,mapsState?.rollingPanMix||0,mapsState?.voiceNative?(mapsState.nativeVoiceMix??mapsState.voiceMix??0):(mapsState?.voiceFilter||0))),length:this.params.length??.45,amount:distance?1:this.params.distance_amount??1,colour:this.params.filter_amount??.7,palette:this.params.far_palette??'warm',motion:Math.exp(-(now-t.movement.lastTrigger)/.18)*(this.params.shake_accent??.6),distanceMode:distance,closeGenres:(drumSpace.enabled||!!kitTest)&&!isBeat,twoEndpoint:this.params.distance_sound==='two',closeSound:this.params.close_sound,blendStart:this.params.distance_blend_start,blendCurve:this.params.distance_blend_curve,beatGain:(t.intro.morph?t.intro.gainAt(now):1)*voiceGainAt(now+.1),outputGain:packetResponse&&rhythmParams.packet_arrangement==='groove'?2:1});
    const soundLevel=combinedResponse?0:isBeat?t.movement.musicalLevel:t.movement.level;
    const labTone=t.lab.tone(timing.beat,soundLevel,t.style,this.params,expression,t.shakeBeat);
    const soundContext={level:soundLevel,instrument:trafficLevels?'drums':instrument,style:t.style,distance:distance?1-expression.distance:expression.distance,colour:this.params.filter_amount??.7,attack:Math.exp(-Math.max(0,now-t.lastKickAt)/.09)};
    const baseTone=this.params.auto_sound===false||this.params.lab_bypass?labTone:closeBattleTone(technoLevelTone(labTone,soundContext),soundContext);
    const trafficTone=distance&&!traffic?drumTrafficTone(baseTone,f.fresh?f.networkBurst:0):baseTone;
    const tone=mapsState?.voiceFilter>0?{...trafficTone,cc:trafficTone.cc.map(([cc,v])=>[cc,cc===74?Math.round(v*(1-.85*mapsState.voiceFilter)):v])}:trafficTone;
    t.tone=tone.amount;t.techno=tone.techno||0;t.soundGesture=packetResponse?`${packetDrumLabel(rhythmParams)} · ${rhythmParams.packet_arrangement==='groove'?'packet-shaped groove':'no backing beat'}`:combinedResponse?`Combined beat · level ${t.movement.level}/${kitSettings(rhythmParams)[kitSettings(rhythmParams).combined_response==='expressive'?'expressive_max_level':'combined_max_level']} · traffic colours the pulse`:mappedKit?'Traffic kit · byte strength chooses voice and tom pitch · quiet has no new hits':directResponse?'Original traffic-only · alternating directions · quiet has no new hits':sustainResponse?`Traffic level ${t.movement.level} · ${t.movement.sustained.toFixed(1)}s continuing · distance keeps the blend`:burstResponse?`${drumBurstLabel(t.movement.level)} · ${this.state.graph.graph.studio.traffic_burst_beats||1} beat response · distance keeps the blend`:distance?`${trafficLevels?'Traffic':'Distance'} level ${t.movement.level} · ${this.params.style==='funk'?'techno → funk / close Instagram':'far techno / close Instagram'}${this.params.auto_sound===false?' · manual tone':''}`:this.params.auto_sound===false?'Manual tone · genre and distance still follow movement':tone.gesture||(this.params.lab_bypass?'Original kit tone (A/B)':expression.distance<=.25?'Far message palette · original effects':`${styleName(t.style)} kit · level-shaped close effects`);t.soundControls=this.params.auto_sound===false?[]:tone.cc.filter(([cc])=>[74,71,76,75].includes(cc)&&(cc!==75||this.params.auto_mix!==false)).map(([cc,value])=>[{74:"Filter",71:"Resonance",76:"Length",75:"BattleFX wet"}[cc],cc===75?4+41*value/127:value/127*100]);
    for(const [cc,value] of tone.cc.filter(([cc])=>(cc!==75||this.params.auto_mix!==false)&&(drumRoutingCC(cc)||this.params.auto_sound!==false))){if(cc===7)t.lastGain=value;this.pending.push({type:'cc',track:f.track,cc,value,at:now});}
    // Always restore zero warmth outside techno/optional tone processing; a
    // previous high level or saved native value must not colour jazz or far drums.
    if(traffic)this.pending.push({type:'cc',track:f.track,cc:88,value:Math.round(127*(t.distortion||0)*((drumSpace.enabled||kitTest)&&!isBeat?Math.max(.05,1-Math.abs(t.style-.5)*2*(t.style<.5?.75:.95)):1)),at:now});
    const toneActive=this.params.auto_sound!==false;
    if(toneActive||t.toneWasActive)this.pending.push({type:'cc',track:f.track,cc:87,value:toneActive?tone.drive:0,at:now});t.toneWasActive=toneActive;
    const chopActive=!directResponse&&!combinedResponse&&this.params.chop_enabled&&this.params.chop_mode!=='notes'&&!this.params.lab_bypass&&t.movement.level>=(this.params.method_start??3)&&(!linkedSound(this.params,t.movement.level)||t.movement.level>=3);
    if(t.chopWasActive&&!chopActive){
     t.events=t.events.filter(e=>e.type!=='cc'||![84,85,86].includes(e.cc));
     this.pending=this.pending.filter(e=>e.track!==f.track||e.type!=='cc'||![84,85,86].includes(e.cc));
     this.pending.push({type:'cancel-chop',track:f.track,at:now});
    }t.chopWasActive=chopActive;
   }
  }
  for(const [track,t] of this.tracks)if(!valid.has(track)){t.intro?.cancelPending();this.cue?.release(track);this.mrt2.release(track);this.tracks.delete(track);this.clear.add(track);this.pending=this.pending.filter(e=>e.track!==track);if(t.instrument==='beat')this.pending.push({type:'cc',track,cc:7,value:0,at:now});}
  this.resonatorTracks=valid;
  this.tickVoiceLayer(now,valid);
  this.flush();
  if(!this.lastStatus||now-this.lastStatus>.2){this.lastStatus=now;this.publish(this.modelError?'error':'ready',this.modelError||(valid.size?'Browser drums ready':distanceDrums(this.params)||distanceDrums(this.beatParams)?'Waiting for a fresh phone distance reading':'Waiting for fresh Wi-Fi phone movement'));}
 }
 tickJazz(f,now,t,outgoing=false){
  const params={...JAZZ_DEFAULTS,...this.state.graph.graph.nodes.find(n=>n.id==='jazzdrums')?.params},timing=this.timing(now,f.track);
  if(!t){
   t={track:f.track,identity:f.identity,instrument:'jazzdrums',distance:true,engine:new JazzDrums(),movement:{level:0,progress:0},lastCC:-Infinity,near:f.closeness,style:params.style==='jazz'?1:0};
   this.tracks.set(f.track,t);this.clear.add(f.track);this.cue?.release(f.track);
   this.pending.push({type:'kick-source',track:f.track,value:-1,at:now},{type:'cancel-chop',track:f.track,at:now});
  }
  if(f.signalExpired){
   if(!t.quiet){t.fadeAt=now;t.fadeGain=t.lastGain??0;this.pending=this.pending.filter(e=>e.track!==f.track);t.engine.reset();}
   const fade=Math.max(0,1-(now-t.fadeAt)/.4);
   if(!t.quiet||fade>0)this.pending.push({type:'cc',track:f.track,cc:7,value:scaleGainCC(t.fadeGain,fade),at:now});
   if(!t.faded&&fade===0){this.clear.add(f.track);this.pending.push({type:'cc',track:f.track,cc:7,value:0,at:now});t.faded=true;}
   t.jazz={...t.jazz,signal:'expired'};t.soundGesture='Input lost · fading out';
   t.quiet=true;t.lastCC=-Infinity;return;
  }
  t.quiet=false;t.faded=false;t.simulation=!!f.simulation;
  // The old groove can finish its fade. Only the selected instrument receives
  // fresh app cues, so a Spotify exit cannot restart the old drummer as Maps.
  const spotify=outgoing?{selected:t.jazz?.app==='spotify',source:t.jazzSource}:
   !f.simulation?spotifyJazzInput(this.state,f.track,now,this.received):{selected:false};
  const source=spotify.selected?spotify.source:'maps-or-packets';
  if(t.jazzSource!==undefined&&t.jazzSource!==source){t.engine.reset();this.pending=this.pending.filter(e=>e.track!==f.track||e.type!=='note');}
  t.jazzSource=source;
  const sample=!outgoing&&!f.signalHeld?(spotify.selected?spotify.sample:trafficForInput(this.readTraffic(f.track,now),f.simulation)):null;
  const cue=!outgoing&&!f.simulation&&!f.signalHeld?(spotify.selected?spotify.cue:mapsDrumCues(this.state,f.track,now-this.received)):null;
  const notes=t.engine.take(sample,now,timing,params,cue,{held:!!f.signalHeld});
  t.near=Number.isFinite(f.closeness)?f.closeness:.5;t.balance=f.balance;t.style=t.engine.genre==='jazz'?1:0;t.circleSample=sample;
  t.jazz={...t.engine.status(),signal:f.signalHeld?'held':'live'};t.movement={level:Math.round(t.jazz.progress*3),progress:t.jazz.progress};
  if(spotify.selected){t.jazz.app='spotify';if(t.jazz.phase==='build')t.jazz.stage='Spotify browsing · snare buildup';else if(t.jazz.phase==='drop'||t.jazz.phase==='search')t.jazz.stage=t.jazz.stage.replace('Search solo','Playback-control solo');}
  t.soundGesture=`${t.engine.genre==='jazz'?'Jazz swing':'Funk pocket'} · ${t.jazz.stage}${f.signalHeld?' · brief input gap; holding base':''}`;
  if(now-t.lastCC>.05||t.sentGenre!==t.engine.genre){
   // Route only the selected native kit. Explicit zeroes release every
   // Techno/message/deep-bass branch that this phone may have used before.
   for(const [cc,value] of jazzDrumControls(params,t.near,t.engine.genre)){this.pending.push({type:'cc',track:f.track,cc,value,at:now});if(cc===7)t.lastGain=value;}
   t.lastCC=now;t.sentGenre=t.engine.genre;
  }
  // Do not duplicate these hits into the close Message/Techno note range.
  for(const e of notes)this.pending.push({type:'note',track:f.track,note:e.note,velocity:e.velocity,at:Math.max(now,e.at),length:e.length,classicOnly:true,circleVisual:{...e,service:spotify.selected?'spotify':'google_maps'}});
  if(!f.simulation)this.circleNotes?.state('drums',f.track,this.state,{service:spotify.selected?'spotify':'google_maps',phrase:'jazzdrums/'+f.identity,phase:t.jazz.phase==='regular'&&t.jazz.energy>.08?'bursts':t.jazz.phase,stage:t.jazz.stage,strength:t.jazz.energy,progress:t.jazz.progress,typing:t.jazz.phase==='build',voice:t.jazz.phase==='voice',pan:t.balance},now);
 }
 voiceVelocity(event,value,style){
  // Cymbal trim is applied after proximity drive, so coming closer cannot
  // defeat it. The continuous control leaves techno/funk at their old default.
  if([2,3,7,8].includes(event.voice))value*=clamp((this.params.cymbal_level??.5)*2,0,2)*(styleFamily(style)==='jazz'?.68:1);
  return Math.round(clamp(value,1,122));
 }
 barEvents(track,bar,level,timing){
  if(track.phraseRoute)return [];
  if(track.combinedResponse){
   track.plannedStyle=track.style;track.lastStylePlan=this.now();
   const kit=this.state.graph.graph.studio.traffic_kit;
   // A fade needs an audible destination. During the authored handover keep
   // the sparse starting pulse present; ordinary quiet skips resume afterward.
   const opening=track.intro?.morph&&track.intro.enabled&&!track.intro.finished;
   level=track.referenceHandover?.levelForBar(bar,level)??level;
   return combinedBar(bar,level,timing,opening?{...kit,probability_idle_skip:0}:kit);
  }
  if(track.directResponse){track.plannedStyle=track.style;track.lastStylePlan=this.now();return [];}
  track.plannedStyle=track.style;track.lastStylePlan=this.now();
  if(track.instrument==='beat')level=track.movement.musicalLevel;
  const energy=track.distance&&!track.trafficLevels?distanceDrumEnergy(track.near).ornaments:1;
  const mode=this.params.piano_mode??'model',follow=mode==='off'?0:(this.params.piano_follow??.7)*energy;
  const input=grooveInputDetails(this.onsets,{now:this.now(),bpm:timing.bpm,origin:timing.origin,style:track.style,follow,backbone:this.params.backbone??'genre'});
  const options={bar,level,continuous:!!track.burstResponse,style:track.style,model:track.model,backbone:this.params.backbone??'genre',variation:(this.params.variation??.65)*energy,humanize:this.params.humanize,seed:track.track*1741,near:track.trafficLevels?.5:track.near,distanceAmount:track.trafficLevels?0:this.params.distance_amount??1,modelAmount:(this.params.model_amount??.65)*energy,modelThreshold:this.params.model_threshold??.5,pianoSpace:(this.params.piano_space??.75)*(mode==='model'?1:follow),fillAmount:(this.params.fill_amount??.45)*energy,piano:follow>0?input.piano:null};
  const music=this.state?.graph?.graph?.studio;const key=music?.overrides?.[track.track-1]?.root??music?.shared?.root??9;
  const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];const root=typeof key==='string'?Math.max(0,names.indexOf(key)):key;
  const usePiano=this.params.bass_harmony==='piano'&&this.pianoPitch&&this.now()-this.pianoPitch.at<8;
  const result=(track.lab??=new DrumLab()).compose(options,this.params,{root:usePiano?this.pianoPitch.note:root,source:usePiano?'piano low note':'key'});
  const focused=this.params.clean_mix?focusDrums(result.events,{level,style:track.style,snares:this.params.snare_amount??.35}):result.events;
  const response=accompanyPiano(focused,{piano:input.piano,mode,amount:follow,level,style:track.style,bar});
  const events=response.events,baseline=composeBar({...options,modelAmount:0});
  track.plan={bar,level,style:styleName(track.style),events,baseline,model:track.model,input:track.modelInfo??null,pianoInput:input,pianoMode:mode,answers:response.answers,at:this.now(),lab:result,phrase:result.active.length?result.phrase:level>=3?(bar%8===7?'Breath → drop':bar%8===6?'Build':bar%8===0?'Drop':'Groove'):bar%4===3?'Phrase answer':'Groove'};
  return [...events,...result.bass,...result.controls.map(e=>({...e,type:'cc'}))].map(e=>({...e,at:timing.timeFor(bar*4+e.beat)}));
 }
 note(track,note,velocity,at,now,length,kickSource,kickAccent=false,circleVisual=null){
  const existing=this.pending.find(e=>e.type==='note'&&e.track===track&&e.note===note&&Math.abs(e.at-at)<.045);if(existing){existing.velocity=Math.max(existing.velocity,velocity);if(circleVisual?.traffic)existing.circleVisual=circleVisual;return;}
  this.pending.push({type:'note',track,note,velocity,...(circleVisual?{circleVisual}:{}),length:Number.isFinite(length)?Math.max(.03,Math.min(.3,length)):.04+(this.params.length??.45)*.25,at:Math.max(now,at),...(kickSource===undefined?{}:{kickSource}),...(kickAccent?{kickAccent:true}:{})});
 }
 async generate(track,timing,now){
  const studio=this.state?.graph?.graph?.studio;
  const fixed=trafficDrumLevels(this.state)&&['combined','direct'].includes(studio?.traffic_drum_response);
  if(!this.enabled||this.tracks.get(track.track)!==track||track.combinedResponse||track.directResponse||fixed||(this.params.model_amount??.65)<=0){track.pianoDirty=false;return;}
  if(track.generating)return;
  track.generating=true;track.pianoDirty=false;track.lastGenerate=now;const epoch=this.epoch,version=this.parameterVersion;
  const current=()=>this.enabled&&epoch===this.epoch&&version===this.parameterVersion&&this.tracks.get(track.track)===track;
  try{
   const info=grooveInputDetails(this.onsets,{now,bpm:timing.bpm,origin:timing.origin,style:track.style,follow:this.params.piano_mode==='off'?0:this.params.piano_follow,backbone:this.params.backbone??'genre'});
   const groove=info.groove;
   const result=await this.api.request('/api/drums',{action:'generate',groove},{timeoutMs:45000});
   if(current()){track.model=result;track.modelInfo=info;track.replan=true;this.modelError=null;}
  }catch(e){if(current()){this.modelError=e.message;this.publish('error',e.message);}}
  finally{track.generating=false;}
 }
 flush(now=this.now()){
  if(this.sending||(!this.pending.length&&!this.clear.size&&now-(this.lastSend??0)<.15))return;
  this.pending=orderPending(this.pending,now);
  const beyondHorizon=this.pending.findIndex(e=>e.at>now+.5);
  const count=Math.min(160,beyondHorizon<0?this.pending.length:beyondHorizon);
  if(!count&&!this.clear.size&&now-(this.lastSend??0)<.15)return;
  const observerAt=Date.now(),acceptedBatch=this.pending.splice(0,count);
  const epoch=this.epoch,events=acceptedBatch.map(({at,circleVisual,...e})=>({...e,...(e.type==='cc'&&e.cc===7?{value:scaleGainCC(e.value,this.readRouteGain?.(e.track,at)??1)}:{}),delay:clamp(at-now,0,.5)}));
  const clear=[...this.clear];this.clear.clear();this.sending=true;this.lastSend=now;
  const harmonies=this.readResonator?resonatorHarmonies(this.state,this.resonatorTracks,this.readResonator):null;
  const frames=this.readSpatialMotion?.(now*1000)||[],assignments=this.state?.graph?.graph?.studio?.assignments||[];
  const details=Array.from({length:5},(_,i)=>{const track=i+1,assignment=this.referenceRhythm?.track===track?'drums':assignments[i];const c=detailControl(this.router.settings,assignment,this.detailPositions.read(track,frames,now*1000));return {track,position:c.detailPosition,amount:c.detailAmount};}).filter(p=>p.amount>0);
  this.api.request('/api/drums',{action:'batch',sent_at_ms:observerAt,details,owner:this.owner,sequence:++this.sequence,events,clear,...(harmonies?{harmonies}:{}),...(this.audition?{audition:this.audition}:{})},{timeoutMs:2500})
   .then(()=>{if(epoch!==this.epoch||!this.enabled||this.referenceRhythm||this.directTrack||this.voiceLayer)return;
    const elapsed=(Date.now()-observerAt)/1000;
    for(let i=0;i<events.length;i++){const e=events[i];if(e.delay-elapsed<-.18)continue;
     this.circleNotes?.drum({...e,delay:Math.max(0,e.delay-elapsed)},this.state,this.now(),{source:acceptedBatch[i].circleVisual||acceptedBatch[i],received:this.received,sample:this.tracks.get(e.track)?.circleSample,phrase:'drums/'+this.tracks.get(e.track)?.identity});}
   }).catch(e=>{if(epoch===this.epoch){this.stop();this.publish('error',e.message);}}).finally(()=>{this.sending=false;});
 }
 finishOpeningAudition(track){
  this.intros.get(track)?.engine.cancelPending();this.intros.delete(track);this.tracks.delete(track);this.clear.add(track);
  this.pending=this.pending.filter(event=>event.track!==track);
 }
 shakePercussion(track,settings){
  if(!this.enabled||!this.cue?.shaker)return {message:'Waiting for drums'};
  const now=this.now(),assignment=this.state.graph.graph.studio.assignments[track-1],params=this.state.graph.graph.nodes.find(n=>n.id===assignment)?.params;
  if(!['drums','beat','jazzdrums'].includes(assignment)||musicPermission(this.state,track,assignment).hard||!this.tracks.has(track))return {message:'Waiting for this phone’s drum groove'};
  if(this.tracks.get(track).openingWindow?.active(now))return {blocked:true,message:'Beat opening · shake after four seconds'};
  const ok=this.cue.shaker.start(track,settings,now,this.timing(now,track),drumVolume(params?.volume??this.params?.volume??.65));
  return {message:ok?'Perkons shaker · playing over the beat':this.cue.shakerError||'Shaker samples loading'};
 }
 async previewCue(track=2){const epoch=this.epoch;await this.cue?.start();if(epoch!==this.epoch)return;return this.cue?.play({track,preview:true,kind:this.params?.shake_sound==='rattle'?'rattle':'message',amount:this.params?.cue_amount??.6,volume:this.params?.volume??.65});}
 stop(message='Drums stopped'){
  this.mrt2.stop();this.mrt2Wanted=false;this.liveRave.stop();this.raveWanted=false;
  this.circleNotes?.clear('drums');
  this.resonatorTracks=new Set();this.detailPositions.clear();
  const wanted=this.enabled||this.starting,owner=this.owner;
  this.referenceRhythm=null;this.voiceLayer=null;this.voiceOnly=false;this.directTrack=null;this.directOpened=false;this.directReadyAt=null;this.directRetried=false;this.intros.clear();
  this.routeTransitions.active.clear();
  this.cue?.stop();this.epoch++;this.audition=null;this.auditionKey=null;this.auditionPending=null;this.auditionTracks=new Set();this.enabled=false;this.starting=false;this.ticker?.terminate();this.ticker=null;this.tracks.clear();this.signalBridges?.clear();this.pending=[];this.clear.clear();
  if(wanted)void this.lifecycle(()=>this.api.request('/api/drums',{action:'stop',owner})).catch(()=>{});this.publish('off',message);
 }
 publish(state,message){this.onStatus({state,message,enabled:this.enabled,referenceRhythm:this.referenceRhythm?.status(this.now())||null,voiceLayer:this.voiceLayer?{track:this.voiceLayer.track,playing:this.voiceLayer.started!==null}:null,directTrack:this.directTrack||null,cueError:this.cueError,params:this.params,piano:{onsets:this.onsets.length,lastAge:this.onsets.length?Math.max(0,this.now()-this.onsets.at(-1).at):null},tracks:[...this.tracks.values()].map(t=>({track:t.track,instrument:t.instrument,mrt2Prepared:this.mrt2Wanted&&this.cue?.journeyPlaying?.has(t.track),raveStatus:this.mrt2Wanted&&(this.mrt2.voice?.track??t.track)===t.track?this.mrt2.status:this.raveWanted?this.liveRave.status(t.track,this.cue?.journeyPlaying?.get(t.track)?.buffer):'Prepared RAVE phrases',jazz:t.jazz||null,trafficLevels:t.trafficLevels,burstResponse:t.burstResponse,sustainResponse:t.sustainResponse,directResponse:t.directResponse,combinedResponse:t.combinedResponse,packetResponse:t.packetResponse,maxLevel:kitSettings(this.state?.graph?.graph?.studio?.traffic_kit)[kitSettings(this.state?.graph?.graph?.studio?.traffic_kit).combined_response==='expressive'?'expressive_max_level':'combined_max_level'],intro:t.intro?{values:t.intro.controlsAt(this.now()),stage:t.intro.stage,progress:t.intro.progress,enabled:t.intro.enabled,simulation:t.simulation,manual:t.manualIntro,route:t.routeIntro}:null,kit:t.mappedKit?{...t.trafficAccents?.status(this.now()),kick:t.burstKickSource?.status(this.now(),this.params)}:null,burstBeats:this.state?.graph?.graph?.studio?.traffic_burst_beats||1,active:t.instrument!=='beat'||t.movement.active,level:t.movement.level,playingLevel:t.referenceHandover?.levelAt(this.now())??t.movement.level,progress:t.movement.progress,required:t.movement.required,window:t.movement.window,sustained:t.movement.sustained,upgraded:this.now()<t.upgradedUntil,near:t.near,balance:t.balance,kitTest:t.kitTest||null,generating:!!t.generating,lastCueAge:t.lastCueAt==null?null:this.now()-t.lastCueAt,plan:t.plan,tone:t.tone||0,soundGesture:t.soundGesture,soundControls:t.soundControls,modelAge:t.modelInfo?this.now()-t.modelInfo.at:null,label:t.packetResponse?packetDrumLabel(kitSettings(this.state?.graph?.graph?.studio?.traffic_kit)):t.combinedResponse&&kitSettings(this.state?.graph?.graph?.studio?.traffic_kit).combined_response==='expressive'?(referenceProgression(this.state?.graph?.graph?.studio?.traffic_kit)?referenceLabels[t.referenceHandover?.levelAt(this.now())??t.movement.level]:EXPRESSIVE_LABELS[t.movement.level]):t.directResponse?(this.now()-(t.trafficAccents?.lastHit??-Infinity)<.4?'Traffic hits':'Waiting for traffic'):t.sustainResponse?LEVELS[t.movement.level]:t.burstResponse?drumBurstLabel(t.movement.level):t.instrument==='beat'&&!t.trafficLevels?['Ready','Pulse','Groove','Drive','Full groove'][t.movement.level]:LEVELS[t.movement.level],style:styleName(t.style)}))});}
 destroy(){this.stop();this.circleNotes?.close();this.channel?.close();}
}
