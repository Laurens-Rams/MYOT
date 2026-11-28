import {guitarPacketNote} from './guitar-packets.js';
export class GuitarPacketAudio {
 constructor(ctx,samples){
  this.ctx=ctx;this.sample=samples.get('muted');this.string=samples.get('acoustic');this.voices=new Set();this.output=ctx.createGain();this.output.gain.value=0;
  this.body=ctx.createGain();this.high=ctx.createBiquadFilter();this.high.type='highpass';this.high.frequency.value=32;
  this.amp=ctx.createWaveShaper();this.amp.oversample='2x';const curve=new Float32Array(4097);
  for(let i=0;i<curve.length;i++)curve[i]=Math.tanh((i*2/(curve.length-1)-1)*2.2)/2.2;this.amp.curve=curve;
  this.body.connect(this.high);this.high.connect(this.amp);this.amp.connect(this.output);
 }
 level(params={},settings={}){const value=Math.max(0,params.volume??.5)*Math.max(0,settings.packetLevel??.65)*.065;if(!this.levelReady){this.output.gain.setValueAtTime(value,this.ctx.currentTime);this.levelReady=true;}else this.output.gain.setTargetAtTime(value,this.ctx.currentTime,.025);}
 release(v,at=this.ctx.currentTime){if(v.released)return;v.released=true;v.gain.gain.cancelAndHoldAtTime(at);v.gain.gain.linearRampToValueAtTime(0,at+.035);try{v.source.stop(at+.04);}catch{}}
 silence(){for(const v of this.voices)this.release(v);}
 play(cue,params,music,harmony,distance,settings,at=this.ctx.currentTime+.006){
  const hit=guitarPacketNote(cue,music,harmony,distance);if(!hit||!this.sample)return null;this.level(params,settings);
  const ctx=this.ctx,t=Math.max(at,ctx.currentTime);
  const active=[...this.voices].filter(v=>!v.released&&v.end>t);while(active.length>14)this.release(active.shift(),t);
  let duration=0;
  // Keep the palm-muted attack and add a quiet octave string that rings out.
  // The overall trim is lower; this adds sustain/character rather than level.
  for(const [sample,octave,weight] of [[this.sample,0,.82],[this.string,12,.25]]){
  if(!sample)continue;
  const rate=2**((hit.note+octave-sample.midi)/12),length=Math.min(hit.duration,sample.buffer.duration/rate);duration=Math.max(duration,length);
  const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner(),tone=ctx.createBiquadFilter();
  source.buffer=sample.buffer;source.playbackRate.value=rate;pan.pan.value=octave?-hit.pan:hit.pan;tone.type='lowpass';tone.frequency.value=hit.brightness;tone.Q.value=.45;
  const level=hit.gain*weight;
  gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(level,t+(octave?.012:.003));gain.gain.exponentialRampToValueAtTime(Math.max(.001,level*(octave?.11:.015)),t+length-.08);gain.gain.linearRampToValueAtTime(0,t+length);
  source.connect(gain);gain.connect(tone);tone.connect(pan);pan.connect(this.body);
  const v={source,gain,pan,tone,note:hit.note+octave,start:t,end:t+length,shakeInfo:{note:hit.note+octave,rate,level,destination:this.body,pan:pan.pan.value,cutoff:hit.brightness}};this.voices.add(v);source.onended=()=>{for(const n of [source,gain,pan,tone])n.disconnect();this.voices.delete(v);};source.start(t);source.stop(t+length+.005);
  }
  return {...hit,duration,time:t};
 }
}
