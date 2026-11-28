import {playHandpan,handpanMaterial} from './maps-handpan-audio.js';
import {drumVolume} from './instrument-levels.js';
import {fromBase64} from './string-audio.js';
import {followTempo,retimeVoice} from './tempo-voice.js';
import {playCarbon} from './maps-carbon-audio.js';
import {playSelected,fadeSelected} from './maps-selected-audio.js';
import {loadCurrentAudio,playCurrent,setCurrentGains,fadeCurrent} from './maps-current-audio.js';
import {mapsBurstSettings} from './maps-burst-settings.js';
import {panningRollHighpass} from './maps-panning-roll.js';
import {playPanningChop} from './maps-panning-chop-audio.js';
import {playCVoice} from './maps-c-voice.js';
import {playVoiceKick} from './maps-voice-kick.js';
import {playRecordedVoice} from './maps-recorded-voice.js';
import {playPanningTreatment} from './maps-panning-treatment.js';
import {playReferenceVoice} from './maps-reference-voice.js';
import {playPacketGlass} from './maps-packet-glass.js';
import {playTypingGlass} from './maps-typing-glass.js';
import {playRole} from './maps-role-audio.js';
import {playLiveSaw} from './maps-live-saw.js';
import {playDropBass} from './maps-drop-audio.js';
// Cancelling an unfinished attack removes its ramp endpoint. Hold the
// currently sounding gain first so replacing bass notes cannot reset it to zero.
export function releaseMapsVoice(voice,at,tau,tail){
 const gain=voice.gain.gain;
 if(voice.at>=at){gain.cancelScheduledValues(at);gain.setValueAtTime(0,at);}
 else if(gain.cancelAndHoldAtTime)gain.cancelAndHoldAtTime(at);
 else{const level=gain.value;gain.cancelScheduledValues(at);gain.setValueAtTime(level,at);}
 gain.setTargetAtTime(0,at,tau);
 try{voice.source.stop(at+tail);}catch{}
}
export class MapsBurstAudio {
 constructor(context,router){this.context=context;this.router=router;this.buffers=new Map();this.voices=new Set();this.outputs=new Map();this.spaces=new Map();this.motionOutputs=new Map();this.transitions=new Map();this.voiceOutputs=new Map();}
 async load(){
  return this.loading??=(async()=>{
   const {MAPS_BURST_AUDIO}=await import('./maps-burst-samples.js');
   const {MAPS_ROLE_AUDIO}=await import('./maps-role-samples.js');
   const {TYPING_GLASS_AUDIO}=await import('./maps-typing-glass-sample.js');
   const {MAPS_PERKONS_AUDIO}=await import('./maps-perkons-samples.js');
   const {REFERENCE_RECORDINGS}=await import('./maps-reference-recordings.js');
   const {A_CLEAN_RECORDINGS}=await import('./maps-a-clean-samples.js');
   const {A_RECORDINGS}=await import('./maps-a-recordings.js');
   const rollingRecordings=Object.fromEntries(Object.entries(A_RECORDINGS).filter(([name])=>name.startsWith('aPulse')));
   const {SELECTED_MAPS_AUDIO}=await import('./maps-selected-samples.js');
   const {CARBON_AUDIO}=await import('./maps-carbon-samples.js');
   for(const [name,data] of Object.entries({...MAPS_BURST_AUDIO,...MAPS_PERKONS_AUDIO,...MAPS_ROLE_AUDIO,...REFERENCE_RECORDINGS,...A_CLEAN_RECORDINGS,...rollingRecordings,...SELECTED_MAPS_AUDIO,...CARBON_AUDIO,typingGlass:TYPING_GLASS_AUDIO})){
    const bytes=fromBase64(data);
    this.buffers.set(name,await this.context.decodeAudioData(bytes.buffer));
   }
   handpanMaterial(this.context,0);handpanMaterial(this.context,1);
   if(mapsBurstSettings().shiftingCurrent)await this.loadCurrent();
  })().catch(e=>{this.loading=null;throw e;});
 }
 loadCurrent(){return loadCurrentAudio(this);}
 setCurrentGains(track,melody,bed,delay=0){setCurrentGains(this,track,melody,bed,delay);}
 fadeCurrent(track,seconds,delay=0){fadeCurrent(this,track,seconds,delay);}
 fadeSelected(track,group,seconds,delay=0){fadeSelected(this,track,group,seconds,delay);}
 output(track){
  if(!this.outputs.has(track)){
   const ctx=this.context,out=ctx.createGain(),filter=ctx.createBiquadFilter(),mix=ctx.createGain(),guard=ctx.createDynamicsCompressor();
   filter.type='highpass';filter.frequency.value=20;filter.Q.value=.65;
   guard.threshold.value=-12;guard.knee.value=6;guard.ratio.value=4;guard.attack.value=.004;guard.release.value=.16;
   out.connect(filter);filter.connect(mix);mix.connect(guard);this.router.connectPhone(ctx,guard,track,{traffic:false});this.outputs.set(track,out);this.transitions.set(track,{filter,mix});
  }return this.outputs.get(track);
 }
 handpanOutput(track){
  // Keep the pitched layer above the rolling handover. It still goes through
  // the phone's shared mute/fade/effects, without duplicating the drum bass bus.
  this.handpanOutputs??=new Map();
  if(!this.handpanOutputs.has(track)){
   const ctx=this.context,out=ctx.createGain(),guard=ctx.createDynamicsCompressor();
   guard.threshold.value=-12;guard.knee.value=6;guard.ratio.value=4;guard.attack.value=.004;guard.release.value=.16;
   out.connect(guard);this.router.connectPhone(ctx,guard,track,{traffic:false});this.handpanOutputs.set(track,out);
  }return this.handpanOutputs.get(track);
 }
 voiceOutput(track){
  if(!this.voiceOutputs.has(track)){const ctx=this.context,out=ctx.createGain(),guard=ctx.createDynamicsCompressor();guard.threshold.value=-9;guard.knee.value=3;guard.ratio.value=3;guard.attack.value=.006;guard.release.value=.1;out.connect(guard);this.router.connectPhone(ctx,guard,track,{traffic:false});this.voiceOutputs.set(track,out);}
  return this.voiceOutputs.get(track);
 }
 recordingOutput(track){
  this.recordingOutputs??=new Map();
  if(!this.recordingOutputs.has(track)){const out=this.context.createGain();this.router.connectPhone(this.context,out,track,{traffic:false,texture:false});this.recordingOutputs.set(track,out);}
  return this.recordingOutputs.get(track);
 }
 packetOutput(track){
  this.packetOutputs??=new Map();
  if(!this.packetOutputs.has(track)){const out=this.context.createGain();out.gain.value=0;out.connect(this.output(track));this.packetOutputs.set(track,out);}
  return this.packetOutputs.get(track);
 }
 setPacketGain(track,value=0,delay=0){
  const out=this.packetOutput(track),at=this.context.currentTime+Math.max(0,delay);
  if(value<=0&&out.packetActive)for(const v of this.voices)if(v.track===track&&v.packetLayer){try{v.source.stop(at+.16);}catch{}}
  out.packetActive=value>0;out.gain.setTargetAtTime(Math.max(0,Math.min(1,value)),at,value>0?.015:.045);
 }
 chopOutput(track){
  this.chopOutputs??=new Map();
  if(!this.chopOutputs.has(track)){const out=this.context.createGain();out.gain.value=0;this.router.connectPhone(this.context,out,track,{traffic:false});this.chopOutputs.set(track,out);}
  return this.chopOutputs.get(track);
 }
 setChopGain(track,value,delay=0){this.chopOutput(track).gain.setTargetAtTime(Math.max(0,Math.min(1,value)),this.context.currentTime+Math.max(0,delay),.025);}
 panRollOutput(track){
  this.panRollOutputs??=new Map();
  if(!this.panRollOutputs.has(track)){const out=this.context.createGain(),high=this.context.createBiquadFilter();high.type='highpass';high.frequency.value=panningRollHighpass(0);high.Q.value=.7;out.connect(high);out.rollHigh=high;this.router.connectPhone(this.context,high,track,{traffic:false,texture:false});this.panRollOutputs.set(track,out);}
  return this.panRollOutputs.get(track);
 }
 setPanRollGain(track,value=1,delay=0,mix=0){const out=this.panRollOutput(track),at=this.context.currentTime+Math.max(0,delay);out.gain.setTargetAtTime(Math.max(0,Math.min(1,value)),at,.018);out.rollHigh.frequency.setTargetAtTime(panningRollHighpass(mix),at,.018);}
 fadePanRoll(track,seconds=.25,delay=0){
  const at=this.context.currentTime+Math.max(0,delay),end=at+seconds;
  for(const v of this.voices)if(v.track===track&&v.rollingPan){
   v.fading=true;const g=v.gain.gain;if(g.cancelAndHoldAtTime)g.cancelAndHoldAtTime(at);else{g.cancelScheduledValues(at);g.setValueAtTime(g.value,at);}
   g.linearRampToValueAtTime(0,end);try{v.source.stop(end+.01);}catch{}
  }
 }
 setVoiceTransition(track,mix=0,delay=0,voiceGain=1){
  this.output(track);const r=this.transitions.get(track),at=this.context.currentTime+Math.max(0,delay),v=Math.max(0,Math.min(1,mix));
  r.filter.frequency.setTargetAtTime(20*(120**v),at,.025);r.mix.gain.setTargetAtTime(1-v,at,.018);
  const level=Math.max(0,Math.min(1,voiceGain));
  this.voiceOutput(track).gain.setTargetAtTime(level,at,.018);
  this.recordingOutput(track).gain.setTargetAtTime(level,at,.018);
 }
 fadeVoice(track,seconds=.6,delay=0){
  const at=this.context.currentTime+Math.max(0,delay),end=at+Math.max(.01,seconds);
  // Fade the already-playing bar too. Stopping scheduling alone can leave a
  // sampled four-beat loop sounding after the live cue has ended.
  for(const v of this.voices)if(v.track===track&&(v.recorded||v.referenceVoice)){
   v.fading=true;const gain=v.gain.gain;
   if(gain.cancelAndHoldAtTime)gain.cancelAndHoldAtTime(at);
   else{gain.cancelScheduledValues(at);gain.setValueAtTime(gain.value,at);}
   gain.linearRampToValueAtTime(0,end);
   try{v.source.stop(end+.01);}catch{}
  }
 }
 motionOutput(track){
  if(!this.motionOutputs.has(track)){const gain=this.context.createGain();gain.connect(this.output(track));this.motionOutputs.set(track,gain);}return this.motionOutputs.get(track);
 }
 setMotion(track,value,delay=0){const at=this.context.currentTime+Math.max(0,delay);this.motionOutput(track).gain.setTargetAtTime(Math.max(0,Math.min(1,value)),at,.025);}
 setTempo(track,bpm){for(const v of this.voices)if(v.track===track)retimeVoice(v,bpm,this.context.currentTime);const s=this.spaces.get(track);if(s&&s.bpm!==bpm){for(const d of s.delays)d.delayTime.setTargetAtTime(45/bpm,this.context.currentTime,.08);s.bpm=bpm;}}
 space(track,bpm){
  const old=this.spaces.get(track);if(old){this.setTempo(track,bpm);return old.input;}
  const ctx=this.context,input=ctx.createBiquadFilter(),d1=ctx.createDelay(3),d2=ctx.createDelay(3),left=ctx.createStereoPanner(),right=ctx.createStereoPanner(),g1=ctx.createGain(),g2=ctx.createGain();
  input.type='bandpass';input.frequency.value=1800;input.Q.value=.55;
  d1.delayTime.value=60/bpm*.75;d2.delayTime.value=60/bpm*.75;
  left.pan.value=-.55;right.pan.value=.55;g1.gain.value=.6;g2.gain.value=.3;
  input.connect(d1);d1.connect(left);left.connect(g1);g1.connect(this.motionOutput(track));
  d1.connect(d2);d2.connect(right);right.connect(g2);g2.connect(this.motionOutput(track));
  this.spaces.set(track,{bpm,input,delays:[d1,d2],returns:[g1,g2],nodes:[input,d1,d2,left,right,g1,g2]});return input;
 }
 playPhrase({track,sample,velocity,amount,beats=4,offsetBeats=0,sourceBpm=125,section,highOnly=false,responsive=true,packetLayer=false,tension=0,movement=0,near=1,delay=0,volume=1,bpm=125}){
  const ctx=this.context,at=ctx.currentTime+Math.max(0,delay),source=ctx.createBufferSource(),high=ctx.createBiquadFilter(),filter=ctx.createBiquadFilter(),drive=ctx.createWaveShaper(),gain=ctx.createGain(),send=ctx.createGain();
  const t=Math.max(0,Math.min(1,tension)),n=Math.max(0,Math.min(1,near)),duration=beats*60/bpm;
  source.buffer=this.buffers.get(sample);source.playbackRate.value=bpm/sourceBpm;
  high.type='highpass';high.frequency.value=highOnly?1100:sample==='tensionSynth'?45:section==='regular'?180:85;high.Q.value=.7;
  filter.type='lowpass';filter.Q.value=(section==='typing'||section==='voice')?.55:.65+1.3*t;
  const cutoff=(section==='regular'?900+4600*t:(section==='typing'||section==='voice')?900+1500*t:1500+6500*t)*(.72+.28*n);
  filter.frequency.setValueAtTime(cutoff,at);filter.frequency.exponentialRampToValueAtTime(Math.min(14000,cutoff*(1.06+.2*t)),at+duration);
  const push=(section==='typing'||section==='voice')?1:1+2.5*t,curve=new Float32Array(513);for(let i=0;i<curve.length;i++){const x=i/256-1;curve[i]=Math.tanh(x*push)/Math.sqrt(push);}drive.curve=curve;drive.oversample='2x';
  const level=Math.min(1,amount)*drumVolume(volume)*Math.min(1,velocity/110)*.8;
  gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+.008);gain.gain.setValueAtTime(level,at+Math.max(.01,duration-.015));gain.gain.linearRampToValueAtTime(0,at+duration);
  source.connect(high);high.connect(filter);filter.connect(drive);drive.connect(gain);gain.connect(packetLayer?this.packetOutput(track):section==='typing'||section==='voice'||!responsive?this.output(track):this.motionOutput(track));
  send.gain.value=packetLayer?0:sample==='tensionSynth'?.04:.04+.17*t;gain.connect(send);send.connect(this.space(track,bpm));
  const voice={track,bass:false,source,gain,at,phrase:true,packetLayer};followTempo(voice,{bpm,rate:bpm/sourceBpm,length:duration,level});this.voices.add(voice);
  source.onended=()=>{for(const node of [source,high,filter,drive,gain,send])node.disconnect();this.voices.delete(voice);};
  source.start(at,Math.max(0,offsetBeats)*60/sourceBpm);source.stop(at+duration+.01);return true;
 }
 play(options){
  if(options.sample==='handpan')return playHandpan(this,options);
  if(options.carbonVoice)return playCarbon(this,options);
  if(options.selectedMaps)return playSelected(this,options);
  if(options.currentVoice){if(!this.currentBuffers?.size){void this.loadCurrent().catch(e=>{this.currentError=e.message;});return false;}return playCurrent(this,options);}
  if(options.panningChop)return playPanningChop(this,options);
  if(options.cVoice)return playCVoice(this,options);
  if(['referencePulseLoop','referenceOffbeatLoop'].includes(options.sample))return playRecordedVoice(this,options);
  if(options.sample==='voiceKick')return playVoiceKick(this,options);
  if(options.sample==='machined'&&options.phrase&&options.treatment&&(options.treatmentDepth??1)>0)return playPanningTreatment(this,options);
  if(['referenceRoll','referenceBuzz','referenceGlass'].includes(options.sample))return playReferenceVoice(this,options);
  if(options.sample==='packetGlass')return playPacketGlass(this,options);
  if(options.sample==='typingGlass')return playTypingGlass(this,options);
  if(['dropBass','dropSaw'].includes(options.sample)){
   if(this.context.state!=='running'&&typeof this.context.startRendering!=='function'||!(options.amount>0&&options.volume>0)||!Number.isInteger(options.track)||options.track<1||options.track>5)return false;
   return options.sample==='dropSaw'?playLiveSaw(this,options):playDropBass(this,options);
  }
  const {roleVoice=false}=options;
  if(roleVoice){if(!this.buffers.has(options.sample)||!(options.amount>0&&options.volume>0)||!Number.isInteger(options.track)||options.track<1||options.track>5)return false;return playRole(this,options);}
  return this.playSample(options);
 }
 playSample({track,sample,velocity,role,maxCutoff=18000,amount=0,length=.3,brightness=.5,build=false,section=null,repeat=false,pitch=0,near=1,delay=0,volume=1,bpm=125,movement=0,pan=0,bassLane=null,phrase=false,beats=4,offsetBeats=0,sourceBpm=125,tension=0,responsive,packetLayer=false,highOnly=false,kickAligned=false}){
  if(this.context.state!=='running'&&typeof this.context.startRendering!=='function'||!this.buffers.has(sample)||!(amount>0&&volume>0)||!Number.isInteger(track)||track<1||track>5)return false;
  if(phrase)return this.playPhrase({track,sample,velocity,amount,beats,offsetBeats,sourceBpm,section,highOnly,responsive:responsive??true,packetLayer,tension,movement,near,delay,volume,bpm});
  const pitchLimit=role==='packet-panning-phrase'?12:4;
  const ctx=this.context,bass=['warm','growl'].includes(sample),at=ctx.currentTime+Math.max(0,delay),prox=Math.max(0,Math.min(1,near));
  if(bass)for(const v of this.voices)if(v.track===track&&v.bass&&v.at<=at&&(!bassLane||!v.bassLane||v.bassLane===bassLane))releaseMapsVoice(v,at,bassLane?.025:.015,bassLane?.1:.06);
  const actionBuild=section==='build',typing=section==='typing',search=section==='search',repeats=actionBuild?1:typing?(repeat?2:1):build&&!bass?2:1;
  for(let i=0;i<repeats;i++){
   const start=at+i*60/bpm/8,source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
   source.buffer=this.buffers.get(sample);source.playbackRate.value=bass?(.84+.16*prox)*(search?2**(Math.max(-pitchLimit,Math.min(pitchLimit,pitch))/12):1):typing||search?2**(Math.max(-pitchLimit,Math.min(pitchLimit,pitch))/12):1-i*.06;
   filter.type=typing?'bandpass':'lowpass';filter.Q.value=actionBuild?.55:typing?1.5:bass?.7:1.1;
   const motion=Math.max(0,Math.min(1,movement));
   const cutoff=Math.min(maxCutoff,actionBuild?500+brightness*3000:typing?1400+brightness*4200:bass?(build?650:260+brightness*(540+900*prox)):(2100+3800*prox)*(search&&motion>0?.75+.75*motion+.4*Math.max(0,Math.min(1,tension)):1));
   filter.frequency.setValueAtTime(cutoff,start);filter.frequency.exponentialRampToValueAtTime(Math.max(150,cutoff*(bass?.55:.7)),start+length);
   const duration=Math.min(source.buffer.duration/source.playbackRate.value,length+(bass?.18:.035));
   const level=Math.min(1,amount)*drumVolume(volume)*Math.min(1,velocity/110)*(bass?.75:.5)*(i?.38:1);
   gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(level,start+(bass?(kickAligned?.008:.055):.004));
   gain.gain.setTargetAtTime(0,start+Math.max(.06,duration-(bass?.2:.04)),bass?.055:.012);
   source.connect(filter);filter.connect(gain);
   const extra=[],destination=packetLayer?this.packetOutput(track):responsive?this.motionOutput(track):this.output(track);
   // Keep the growl's colour, with its attack on the kick and no extra sub hit.
   if(bass&&kickAligned){const high=ctx.createBiquadFilter();high.type='highpass';high.frequency.value=140;high.Q.value=.7;filter.disconnect();filter.connect(high).connect(gain);extra.push(high);}
   if(search&&motion>0&&!bass){
    const stereo=ctx.createStereoPanner(),send=ctx.createGain();
    stereo.pan.value=Math.max(-.6,Math.min(.6,pan));gain.connect(stereo);stereo.connect(destination);
    send.gain.value=packetLayer?0:.12+.2*motion;gain.connect(send);send.connect(this.space(track,bpm));extra.push(stereo,send);
   }else gain.connect(destination);
   const voice={track,bass,bassLane,source,gain,at:start,packetLayer};this.voices.add(voice);
   source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();for(const node of extra)node.disconnect();this.voices.delete(voice);};source.start(start);source.stop(start+duration+.03);
  }return true;
 }
 release(track,delay){
  const musicalCut=delay!==undefined,at=this.context.currentTime+Math.max(0,delay||0);
  for(const [id,out] of this.currentOutputs||[])if(track===undefined||track===id){out.melody.gain.setTargetAtTime(0,at,.006);out.bed.gain.setTargetAtTime(0,at,.006);}
  for(const voice of this.voices)if(track===undefined||voice.track===track)releaseMapsVoice(voice,at,.01,.06);
  if(!musicalCut)for(const space of this.retiringSpaces||[])if(track===undefined||track===space.track)space.dispose();
  for(const [id,space] of this.spaces)if(track===undefined||id===track){
   this.spaces.delete(id);
   const disconnect=()=>{for(const node of space.nodes)node.disconnect();};
   if(!musicalCut){disconnect();continue;}
   for(const node of space.returns){node.gain.setValueAtTime(node.gain.value,at);node.gain.linearRampToValueAtTime(0,at+.025);}
   // Use the device clock for disposal too. An old room can finish while
   // the next notes build their own send, even if the page timer is late.
   const silence=this.context.createConstantSource();silence.offset.value=0;silence.connect(space.returns[0]);
   this.retiringSpaces??=new Set();space.track=id;
   space.dispose=()=>{silence.onended=null;silence.disconnect();disconnect();this.retiringSpaces.delete(space);};
   this.retiringSpaces.add(space);silence.onended=space.dispose;silence.start(at);silence.stop(at+.03);
  }
 }
}
