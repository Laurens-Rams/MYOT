import {drumVolume} from './instrument-levels.js';
import {playSaw} from './maps-saw-voice.js';
const unit=x=>Math.max(0,Math.min(1,Number(x)||0));
// The two-note saw voice and short echo from preview 3, without its extra drum kit.
export function playPanningChop(player,o){
 const ctx=player.context;
 if(!(o.amount>0&&o.volume>0&&o.velocity>0)||!Number.isInteger(o.track)||o.track<1||o.track>5||ctx.state!=='running'&&typeof ctx.startRendering!=='function')return false;
 const at=ctx.currentTime+Math.max(0,o.delay||0),gain=ctx.createGain(),destination=o.packetLayer?player.packetOutput(o.track):player.chopOutput(o.track),nodes=[gain];
 const level=o.level*unit(o.amount)*drumVolume(o.volume)*Math.min(1.2,o.velocity/110),voice={track:o.track,gain,at,panningChop:true,packetLayer:!!o.packetLayer};
 gain.connect(destination);
 const done=()=>{nodes.forEach(n=>n.disconnect());player.voices.delete(voice);};
 if(o.sample==='panChopBass'){
  gain.gain.value=level;voice.source=playSaw(ctx,gain,{at,note:29,length:.13,accent:o.accent,kind:0,open:o.brightness,bpm:o.bpm,kickAt:at+o.kickOffsetBeats*60/o.bpm,onended:done});
 }else{
  const filter=ctx.createBiquadFilter(),stereo=ctx.createStereoPanner(),echo=ctx.createDelay(2),eg=ctx.createGain(),eh=ctx.createBiquadFilter();nodes.push(filter,stereo,echo,eg,eh);
  filter.type='lowpass';filter.Q.value=.8;filter.frequency.setValueAtTime(1700*o.brightness,at);filter.frequency.exponentialRampToValueAtTime(380,at+.24);stereo.pan.value=o.pan||0;
  gain.disconnect();filter.connect(gain).connect(stereo).connect(destination);
  gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+.006);gain.gain.exponentialRampToValueAtTime(.001,at+.16);gain.gain.linearRampToValueAtTime(0,at+.34);
  echo.delayTime.value=60/o.bpm*.75;eg.gain.value=.14;eh.type='highpass';eh.frequency.value=500;gain.connect(echo).connect(eh).connect(eg).connect(destination);
  const sources=[];
  for(const d of [0,7]){const osc=ctx.createOscillator(),g=ctx.createGain();osc.type='sawtooth';osc.frequency.value=440*2**((o.noteTarget+d-69)/12);g.gain.value=.5;osc.connect(g).connect(filter);osc.start(at);osc.stop(at+.36);sources.push(osc);nodes.push(osc,g);}
  const timer=ctx.createConstantSource(),silent=ctx.createGain();timer.offset.value=0;silent.gain.value=0;timer.connect(silent).connect(destination);nodes.push(timer,silent);timer.start(at);timer.stop(at+1.2);timer.onended=done;
  voice.source={stop:when=>{sources.forEach(s=>{try{s.stop(when);}catch{}});try{timer.stop(when+.4);}catch{}}};
 }
 player.voices.add(voice);return true;
}
