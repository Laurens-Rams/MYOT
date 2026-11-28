import {performanceRoleMix} from './guitar-performance.js';
import {GUITAR_DEFAULTS,clamp,guitarDistanceProfile} from './guitar-model.js';
import {guitarDistortionCurve} from './guitar-audio.js';
// The portable engine has sustained harmonic strings, separate role amps and
// continuous pitch expression. It does not pretend to be Ableton Tension.
export class GuitarBandAudio {
 constructor(ctx){
  this.ctx=ctx;this.roles={};this.voices=new Set();this.stats={notes:0,steals:0};this.p={...GUITAR_DEFAULTS};this.output=ctx.createGain();
  this.level=ctx.createGain();this.guard=ctx.createDynamicsCompressor();Object.entries({threshold:-9,knee:6,ratio:10,attack:.002,release:.12}).forEach(([k,v])=>this.guard[k].value=v);
  this.level.connect(this.guard);this.gate=ctx.createGain();this.gate.gain.value=0;this.guard.connect(this.gate);this.peakGuard=ctx.createWaveShaper();this.peakGuard.oversample='2x';const curve=new Float32Array(16385);for(let i=0;i<curve.length;i++){const x=i*2/(curve.length-1)-1;curve[i]=Math.abs(x)<=.85?x:Math.sign(x)*(.85+.15*Math.tanh((Math.abs(x)-.85)/.15));}this.peakGuard.curve=curve;this.gate.connect(this.peakGuard);this.peakGuard.connect(this.output);
  const real=new Float32Array(65),imag=new Float32Array(65);for(let h=1;h<65;h++)imag[h]=Math.sin(h*.21*Math.PI)/(h**1.25)*(h%2?1:.72);
  this.wave=ctx.createPeriodicWave(real,imag);
  for(const [role,pan]of [['rhythm',-.28],['lead',.12],['answer',.48]]){
   const input=ctx.createGain(),hp=ctx.createBiquadFilter(),amp=ctx.createWaveShaper(),cab=ctx.createBiquadFilter(),volume=ctx.createGain(),stereo=ctx.createStereoPanner();
   hp.type='highpass';hp.frequency.value=role==='rhythm'?25:90;amp.oversample='4x';cab.type='lowpass';cab.Q.value=.55;volume.gain.value=0;stereo.pan.value=pan;
   input.connect(hp);hp.connect(amp);amp.connect(cab);cab.connect(volume);volume.connect(stereo);stereo.connect(this.level);
   const delay=ctx.createDelay(2),wet=ctx.createGain(),feedback=ctx.createGain(),low=ctx.createBiquadFilter();low.frequency.value=2400;stereo.connect(delay);delay.connect(low);low.connect(wet);wet.connect(this.level);low.connect(feedback);feedback.connect(delay);feedback.gain.value=.24;
   this.roles[role]={input,hp,amp,cab,volume,stereo,delay,wet,feedback,pan,entry:0};
  }
  this.set(this.p);
 }
 set(params,bpm=120,distance=.5){
  this.p={...GUITAR_DEFAULTS,...params};const p=this.p,t=this.ctx.currentTime,profile=guitarDistanceProfile(distance,p),tone=clamp(p.performance_tone+.2*profile.near-.12*profile.far);
  this.level.gain.setTargetAtTime(p.volume,t,.025);
  for(const [role,r]of Object.entries(this.roles)){
   r.volume.gain.setTargetAtTime(.14*performanceRoleMix(role,p,r.entry),t,.08);
   const drive=role==='rhythm'?p.rhythm_drive:p.lead_drive*(role==='answer'?.75:1),key=`${p.distortion_style}|${drive}`;
   if(r.key!==key){r.amp.curve=guitarDistortionCurve(p.distortion_style,drive);r.key=key;}
   r.cab.frequency.setTargetAtTime(650+10000*tone**1.6,t,.03);r.stereo.pan.setTargetAtTime(r.pan*p.performance_width*1.7,t,.03);
   r.hp.frequency.setTargetAtTime(role==='rhythm'?12+24*(1-profile.far):25+85*(1-profile.far),t,.03);
   r.delay.delayTime.setTargetAtTime(Math.min(1.8,60/bpm*(role==='rhythm'?.5:.75)),t,.03);
   r.wet.gain.setTargetAtTime(p.performance_space*(role==='rhythm'?.18:.65),t,.03);
  }
 }
 release(v,at=this.ctx.currentTime,fade=.035){
  if(v.released)return;v.released=true;v.gain.gain.cancelAndHoldAtTime(at);v.gain.gain.linearRampToValueAtTime(0,at+fade);for(const o of v.osc)try{o.stop(at+fade+.005);}catch{}
 }
 play(hits,base=this.ctx.currentTime){
  this.finishing=false;this.finishAt=Infinity;this.gate.gain.cancelAndHoldAtTime(this.ctx.currentTime);this.gate.gain.setTargetAtTime(1,this.ctx.currentTime,.004);
  for(const h of hits){
   const t=Math.max(this.ctx.currentTime,h.at??base+(h.delay||0)),role=h.role||h.layer,r=this.roles[role];if(!r)continue;
   r.entry=h.entry??1;r.volume.gain.setTargetAtTime(.14*performanceRoleMix(role,this.p,r.entry),t,.08);
   const duration=Math.min(8,h.duration||.25),end=t+duration+.06;
   for(const v of this.voices)if(!v.released&&v.start<=t&&v.end>t&&(role!=='rhythm'&&v.role===role||v.role===role&&v.note===h.note))this.release(v,t,h.legato?.07:.025);
   while([...this.voices].filter(v=>!v.released&&v.start<=t&&v.end>t).length>=32){this.release([...this.voices].find(v=>!v.released&&v.start<=t&&v.end>t),t,.015);this.stats.steals++;}
   const gain=this.ctx.createGain(),filter=this.ctx.createBiquadFilter();filter.type='lowpass';filter.Q.value=.5;
   const muted=h.muted,cut=muted?700+3000*(1-this.p.rhythm_mute):2200+9000*this.p.performance_tone;
   filter.frequency.setValueAtTime(cut,t);filter.frequency.exponentialRampToValueAtTime(Math.max(180,cut*(muted?.18:.65)),t+Math.min(.3,duration));
   gain.connect(filter);filter.connect(r.input);const attack=h.legato?.016:muted?.002:.005,level=h.gain*.42;
   gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(level,t+Math.min(attack,duration*.4));
   gain.gain.exponentialRampToValueAtTime(Math.max(.00001,level*(muted?.06:.6)),t+duration*.84);gain.gain.linearRampToValueAtTime(0,end);
   const osc=[],frequency=440*2**((h.note-69)/12),bend=h.bend||0,slide=h.slide||0;
   for(const detune of role==='rhythm'?[-3,3]:[0]){
    const o=this.ctx.createOscillator();o.setPeriodicWave(this.wave);o.frequency.value=frequency;
    o.detune.setValueAtTime(detune-(bend||slide)*100,t);o.detune.linearRampToValueAtTime(detune,t+(bend?Math.min(duration*.55,.3):.09));o.connect(gain);o.start(t);o.stop(end+.005);osc.push(o);
   }
   let lfo,depth;if(h.vibrato>0){lfo=this.ctx.createOscillator();depth=this.ctx.createGain();lfo.frequency.value=5.3;depth.gain.setValueAtTime(0,t);depth.gain.linearRampToValueAtTime(h.vibrato*100,t+Math.min(duration*.4,.25));lfo.connect(depth);for(const o of osc)depth.connect(o.detune);lfo.start(t);lfo.stop(end+.005);}
   const v={role,note:h.note,start:t,end,gain,osc,level,released:false};this.voices.add(v);this.stats.notes++;
   osc[0].onended=()=>{for(const o of osc)o.disconnect();lfo?.disconnect();depth?.disconnect();gain.disconnect();filter.disconnect();this.voices.delete(v);};
  }
 }
 finish(at=this.ctx.currentTime){if(this.finishing)return;this.finishing=true;const t=at,last=Math.max(t,...[...this.voices].filter(v=>!v.released).map(v=>v.end));this.finishAt=last+.5+this.p.quiet_release;this.gate.gain.cancelAndHoldAtTime(t);this.gate.gain.setValueAtTime(1,last+.4);this.gate.gain.linearRampToValueAtTime(0,this.finishAt);}
 silence(seconds=.035){this.finishing=false;this.gate.gain.cancelAndHoldAtTime(this.ctx.currentTime);this.gate.gain.linearRampToValueAtTime(0,this.ctx.currentTime+seconds);for(const v of this.voices)this.release(v,this.ctx.currentTime,seconds);for(const r of Object.values(this.roles)){r.wet.gain.cancelScheduledValues(this.ctx.currentTime);r.wet.gain.setTargetAtTime(0,this.ctx.currentTime,.01);}this.finishAt=this.ctx.currentTime+seconds;}
}
