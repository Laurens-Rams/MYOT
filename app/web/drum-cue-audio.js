import {prepareJourneyKit,playJourneyPhrase} from './maps-journey-kit.js';
import {DrumShaker} from './drum-shaker.js';
import {drumVolume} from './instrument-levels.js';
import {stopCurrentGenie} from './maps-current-genie.js';
import {bellSamples} from './drum-expressive.js';
import {bellColourSamples} from './drum-expressive-upper.js';
import {instrumentOutput} from './audio-output.js';
import {MapsBurstAudio} from './maps-burst-audio.js';
export function messageFlutter(samples,sampleRate,kind='message'){
 // Use the strongest short attack for the message and rattle envelopes.
 const window=Math.round(sampleRate*.025);let best=0,bestEnergy=0;
 for(let start=0;start<samples.length-window;start+=window){let e=0;for(let j=0;j<window;j++)e+=samples[start+j]**2;if(e>bestEnergy){best=start;bestEnergy=e;}}
 const start=Math.max(0,best-Math.round(sampleRate*.012)),rattle=kind==='rattle';
 const out=new Float32Array(Math.round(sampleRate*.38)),pulses=rattle?[0,.035,.075,.12,.18]:[0,.065,.145];
 for(const [n,time] of pulses.entries()){
  const length=Math.round(sampleRate*(rattle?.095:.17)),offset=Math.round(time*sampleRate),rate=rattle?1.05-n*.055:.93+n*.055;
  for(let i=0;i<length&&offset+i<out.length;i++){
   const pos=start+i*rate,lo=Math.floor(pos),mix=pos-lo;
   const value=(samples[lo]||0)*(1-mix)+(samples[lo+1]||0)*mix;
   const envelope=Math.min(1,i/(sampleRate*.004))*Math.pow(1-i/length,1.4);
   out[offset+i]+=value*envelope*(1-n*.12);
  }
 }
 let low=0,dc=0,peak=0;const a=1-Math.exp(-2*Math.PI*(rattle?4200:3000)/sampleRate),hp=1-Math.exp(-2*Math.PI*250/sampleRate);
 for(let i=0;i<out.length;i++){low+=a*(out[i]-low);dc+=hp*(low-dc);out[i]=low-dc;peak=Math.max(peak,Math.abs(out[i]));}
 if(peak>.0001)for(let i=0;i<out.length;i++)out[i]*=.72/peak;
 return out;
}
export class DrumCueAudio{
 constructor({router=instrumentOutput.scoped('drums'),contextFactory,fetcher=(...args)=>globalThis.fetch(...args)}={}){Object.assign(this,{router,fetcher});this.contextFactory=contextFactory||(()=>router.createContext());this.voices=new Set();this.buffers=new Map();this.shaker=new DrumShaker(this);}
 async start(){
  if(!this.context){this.context=this.contextFactory();this.outputs=Array.from({length:5},(_,i)=>{const gain=this.context.createGain();gain.gain.value=.65;this.router.connectPhone(this.context,gain,i+1);return gain;});}
  const resumed=this.context.resume();
  this.loading??=this.fetcher('/assets/drums/level-up-message.wav').then(r=>{if(!r.ok)throw Error('Level-up message sound could not load.');return r.arrayBuffer();}).then(b=>this.context.decodeAudioData(b)).then(source=>{
   const mono=new Float32Array(source.length);for(let c=0;c<source.numberOfChannels;c++){const x=source.getChannelData(c);for(let i=0;i<x.length;i++)mono[i]+=x[i]/source.numberOfChannels;}
   for(const kind of ['message','rattle']){const pcm=messageFlutter(mono,source.sampleRate,kind),buffer=this.context.createBuffer(1,pcm.length,source.sampleRate);buffer.copyToChannel(pcm,0);this.buffers.set(kind,buffer);}
  }).catch(e=>{this.loading=null;throw e;});
  await Promise.all([resumed,this.router.prepare(this.context),this.loading]);
  void this.shaker.load().catch(e=>{this.shakerError=e.message;});
 }
 async prepareJourney(){
  if(!this.context||this.journeyKit)return;
  try{this.journeyLoading??=prepareJourneyKit(this.context);this.journeyKit=await this.journeyLoading;}
  catch(error){this.journeyLoading=null;throw error;}
 }
 releaseJourney(track,delay=0){
  const voice=this.journeyPlaying?.get(track);
  if(voice){this.journeyPlaying.delete(track);this.voices.delete(voice);
   const at=this.context.currentTime+delay;voice.gain.gain.cancelScheduledValues(at);voice.gain.gain.setTargetAtTime(0,at,.005);voice.source.stop(at+.025);}
 }
 playJourney(options){return playJourneyPhrase(this,options);}
 tempoMaps(track,bpm){this.mapsAudio?.setTempo(track,bpm);}
 transitionMapsCurrent(track,melody,bed){this.mapsAudio?.setCurrentGains(track,melody,bed);}
 fadeMapsCurrent(track,seconds,delay=0){this.mapsAudio?.fadeCurrent(track,seconds,delay);}
 motionMaps(track,value){this.mapsAudio?.setMotion(track,value);}
 fadeMapsPan(track,seconds,delay=0){this.mapsAudio?.fadePanRoll(track,seconds,delay);}
 transitionMapsPan(track,gain,mix){this.mapsAudio?.setPanRollGain(track,gain,0,mix);}
 fadeMapsSelected(track,group,seconds,delay=0){this.mapsAudio?.fadeSelected(track,group,seconds,delay);}
 transitionMapsPackets(track,gain){this.mapsAudio?.setPacketGain(track,gain);}
 transitionMapsChop(track,gain){this.mapsAudio?.setChopGain(track,gain);}
 transitionMaps(track,value,voiceGain=1){this.mapsAudio?.setVoiceTransition(track,value,0,voiceGain);}
 fadeMapsVoice(track,seconds,delay=0){this.mapsAudio?.fadeVoice(track,seconds,delay);}
 cutMaps(track,delay=0){this.mapsAudio?.release(track,delay);}
 prepareMaps(){if(!this.context)return Promise.resolve();this.mapsAudio??=new MapsBurstAudio(this.context,this.router);return this.mapsAudio.load();}
 playMaps(options){if(!this.mapsAudio?.buffers.size){void this.prepareMaps().catch(e=>{this.mapsError=e.message;});return false;}return this.mapsAudio.play(options);}
 play({track=1,kind='message',delay=0,amount=.6,volume=1,preview=false}={}){
  if(!Number.isInteger(track)||track<1||track>5||!this.context||this.context.state!=='running'||!this.buffers.has(kind)||amount<=0||volume<=0)return false;
  const ctx=this.context,at=ctx.currentTime+Math.max(0,delay),source=ctx.createBufferSource(),gain=ctx.createGain();this.releaseCues(track,at);
  source.buffer=this.buffers.get(kind);gain.gain.value=Math.min(1,amount)*drumVolume(volume);source.connect(gain);if(preview){this.previewOutputs??=Array.from({length:5},(_,i)=>{const out=ctx.createGain();out.gain.value=.65;this.router.connectPhone(ctx,out,i+1,{transition:false});return out;});}gain.connect((preview?this.previewOutputs:this.outputs)[track-1]);
  const voice={source,gain,track,shortCue:true};this.voices.add(voice);source.onended=()=>{source.disconnect();gain.disconnect();this.voices.delete(voice);};source.start(at);return true;
 }
 playBell({track=1,note=72,velocity=40,volume=1,delay=0,colour='classic',colourAmount=0}={}){
  if(!Number.isInteger(track)||track<1||track>5||this.context?.state!=='running'||!Number.isFinite(note)||!Number.isFinite(velocity)||velocity<=0||!Number.isFinite(volume)||volume<=0)return false;
  if(!this.bellBuffer){const pcm=bellSamples(this.context.sampleRate||48000);this.bellBuffer=this.context.createBuffer(1,pcm.length,this.context.sampleRate||48000);this.bellBuffer.copyToChannel(pcm,0);this.bellOutputs=Array.from({length:5},(_,i)=>{const g=this.context.createGain();g.gain.value=.65;this.router.connectPhone(this.context,g,i+1,{traffic:false});return g;});}
  const ctx=this.context,at=ctx.currentTime+Math.max(0,delay),source=ctx.createBufferSource(),gain=ctx.createGain();
  let buffer=this.bellBuffer;
  if(['metal','hollow','fifth','flare'].includes(colour)&&Number.isFinite(colourAmount)&&colourAmount>0){
   const mix=Math.round(Math.min(1,colourAmount)*20)/20,key=colour+':'+mix;
   this.bellColours??=new Map();buffer=this.bellColours.get(key);
   if(!buffer){const rate=ctx.sampleRate||48000,pcm=bellColourSamples(bellSamples(rate),rate,colour,mix);buffer=ctx.createBuffer(1,pcm.length,rate);buffer.copyToChannel(pcm,0);if(this.bellColours.size>=16)this.bellColours.delete(this.bellColours.keys().next().value);this.bellColours.set(key,buffer);}
  }
  source.buffer=buffer;source.playbackRate.value=2**((Math.max(48,Math.min(95,note))-60)/12);gain.gain.value=Math.min(1,velocity/100)*drumVolume(volume);source.connect(gain);gain.connect(this.bellOutputs[track-1]);
  const voice={source,gain,track};this.voices.add(voice);source.onended=()=>{source.disconnect();gain.disconnect();this.voices.delete(voice);};source.start(at);return true;
 }
 releaseCues(track,at=this.context?.currentTime,all=false){
  for(const v of this.voices){
   if((!all&&!v.shortCue)||(track!==undefined&&v.track!==track))continue;
   if(all)this.voices.delete(v);
   if(v.releaseAt<=at)continue;
   v.releaseAt=at;
   try{v.gain.gain.cancelScheduledValues(at);v.gain.gain.setTargetAtTime(0,at,.004);v.source.stop(at+.025);}catch{}
  }
 }
 release(track){this.shaker.cancel(track);this.mapsAudio?.release(track);this.releaseCues(track,this.context?.currentTime,true);}
 stop(){this.release();stopCurrentGenie();}
}
