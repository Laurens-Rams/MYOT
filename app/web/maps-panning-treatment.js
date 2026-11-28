import {drumVolume} from './instrument-levels.js';
const unit=x=>Math.max(0,Math.min(1,Number(x)||0));
export const PANNING_TREATMENTS={0:'Original Machined',1:'Resonant machine · strong',2:'Rhythmic shutter · strong',3:'Metal modulation · strong'};
export function playPanningTreatment(player,o){
 const ctx=player.context,buffer=player.buffers.get(o.sample);
 if(!buffer||!Number.isInteger(o.track)||o.track<1||o.track>5||!(o.amount>0&&o.volume>0)||ctx.state!=='running'&&typeof ctx.startRendering!=='function')return false;
 const at=ctx.currentTime+Math.max(0,o.delay||0),sec=60/o.bpm,duration=(o.beats||2)*sec,depth=unit(o.treatmentDepth??1),m=unit(o.movement),p=unit(o.tension),kind=o.treatment;
 const source=ctx.createBufferSource(),high=ctx.createBiquadFilter(),drive=ctx.createWaveShaper(),filter=ctx.createBiquadFilter(),mod=ctx.createGain(),gain=ctx.createGain(),dry=ctx.createGain(),wet=ctx.createGain(),nodes=[source,high,drive,filter,mod,gain,dry,wet];
 source.buffer=buffer;source.loop=true;source.playbackRate.value=o.bpm/(o.sourceBpm||125);
 high.type='highpass';high.frequency.value=160;high.Q.value=.7;
 const curve=new Float32Array(1025);for(let i=0;i<curve.length;i++)curve[i]=Math.tanh((i/512-1)*(2+4*depth))/2;drive.curve=curve;drive.oversample='4x';
 filter.type='lowpass';filter.Q.value=kind===1?2+5*depth:kind===3?2.8:.8;
 const values=new Float32Array(256);
 for(let i=0;i<values.length;i++){
  const beat=i/(values.length-1)*(o.beats||2),pulse=(.5+.5*Math.cos(2*Math.PI*beat/(kind===1?.75:1)))**2;
  values[i]=kind===1?240+(1000+4500*m+1600*p)*pulse:kind===2?450+6500*(Math.floor(beat*4)%3===0?1:.35):600+(1000+3500*m)*pulse;
 }
 filter.frequency.setValueCurveAtTime(values,at,duration);
 if(kind===2){
  for(let b=0;b<(o.beats||2);b+=.25){const open=[1,.15,.85,.05,1,.3,.06,.8][Math.round(b*4)%8];mod.gain.setValueAtTime(1-depth+depth*open,at+b*sec);mod.gain.linearRampToValueAtTime(1-depth+depth*open,at+b*sec+.003);}
 }else if(kind===3){
  const osc=ctx.createOscillator(),amt=ctx.createGain();osc.type='sine';osc.frequency.setValueAtTime(67+35*m,at);osc.frequency.linearRampToValueAtTime(93+70*p,at+duration);amt.gain.value=.8*depth;mod.gain.value=1-depth*.5;osc.connect(amt);amt.connect(mod.gain);osc.start(at);osc.stop(at+duration+.03);nodes.push(osc,amt);
 }
 const level=unit(o.amount)*drumVolume(o.volume)*Math.min(1,o.velocity/110)*(.8+.55*depth);
 gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+.008);gain.gain.setValueAtTime(level,at+duration-.012);gain.gain.linearRampToValueAtTime(0,at+duration);
 dry.gain.value=1-depth;wet.gain.value=depth;source.connect(high);high.connect(dry);dry.connect(gain);high.connect(drive);drive.connect(filter);filter.connect(mod);mod.connect(wet);wet.connect(gain);gain.connect(o.responsive===false?player.output(o.track):player.motionOutput(o.track));
 const voice={track:o.track,gain,source,at};player.voices.add(voice);
 source.onended=()=>{nodes.forEach(n=>n.disconnect());player.voices.delete(voice);};
 source.start(at,((o.offsetBeats||0)*60/(o.sourceBpm||125))%buffer.duration);source.stop(at+duration+.02);return true;
}
