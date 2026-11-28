import {unit} from './neutral-sound.js';
import {fromBase64} from './string-audio.js';
// Independent layer trim around the original Radio Acid engine.
export const NEUTRAL_ACID_GAIN=1.6;
export const NEUTRAL_CHARACTERS={light:{rates:[1,.5,2],mix:[.62,.18,.055],high:155},deep:{rates:[.5,.25,1],mix:[.7,.42,.16],high:85}};
const decoded=new WeakMap();
// Equal-power overlap of the tail with the head. The wrap then joins adjacent
// source samples; both octaves can loop indefinitely without an amplitude step.
export function seamlessNeutralLoop(ctx,source,seconds=3){
 const overlap=Math.min(Math.floor(source.length/4),Math.round(seconds*source.sampleRate)),length=source.length-overlap;
 const loop=ctx.createBuffer(source.numberOfChannels,length,source.sampleRate);let peak=0;
 for(let c=0;c<source.numberOfChannels;c++){
  const input=source.getChannelData(c),out=loop.getChannelData(c);
  for(let i=0;i<length;i++){
   if(i<length-overlap)out[i]=input[i+overlap];
   else{const j=i-(length-overlap),phase=j/overlap*Math.PI/2;out[i]=input[i+overlap]*Math.cos(phase)+input[j]*Math.sin(phase);}
   peak=Math.max(peak,Math.abs(out[i]));
  }
 }
 const trim=peak>.9?.9/peak:1;
 if(trim<1)for(let c=0;c<loop.numberOfChannels;c++){const a=loop.getChannelData(c);for(let i=0;i<a.length;i++)a[i]*=trim;}
 return loop;
}
export function loadNeutralSample(ctx){
 if(!decoded.has(ctx))decoded.set(ctx,(async()=>{
  const {audioBase64}=await import('./neutral-drone-sample.js');
  const bytes=fromBase64(audioBase64);
  return seamlessNeutralLoop(ctx,await ctx.decodeAudioData(bytes.buffer));
 })());return decoded.get(ctx);
}
export function neutralRoom(ctx){
 const b=ctx.createBuffer(2,ctx.sampleRate*3.4,ctx.sampleRate);let seed=21873;
 for(let c=0;c<2;c++){const a=b.getChannelData(c);let low=0;
  for(let i=0;i<a.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;low=.82*low+.18*(seed/2147483648-1);const t=i/ctx.sampleRate;a[i]=t<.045?0:low*Math.exp(-t*2.1)*(1-Math.exp(-(t-.045)*12));}
 }return b;
}
function target(param,value,at,tau=.12){param.setTargetAtTime(value,at,tau);}
export function neutralEnvelope(param,value,at,tau,expiresAt){
 if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(at);else param.cancelScheduledValues(at);
 param.setTargetAtTime(value,at,tau);if(value>0)param.setTargetAtTime(0,Math.max(at,expiresAt),.035);
}
export class NeutralVoice {
 constructor(ctx,sample,room,track){
  Object.assign(this,{ctx,track});
  const gain=(v=1)=>{const n=ctx.createGain();n.gain.value=v;return n;},filter=(type,hz,q=.5)=>{const n=ctx.createBiquadFilter();n.type=type;n.frequency.value=hz;n.Q.value=q;return n;};
  this.siteOutput=gain(0);this.drone=gain(0);this.tone=gain(0);this.acid=gain(0);this.bursts=gain(0);this.bus=gain();this.output=gain(0);this.gain=gain(0);
  this.droneFilter=filter('lowpass',2400,.65);const droneHigh=this.droneHigh=filter('highpass',155);
  this.drone.connect(droneHigh);droneHigh.connect(this.droneFilter);this.droneDuck=gain(1);this.droneFilter.connect(this.droneDuck);this.droneDuck.connect(this.bus);
  const convolver=ctx.createConvolver();convolver.buffer=room;this.wet=gain(.3);this.droneFilter.connect(convolver);convolver.connect(this.wet);this.wet.connect(this.droneDuck);
  this.layers=NEUTRAL_CHARACTERS.light.rates.map((rate,i)=>{
   const source=ctx.createBufferSource(),mix=gain(NEUTRAL_CHARACTERS.light.mix[i]),pan=ctx.createStereoPanner();pan.pan.value=[-.28,.34,.08][i];source.buffer=sample;source.loop=true;source.playbackRate.value=rate;
   source.connect(mix);mix.connect(pan);pan.connect(this.drone);source.start(0,(track*3.73+i*8.17)%sample.duration);return {source,rate,mix};
  });
  this.osc=ctx.createOscillator();this.osc.type='sine';this.osc.frequency.value=110;
  this.harmonic=ctx.createOscillator();this.harmonic.type='triangle';const harmonicGain=gain(.12);this.harmonic.frequency.value=220;
  this.osc.connect(this.tone);this.harmonic.connect(harmonicGain);harmonicGain.connect(this.tone);this.tone.connect(this.bus);this.osc.start();this.harmonic.start();
  this.acid.connect(this.bus);this.bursts.connect(this.bus);
  const high=filter('highpass',28),compressor=ctx.createDynamicsCompressor();Object.entries({threshold:-14,knee:10,ratio:5,attack:.006,release:.24}).forEach(([k,v])=>compressor[k].value=v);
  this.bus.connect(high);high.connect(compressor);compressor.connect(this.gain);this.gain.connect(this.output);
 }
 // Identical soft two-note pickup for every new website, through this phone's Neutral bus.
 playSite(delay=0){
  const at=this.ctx.currentTime+delay;
  for(const [offset,hz,level] of [[0,523.25,.27],[.085,783.99,.115]]){
   const osc=this.ctx.createOscillator(),amp=this.ctx.createGain(),start=at+offset;
   osc.type='triangle';osc.frequency.value=hz;osc.connect(amp);amp.connect(this.siteOutput);
   amp.gain.setValueAtTime(.0001,start);amp.gain.exponentialRampToValueAtTime(level,start+.012);
   amp.gain.setValueAtTime(level,start+.050);amp.gain.exponentialRampToValueAtTime(.0001,start+.39);
   osc.onended=()=>{osc.disconnect();amp.disconnect();};osc.start(start);osc.stop(start+.40);
  }
 }
 update({input,acidActive=false,now,receivedAt,settings:p,music={},normalise=1}){
  const ctx=this.ctx,at=ctx.currentTime,ready=!!input?.ready&&input.instrument==='neutral',near=unit(input?.closeness),legacy=p.mode==='tone';
  const bend=(near-.5)*(legacy?14:p.pitchSpan),root=Number.isInteger(music.root)?music.root:9;
  const frequency=legacy?110*2**(bend/12):440*2**((36+root+bend-69)/12);
  target(this.osc.frequency,frequency,at,legacy?.055:.55);target(this.harmonic.frequency,frequency*2,at,legacy?.055:.55);
  target(this.output.gain,p.volume*normalise,at,.1);
  target(this.tone.gain,legacy?.12:.12*p.tone,at,.18);target(this.drone.gain,legacy?0:.65*p.drone,at,.3);target(this.acid.gain,legacy?0:p.acid*NEUTRAL_ACID_GAIN,at,.08);
  const light=p.character!=='deep',character=NEUTRAL_CHARACTERS[light?'light':'deep'];
  target(this.bursts.gain,!legacy&&p.kinetic?p.kineticLevel:0,at,.04);
  target(this.droneHigh.frequency,character.high,at,.4);
  target(this.wet.gain,legacy?0:(light?.28:.55)*p.space,at,.3);
  const drift=Math.sin(at*(.19+.013*this.track)+this.track*1.7)*p.drift;
  target(this.droneFilter.frequency,(light?1300:500)+(light?3400:2800)*p.brightness+650*near+400*drift,at,.65);
  this.layers.forEach(({source,mix},i)=>{target(source.playbackRate,character.rates[i]*2**((bend+[.065,-.08,.025][i]*p.drift)/12),at,.6);target(mix.gain,character.mix[i]*(light?1+.08*Math.sin(at*.31+i*2):1),at,.4);});
  target(this.droneDuck.gain,ready&&!legacy&&p.acid>0&&acidActive?.7:1,at,.12);
  const expiresAt=at+Math.max(0,Math.min(1,(receivedAt+1000-now)/1000));
  neutralEnvelope(this.gain.gain,ready?1:0,at,ready?.07:.02,expiresAt);
  neutralEnvelope(this.siteOutput.gain,ready?p.volume*normalise:0,at,.012,expiresAt);
 }
}
