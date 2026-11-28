import {GUITAR_DEFAULTS,clamp} from './guitar-model.js';
let preparedSamples;
export function loadGuitars(ctx){
 const rate=ctx.sampleRate;
 if(preparedSamples?.rate===rate)return preparedSamples.promise;
 const promise=decodeGuitars(rate).catch(error=>{
  if(preparedSamples?.promise===promise)preparedSamples=null;
  throw error;
 });
 preparedSamples={rate,promise};
 return promise;
}
async function decodeGuitars(rate){
 const ctx=new OfflineAudioContext(2,1,rate);
 const manifest=await fetch(new URL('./assets/guitar/manifest.json',import.meta.url)).then(r=>{if(!r.ok)throw Error('Guitar samples unavailable');return r.json();});
 return new Map(await Promise.all(manifest.map(async row=>{const r=await fetch(new URL('./assets/guitar/'+row.file,import.meta.url));if(!r.ok)throw Error('Guitar sample unavailable');return [row.id,{...row,buffer:await ctx.decodeAudioData(await r.arrayBuffer())}];})));
}
// All five rooms have identical seeded responses. Share the buffers, while
// each phone retains its own convolver and independent ringing tail.
const rooms=new Map();
function impulse(ctx,seconds){
 if(rooms.get(seconds)?.sampleRate===ctx.sampleRate)return rooms.get(seconds);
 const b=ctx.createBuffer(2,ctx.sampleRate*seconds,ctx.sampleRate);let seed=923;
 for(let c=0;c<2;c++){const d=b.getChannelData(c);let low=0;for(let i=0;i<d.length;i++){seed=(1664525*seed+1013904223)>>>0;low=.72*low+.28*(seed/2147483648-1);d[i]=i<ctx.sampleRate*.02?0:low*Math.exp(-7*i/d.length)*.55;}}
 rooms.set(seconds,b);return b;
}
export function guitarDistortionCurve(style,drive){
 const curve=new Float32Array(16384),k=1+clamp(drive,0,2)**1.3*95;
 for(let i=0;i<curve.length;i++){
  const x=i*2/(curve.length-1)-1;
  let y=style==='fuzz'?Math.max(-.78,Math.min(1,x*k*1.8)):Math.tanh(x*k)/Math.tanh(k);
  if(style==='crush'){const steps=Math.max(3,64-56*clamp(drive,0,2));y=Math.round(y*steps)/steps;}
  curve[i]=y;
 }return curve;
}
export class GuitarAudio {
 constructor(ctx,samples){
  this.ctx=ctx;this.samples=samples;this.voices=new Set();this.stats={strikes:0,restrikes:0,steals:0};this.p={...GUITAR_DEFAULTS};
  this.bus=ctx.createGain();this.body=ctx.createGain();this.body.connect(this.bus);this.filter=ctx.createBiquadFilter();this.filter.type='lowpass';this.filter.Q.value=.35;
  this.high=ctx.createBiquadFilter();this.high.type='highpass';this.high.frequency.value=45;
  this.dirty=ctx.createWaveShaper();this.dirty.oversample='2x';this.dirtyGain=ctx.createGain();this.dirty.connect(this.dirtyGain);this.dirtyGain.connect(this.body);
  // Main notes and every added layer reach this amp, not only the octave.
  this.amp=ctx.createWaveShaper();this.amp.oversample='4x';this.ampDry=ctx.createGain();this.ampWet=ctx.createGain();
  this.cab=ctx.createBiquadFilter();this.cab.type='lowpass';this.cab.Q.value=.7;
  this.dc=ctx.createBiquadFilter();this.dc.type='highpass';this.dc.frequency.value=25;
  this.bus.connect(this.high);this.high.connect(this.ampDry);this.ampDry.connect(this.filter);
  this.high.connect(this.amp);this.amp.connect(this.dc);this.dc.connect(this.cab);this.cab.connect(this.ampWet);this.ampWet.connect(this.filter);
  this.mix=ctx.createGain();this.filter.connect(this.mix);
  this.room=ctx.createConvolver();this.room.buffer=impulse(ctx,2.5);this.wet=ctx.createGain();this.filter.connect(this.room);this.room.connect(this.wet);this.wet.connect(this.mix);
  this.air=ctx.createConvolver();this.air.buffer=impulse(ctx,5);this.airLow=ctx.createBiquadFilter();this.airLow.frequency.value=2200;this.airGain=ctx.createGain();this.filter.connect(this.air);this.air.connect(this.airLow);this.airLow.connect(this.airGain);this.airGain.connect(this.mix);
  this.delay=ctx.createDelay(2);this.echoLow=ctx.createBiquadFilter();this.echoLow.frequency.value=3400;this.feedback=ctx.createGain();this.echo=ctx.createGain();
  this.filter.connect(this.delay);this.delay.connect(this.echoLow);this.echoLow.connect(this.feedback);this.feedback.connect(this.delay);this.echoLow.connect(this.echo);this.echo.connect(this.mix);
  this.comp=ctx.createDynamicsCompressor();Object.entries({threshold:-12,knee:12,ratio:4,attack:.003,release:.18}).forEach(([k,v])=>this.comp[k].value=v);
  this.output=ctx.createGain();this.level=ctx.createGain();this.peakGuard=ctx.createWaveShaper();this.peakGuard.oversample='2x';
  const guard=new Float32Array(16385);for(let i=0;i<guard.length;i++){const x=i*2/(guard.length-1)-1,a=Math.abs(x);guard[i]=a<=.85?x:Math.sign(x)*(.85+.15*Math.tanh((a-.85)/.15));}this.peakGuard.curve=guard;
  this.gate=ctx.createGain();this.gate.gain.value=0;this.mix.connect(this.comp);this.comp.connect(this.gate);this.gate.connect(this.level);this.level.connect(this.peakGuard);this.peakGuard.connect(this.output);this.set(this.p);
 }
 set(params,bpm=120){
  const p=this.p={...GUITAR_DEFAULTS,...params},t=this.ctx.currentTime;
  const set=(param,value)=>param.setTargetAtTime(value,t,.025);
  set(this.ampDry.gain,1-clamp(p.distortion_mix));set(this.ampWet.gain,clamp(p.distortion_mix)*(.23+.2/(1+4*p.drive)));
  set(this.cab.frequency,Math.max(500,1800+clamp(p.brightness,-.5,1.1)*4200));
  const ampKey=p.distortion_style+'|'+p.drive;
  if(this.ampKey!==ampKey){this.ampKey=ampKey;this.amp.curve=guitarDistortionCurve(p.distortion_style,p.drive);}
  set(this.high.frequency,p.range_highpass??(p.octave_shift==='down_two'?30:p.octave_shift==='down_one'?55:85));
  set(this.filter.frequency,Math.min(19000,900*16**clamp(p.brightness,-.5,1.1)));set(this.level.gain,p.volume*.48);
  set(this.wet.gain,p.space*.7);set(this.airGain.gain,p.atmosphere*.7);set(this.echo.gain,p.echo*.6);set(this.feedback.gain,clamp(p.feedback,0,.9));
  set(this.delay.delayTime,Math.min(1.8,60/clamp(bpm,20,200)*.75));
  if(this.lastDrive!==p.drive){this.lastDrive=p.drive;const curve=new Float32Array(2048),k=1+p.drive*18;for(let i=0;i<curve.length;i++){const x=i*2/(curve.length-1)-1;curve[i]=Math.tanh(k*x)/Math.tanh(k);}this.dirty.curve=curve;this.dirtyGain.gain.value=1/Math.sqrt(k);}
 }
 release(v,at=this.ctx.currentTime,seconds=.035){
  if(v.released)return;v.released=true;
  // Cancel future notes too: silence/mute must not leave a queued chop.
  v.gain.gain.cancelAndHoldAtTime(at);v.gain.gain.linearRampToValueAtTime(0,at+seconds);try{v.source.stop(at+seconds+.005);}catch{}
 }
 strike(hit,at){
  const p=this.p,row=this.samples.get(p.sample)||this.samples.get('acoustic');if(!row)return;
  const ctx=this.ctx,t=Math.max(ctx.currentTime,at),rate=2**((hit.note-row.midi)/12),short=hit.layer==='chop';
  const duration=Math.min(row.buffer.duration/rate,short?(hit.duration??.12):p.decay*(hit.durationScale??1));
  for(const old of this.voices)if(old.note===hit.note&&old.layer===hit.layer&&!old.released&&old.start<=t&&old.end>t){this.release(old,t);this.stats.restrikes++;}
  const add=(side)=>{
   while([...this.voices].filter(v=>!v.released&&v.start<=t&&v.end>t).length>=64){const old=[...this.voices].find(v=>!v.released&&v.start<=t&&v.end>t);this.release(old,t,.015);this.stats.steals++;}
   const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner();source.buffer=row.buffer;source.playbackRate.value=rate;source.detune.value=side?6:0;
   const start=t+(side?.012:0),end=start+duration,attack=Math.min(short?.004:p.attack,duration*.65),level=hit.gain*(side?p.double*.6:1)/(1+p.double*.25);
   pan.pan.value=(side?1:-1)*clamp(p.width*.55);gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(level,start+attack);gain.gain.exponentialRampToValueAtTime(Math.max(.00001,level*.12),start+duration*.72);gain.gain.linearRampToValueAtTime(0,end);
   if(hit.slide>0){source.detune.setValueAtTime((side?6:0)-hit.slide*100,start);source.detune.linearRampToValueAtTime(side?6:0,start+.07+.025*hit.slide);}
   let wah=null;source.connect(gain);gain.connect(pan);const destination=hit.layer==='octave'?this.dirty:hit.layer==='chop'?this.bus:this.body;
   if(hit.wah>0){wah=ctx.createBiquadFilter();wah.type='lowpass';wah.Q.value=.5+hit.wah*5;wah.frequency.setValueAtTime(Math.min(19000,3200+hit.wah*6800),start);wah.frequency.exponentialRampToValueAtTime(Math.max(180,14000*.045**hit.wah),start+Math.min(.3,duration*.6));pan.connect(wah);wah.connect(destination);}else pan.connect(destination);
   const voice={source,gain,pan,note:hit.note,layer:hit.layer,start,end,released:false,shakeInfo:{note:hit.note,rate,level,destination,pan:pan.pan.value,detune:side?6:0}};this.voices.add(voice);
   source.onended=()=>{source.disconnect();gain.disconnect();pan.disconnect();wah?.disconnect();this.voices.delete(voice);};source.start(start);source.stop(end+.005);
  };
  add(0);if(p.double>.001)add(1);this.stats.strikes++;
 }
 cancelReplies(){for(const v of this.voices)if(v.layer==='reply')this.release(v,this.ctx.currentTime,.035);}
 play(plan,at=this.ctx.currentTime+.006){this.quiet=false;this.finishing=false;this.finishAt=Infinity;const openAt=Math.max(this.ctx.currentTime,at-.006);this.gate.gain.cancelAndHoldAtTime(openAt);this.gate.gain.setTargetAtTime(1,openAt,.004);this.body.gain.cancelAndHoldAtTime(openAt);this.body.gain.linearRampToValueAtTime(1,at+.005);
  const answers=plan.hits.filter(h=>h.layer==='chop');
  if(answers.length){const first=at+answers[0].delay,last=answers.at(-1),duck=1-.85*clamp(this.p.chop/1.6);this.body.gain.setValueAtTime(1,Math.max(at+.005,first-.02));this.body.gain.linearRampToValueAtTime(duck,first);this.body.gain.setValueAtTime(duck,at+last.delay+(last.duration??.12));this.body.gain.linearRampToValueAtTime(1,at+last.delay+(last.duration??.12)+.08);}
  for(const h of plan.hits)this.strike(h,at+h.delay);
 }

 // An ordinary pause ends the phrase, not the notes already struck. Keep
 // the last scheduled string's full envelope, then let the effects settle.
 finish(seconds=this.p.quiet_release,at=this.ctx.currentTime){
  if(this.quiet||this.finishing)return;this.finishing=true;
  const t=Math.max(at,this.ctx.currentTime);
  const lastEnd=Math.max(t,...[...this.voices].filter(v=>!v.released).map(v=>v.end));
  const tail=.2+.8*Math.min(2,Math.max(this.p.space,this.p.atmosphere,this.p.echo));
  const fade=Math.max(.35,seconds),fadeAt=lastEnd+tail;this.finishAt=fadeAt+fade;
  this.gate.gain.cancelAndHoldAtTime(t);this.gate.gain.setValueAtTime(1,fadeAt);this.gate.gain.linearRampToValueAtTime(0,this.finishAt);
 }
 silence(seconds=.035,at=this.ctx.currentTime){if(this.quiet&&!this.finishing)return;this.quiet=true;this.finishing=false;this.finishAt=-Infinity;const t=Math.max(at,this.ctx.currentTime);for(const v of this.voices)this.release(v,t,seconds);this.gate.gain.cancelAndHoldAtTime(t);this.gate.gain.linearRampToValueAtTime(0,t+seconds);}
}
