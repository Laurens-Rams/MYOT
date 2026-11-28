import {drumVolume} from './instrument-levels.js';
const cached=new WeakMap(),TAU=Math.PI*2;

// A new modal instrument: harmonic 1:2:3 shell modes, brief finger contact and
// a long body decay. No glass material or artist recording is reused.
export function handpanMaterial(ctx,touch=0){
 let cache=cached.get(ctx);if(!cache){cache=new Map();cached.set(ctx,cache);}if(cache.has(touch))return cache.get(touch);
 const rate=24000,duration=3.4,length=Math.round(rate*duration),dry=new Float32Array(length),hz=261.625565;
 let seed=3109+touch,noise=0;
 for(let i=0;i<length;i++){
  const t=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;noise+=.34*((seed/2147483648-1)-noise);
  const phase=TAU*hz*t+.018*(1-Math.exp(-t/.014)),attack=1-Math.exp(-t/.0026),end=Math.min(1,(duration-t)/.14);
  const body=.62*Math.sin(phase)*Math.exp(-t/1.02)+(.23+.035*touch)*Math.sin(phase*2.001)*Math.exp(-t/.72)
   +.145*Math.sin(phase*2.998)*Math.exp(-t/.43)+.032*Math.sin(phase*4.98)*Math.exp(-t/.09);
  dry[i]=end*(attack*body+.10*noise*Math.exp(-t/.011));
 }
 const buffer=ctx.createBuffer(2,length,rate);
 // Baked quiet room reflections: stereo width with no per-hit convolution,
 // delay network or sustained oscillator. Endpoints finish at exact silence.
 for(let ch=0;ch<2;ch++){
  const a=buffer.getChannelData(ch),taps=ch?[.019,.053,.097,.157,.229]:[.031,.067,.113,.181,.263];
  for(let i=0;i<length;i++){let x=dry[i];for(let n=0;n<taps.length;n++)x+=(dry[i-Math.round(taps[n]*rate)]||0)*(.14/(1+n*.7));a[i]=x*.77*Math.min(1,(length-1-i)/(rate*.12));}
 }
 cache.set(touch,buffer);return buffer;
}

export function playHandpan(player,{track,noteTarget,amount=.78,volume=1,velocity=90,delay=0,pan=0,touch=0,length=2.8,handpanLayer=false,handpanFill=false}){
 const ctx=player.context;
 if(!(amount>0&&volume>0&&velocity>0)||!Number.isFinite(noteTarget)||!Number.isInteger(track)||track<1||track>5||ctx.state!=='running'&&typeof ctx.startRendering!=='function')return false;
 const at=ctx.currentTime+Math.max(0,delay),active=[...player.voices].filter(v=>v.track===track&&v.handpan&&v.at<=at&&v.end>at&&!v.fading);
 if(active.length>=8){const old=active[0];old.fading=true;old.gain.gain.setTargetAtTime(0,at,.025);old.source.stop(at+.12);}
 const source=ctx.createBufferSource(),gain=ctx.createGain(),stereo=ctx.createStereoPanner(),filter=ctx.createBiquadFilter();
 source.buffer=handpanMaterial(ctx,touch%2);source.playbackRate.value=2**((Math.max(48,Math.min(77,noteTarget))-60)/12);
 filter.type='lowpass';filter.frequency.value=handpanFill?5400:4600;filter.Q.value=.5;
 const duration=Math.min(source.buffer.duration/source.playbackRate.value,Math.max(handpanFill?.35:1.6,length));
 const level=amount*drumVolume(volume)*Math.min(1,velocity/110)*.52;
 // A small front accent defines each Search strike; the regular packet
 // handpan keeps its existing envelope and level.
 gain.gain.setValueAtTime(level*(handpanFill?1.12:1),at);
 if(handpanFill)gain.gain.setTargetAtTime(level,at+.018,.025);
 gain.gain.setValueAtTime(level,at+duration-.2);gain.gain.linearRampToValueAtTime(0,at+duration);
 stereo.pan.value=Math.max(-.4,Math.min(.4,pan));source.connect(filter).connect(gain).connect(stereo).connect(handpanLayer?player.handpanOutput(track):player.output(track));
 const voice={track,source,gain,at,end:at+duration,handpan:true};player.voices.add(voice);
 source.onended=()=>{for(const node of [source,filter,gain,stereo])node.disconnect();player.voices.delete(voice);};
 source.start(at);source.stop(voice.end+.002);return true;
}
