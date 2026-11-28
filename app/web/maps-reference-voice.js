import {drumVolume} from './instrument-levels.js';
import {takeLunarVoice} from './maps-selected-panning.js';
import {takeAVoice} from './maps-a-voice.js';
import {cVoiceHits} from './maps-c-voice.js';
const unit=x=>Math.max(0,Math.min(1,Number(x)||0));
// A detected upload starts one bounded musical phrase. Upload silence is not
// evidence of the microphone button; a result can end the phrase earlier.
export const VOICE_RETURN_SECONDS=.6;
export class ReferenceVoice {
 constructor(){this.until=-Infinity;this.started=-Infinity;this.stream=null;this.stamp=-Infinity;this.test=0;this.transition=-Infinity;this.next=0;this.releaseAt=null;this.deadline=-Infinity;this.mode=null;this.reason='';}
 release(beat,bpm,reason,seconds=VOICE_RETURN_SECONDS){
  if(!this.engaged(beat)||this.releaseAt!==null)return;
  this.releaseMix=this.mix(beat);this.nativeReleaseMix=this.nativeMix(beat);this.releaseAt=beat;this.until=beat+seconds*bpm/60;
  this.reason=reason;this.releaseEvent={seconds,reason};
 }
 update(cue,test,beat,enabled=true,ratio=1,bpm=132,beats=16,source=1){
  this.releaseEvent=null;
  if(!enabled){
   if(this.engaged(beat))this.releaseEvent={seconds:.06,reason:'Voice sound disabled'};
   this.until=-Infinity;return;
  }
  if(cue?.stream!==this.stream){
   if(this.engaged(beat))this.releaseEvent={seconds:.06,reason:'Input changed'};
   this.until=-Infinity;this.stream=cue?.stream;this.stamp=-Infinity;this.consumed=false;this.quietSince=null;
  }
  const manual=test?.kind==='voice'&&test.id!==this.test;
  if(test)this.test=test.id;
  const input=cue?.inputAvailable??cue?.available;
  const voice=input&&(cue.voice||cue.voiceEvent);
  if(voice)this.quietSince=null;
  else if(this.quietSince==null)this.quietSince=beat;
  // One phrase per contact episode; a lingering upload cannot restart it.
  if(this.quietSince!=null&&(beat-this.quietSince)*60/bpm>=2)this.consumed=false;
  const result=input&&(cue.search||cue.searchEvent)&&cue.searchSource==='voice';
  if(result)this.consumed=true;
  const observed=voice&&Number.isFinite(cue.voiceStamp)&&cue.voiceStamp>this.stamp;
  if(observed){this.stamp=cue.voiceStamp;if(this.engaged(beat))this.consumed=true;}
  let entering=false;
  if(manual||observed&&!this.consumed&&!this.engaged(beat)){
   entering=true;this.source=source;this.transition=beat;this.started=source===5?Math.ceil((beat+1)/4)*4:Math.ceil(beat+.1);this.next=0;this.introNext=null;this.releaseAt=null;this.reason='';
   this.mode=manual?'audition':'live';this.consumed=true;
   this.deadline=this.started+beats*ratio;this.until=Infinity;
  }
  if(this.engaged(beat)&&this.releaseAt===null){
   if(this.mode==='live'&&result)this.release(beat,bpm,'Voice result arrived');
   else if(this.mode==='live'&&!input)this.release(beat,bpm,'Voice input unavailable');
   else if(beat>=this.deadline)this.release(beat,bpm,this.mode==='audition'?'Preview finished':'Voice phrase finished');
  }
  return entering;
 }
 active(beat){return beat>=this.started&&beat+1e-9<this.until;}
 engaged(beat){return beat>=this.transition&&beat+1e-9<this.until;}
 releasing(beat){return this.releaseAt!==null&&this.engaged(beat);}
 owns(beat){return this.active(beat)&&beat+1e-9<this.deadline&&!this.releasing(beat);}
 voiceGain(beat){return this.releasing(beat)?unit((this.until-beat)/(this.until-this.releaseAt)):this.engaged(beat)?1:0;}
 nativeMix(beat){return this.source!==5?this.mix(beat):this.releasing(beat)?this.nativeReleaseMix*this.voiceGain(beat):this.engaged(beat)?unit((beat-this.started)/.25):0;}
 mix(beat){return this.releasing(beat)?this.releaseMix*this.voiceGain(beat):this.engaged(beat)?unit((beat-this.transition)/Math.max(.01,this.started-this.transition)):0;}
 take(now,timing,options,gain,pulse,movement){
  const out=[],bpm=options.voiceSource>=2?timing.bpm:options.voiceTempo||timing.bpm,sec=60/bpm,start=timing.timeFor(this.started),end=timing.timeFor(Math.min(this.until,this.deadline));
  if(options.voiceSource===6)return takeLunarVoice(this,now,timing,options,gain,pulse);
  if(options.voiceSource===5)return takeAVoice(this,now,timing,options,gain,pulse,movement);
  if(!Number.isFinite(start)||now>=end||this.releaseAt!==null)return out;
  if(options.voiceSource>=2&&options.voiceSource<=4){
   this.next=Math.max(this.next,Math.ceil((now-.025-start)/sec*8));
   while(start+this.next*sec/8<=now+.09){
    const n=this.next++,at=start+n*sec/8;if(at<start||at>=end)continue;
    for(const h of cVoiceHits({step:(n%32)/2,bar:Math.floor(n/32),bpm,kind:options.voiceSource-2,bars:(options.voiceBeats||16)/4,level:options.voiceReferenceLevel,movement})){
     if(h.voiceCore&&pulse<=0)continue;
     out.push({...h,at,voiceBpm:bpm,velocity:Math.round(h.velocity*gain*(h.voiceCore?Math.max(.8,pulse):1)),origin:'voice-reference'});
    }
   }
   return out;
  }
  if(options.voiceSource===1){
   // The recording already contains its kick, low tail, timing and offbeat.
   // Play one intact bar at a time; never add another kick or bass beneath it.
   this.next=Math.max(this.next,Math.ceil((now-.025-start)/(4*sec))*8);
   while(start+this.next*sec/2<=now+.09){
    const beat=this.next/2,at=start+beat*sec;this.next+=8;if(at<start||at>=end||pulse<=0)continue;
    out.push({type:'maps-sample',sample:beat<8?'referencePulseLoop':'referenceOffbeatLoop',at,voiceBpm:bpm,beats:Math.min(4,(end-at)/sec),amount:options.voiceReferenceLevel,velocity:124*gain*Math.max(.8,pulse),section:'voice-recording',responsive:false,origin:'voice-reference',role:'voice-recording'});
   }
   return out;
  }
  this.next=Math.max(this.next,Math.ceil((now-.025-start)/sec*2));
  while(start+this.next*sec/2<=now+.09){
   const beat=this.next++/2,at=start+beat*sec;if(at<start||at>=end)continue;
   for(const h of referenceVoiceHits({pos:Math.round(beat*4)%16,bar:Math.floor(beat/4),beat,bpm,level:options.voiceReferenceLevel,core:true,movement,rolling:false})){
    if(h.note===36&&pulse<=0)continue;
    out.push({...h,at,voiceBpm:bpm,body:options.voiceBody,velocity:Math.round(h.velocity*gain*(h.voiceCore?Math.max(.8,pulse):1)),origin:'voice-reference'});
   }
  }
  return out;
 }
}
export function referenceVoiceHits({pos,bar=0,beat,bpm=132,level=1,core=true,movement=0,rolling=false}){
 if(level<=0)return [];const sec=60/bpm,h=[],add=(sample,velocity,length,extra={})=>h.push({type:'maps-sample',sample,velocity,length,amount:level,section:'voice-reference',responsive:false,role:'voice-reference',...extra});
 if(core&&pos%4===0)h.push({type:'note',note:36,kitVoice:'kick',velocity:[124,121,123,121][pos/4],length:sec*.95,preserveAccent:true,voiceCore:true,role:'voice-kick'});
 // Lighter ghost kicks and an offbeat low body create forward roll without
 // changing the installation's tempo or moving its existing quarter pulse.
 if(pos%4===2&&(rolling||bar>=2)){
  if(rolling)h.push({type:'note',note:36,kitVoice:'kick',velocity:Math.round((45+13*unit(movement))*level),length:.055,preserveAccent:true,role:'voice-kick-return'});
  if(rolling)add('referenceRoll',105,sec*.67,{nextKick:.5,movement});
  if(!rolling||bar%4>=2)add('referenceBuzz',108,sec*.44,{nextKick:.5,movement});
 }
 if(rolling&&(bar%2?[3,9,14]:[3,6,11,15]).includes(pos))add('referenceGlass',pos===3?96:72,sec*.75,{pitch:pos===11?0:12});
 return h;
}
export function playReferenceVoice(player,o){
 if(o.sample==='referenceBuzz')return playOffbeatMetal(player,o);
 const {context:ctx}=player,kind=o.sample,at=ctx.currentTime+Math.max(0,o.delay||0),sec=60/(o.bpm||132),duration=Math.max(.04,o.length||.25);
 if(!(o.amount>0&&o.volume>0)||!Number.isInteger(o.track)||o.track<1||o.track>5||ctx.state!=='running'&&typeof ctx.startRendering!=='function')return false;
 const gain=ctx.createGain(),filter=ctx.createBiquadFilter(),drive=ctx.createWaveShaper(),sources=[],nodes=[gain,filter,drive],isGlass=kind==='referenceGlass',roll=kind==='referenceRoll';
 const level=unit(o.amount)*drumVolume(o.volume)*Math.min(1,o.velocity/110)*(isGlass?.32:roll?.36:.34);
 const curve=new Float32Array(1025),push=roll?3.4:2.6;for(let i=0;i<curve.length;i++)curve[i]=Math.tanh((i/512-1)*push)/Math.tanh(push);drive.curve=curve;drive.oversample='4x';
 filter.type=isGlass?'highpass':roll?'lowpass':'bandpass';filter.Q.value=isGlass?.7:roll?.8:4.8;
 filter.frequency.setValueAtTime(isGlass?650:roll?340:1650+1000*unit(o.movement),at);
 if(!isGlass)filter.frequency.exponentialRampToValueAtTime(roll?140:310,at+duration*.9);
 drive.connect(filter);filter.connect(gain);gain.connect(player.output(o.track));
 gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+.006);gain.gain.exponentialRampToValueAtTime(Math.max(.0001,level*.32),at+duration*.7);gain.gain.linearRampToValueAtTime(0,at+duration);
 if(isGlass){
  const s=ctx.createBufferSource();s.buffer=player.buffers.get('typingGlass');if(!s.buffer)return false;s.playbackRate.value=2**((o.pitch??12)/12);s.connect(drive);sources.push(s);
 }else{
  const f=440*2**((29-69)/12);
  for(const [type,ratio,amount] of roll?[['sine',1,.8],['triangle',2,.34],['sawtooth',2,.1]]:[['sawtooth',2,.55],['square',2.006,.22],['sine',4,.14]]){
   const s=ctx.createOscillator(),g=ctx.createGain();s.type=type;s.frequency.value=f*ratio;g.gain.value=amount;s.connect(g);g.connect(drive);sources.push(s);nodes.push(g);
  }
 }
 // Clear the next kick even when the low tail extends over it.
 if(o.nextKick>0&&o.nextKick*sec<duration){const k=at+o.nextKick*sec;gain.gain.setValueAtTime(level*.25,k-.006);gain.gain.linearRampToValueAtTime(.001,k);gain.gain.linearRampToValueAtTime(0,at+duration);}
 const voice={track:o.track,gain,at,referenceVoice:true,source:{stop:when=>{for(const s of sources)try{s.stop(when);}catch{}}}};player.voices.add(voice);
 let ended=0;for(const s of sources){s.onended=()=>{s.disconnect();if(++ended===sources.length){nodes.forEach(n=>n.disconnect());player.voices.delete(voice);}};s.start(at);s.stop(at+duration+.02);}
 return true;
}
// Noise and inharmonic metal, rather than the rejected pitched acid-like buzz.
function playOffbeatMetal(player,o){
 const ctx=player.context;if(!(o.amount>0&&o.volume>0&&o.velocity>0)||!Number.isInteger(o.track)||o.track<1||o.track>5)return false;
 const at=ctx.currentTime+Math.max(0,o.delay||0),duration=Math.min(.25,o.length||.18),key='voice-offbeat-metal';
 let buffer=player.buffers.get(key);if(!buffer){
  buffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.28),ctx.sampleRate);const x=buffer.getChannelData(0);let seed=93174,low=0;const a=1-Math.exp(-2*Math.PI*3600/ctx.sampleRate);
  for(let i=0;i<x.length;i++){seed=(Math.imul(seed,1664525)+1013904223)|0;const noise=seed/2147483648,t=i/ctx.sampleRate;low+=a*(noise-low);let metal=0;for(const f of [731,1147,1613,2381,3419,5023])metal+=Math.sign(Math.sin(2*Math.PI*f*t))/6;x[i]=.8*(noise-low)+.12*metal;}
  player.buffers.set(key,buffer);
 }
 const source=ctx.createBufferSource(),high=ctx.createBiquadFilter(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();source.buffer=buffer;
 high.type='highpass';high.frequency.value=3100;high.Q.value=.5;filter.type='lowpass';filter.frequency.value=6800+4500*unit(o.movement);filter.Q.value=.65;
 const level=unit(o.amount)*drumVolume(o.volume)*Math.min(1,o.velocity/110)*.72;
 gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+.002);gain.gain.exponentialRampToValueAtTime(Math.max(.0001,level*.12),at+duration*.8);gain.gain.linearRampToValueAtTime(0,at+duration);
 source.connect(high);high.connect(filter);filter.connect(gain);gain.connect(player.voiceOutput?.(o.track)||player.output(o.track));
 const voice={track:o.track,source,gain,at,referenceVoice:true};player.voices.add(voice);source.onended=()=>{for(const n of [source,high,filter,gain])n.disconnect();player.voices.delete(voice);};source.start(at);source.stop(at+duration+.01);return true;
}
