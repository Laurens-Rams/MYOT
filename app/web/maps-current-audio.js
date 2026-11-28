import {drumVolume} from './instrument-levels.js';
import {fromBase64} from './string-audio.js';
const unit=x=>Math.max(0,Math.min(1,Number(x)||0));
export async function loadCurrentAudio(player){
 if(player.currentLoading)return player.currentLoading;
 player.currentLoading=(async()=>{
  const {CURRENT_AUDIO}=await import('./maps-current-samples.js');
  player.currentManifest=CURRENT_AUDIO;player.currentBuffers=new Map();
  // Decode in small groups to avoid a large synchronous burst on sound start.
  const entries=Object.entries(player.currentManifest);
  for(let i=0;i<entries.length;i+=4)await Promise.all(entries.slice(i,i+4).map(async([name,item])=>{
   const bytes=fromBase64(item.audio);
   player.currentBuffers.set(name,await player.context.decodeAudioData(bytes.buffer));
  }));
 })().catch(e=>{player.currentLoading=null;throw e;});return player.currentLoading;
}
export function currentOutput(player,track){
 player.currentOutputs??=new Map();if(player.currentOutputs.has(track))return player.currentOutputs.get(track);
 const c=player.context,melody=c.createGain(),bed=c.createGain(),send=c.createGain(),room=c.createConvolver(),guard=c.createDynamicsCompressor();
 melody.gain.value=0;bed.gain.value=0;room.normalize=false;room.buffer=player.currentBuffers.get('room');
 guard.threshold.value=-7;guard.knee.value=6;guard.ratio.value=3;guard.attack.value=.006;guard.release.value=.16;
 send.connect(room).connect(melody);melody.connect(guard);player.router.connectPhone(c,guard,track,{traffic:false});player.router.connectPhone(c,bed,track,{traffic:false,texture:false});
 const output={melody,bed,send};player.currentOutputs.set(track,output);return output;
}
export function setCurrentGains(player,track,melodyGain,bedGain,delay=0){
 if(!player.currentBuffers?.size)return;
 const b=currentOutput(player,track),at=player.context.currentTime+Math.max(0,delay);
 b.melody.gain.setTargetAtTime(unit(melodyGain),at,.025);b.bed.gain.setTargetAtTime(unit(bedGain),at,.018);
}
export function fadeCurrent(player,track,seconds=.18,delay=0){
 const at=player.context.currentTime+Math.max(0,delay);
 for(const v of player.voices)if(v.track===track&&v.current){
  const g=v.gain.gain;if(g.cancelAndHoldAtTime)g.cancelAndHoldAtTime(at);else{g.cancelScheduledValues(at);g.setValueAtTime(g.value,at);}
  g.linearRampToValueAtTime(0,at+seconds);try{v.source.stop(at+seconds+.01);}catch{}
 }
}
export function playCurrent(player,o){
 const ctx=player.context,own=o.sample?.startsWith('current:'),key=own?o.sample.slice(8):o.sample;
 if(!(o.amount>0&&o.volume>0&&o.velocity>0)||!Number.isInteger(o.track)||o.track<1||o.track>5||ctx.state!=='running'&&typeof ctx.startRendering!=='function')return false;
 const buffer=own?player.currentBuffers?.get(key):player.buffers.get(key);if(!buffer||!player.currentBuffers?.size)return false;
 const at=ctx.currentTime+Math.max(0,o.delay||0),source=ctx.createBufferSource(),gain=ctx.createGain(),high=ctx.createBiquadFilter(),filter=ctx.createBiquadFilter(),output=currentOutput(player,o.track);
 const rate=o.rate||1,length=Math.min(o.length,Math.max(.01,(buffer.duration-(o.offset||0))/rate));
 source.buffer=buffer;source.playbackRate.value=o.stretch?buffer.duration/o.length:rate;
 high.type='highpass';high.frequency.value=o.hp||20;high.Q.value=.6;
 filter.type='lowpass';filter.frequency.value=o.lp||(o.currentDrum?18000:650+900*unit(o.colour??.55));filter.Q.value=.65;
 const level=o.level*unit(o.amount)*drumVolume(o.volume)*Math.min(1.2,o.velocity/110)*(own?player.currentManifest[key].gain:1);
 source.connect(high).connect(filter).connect(gain).connect(o.currentDrum?output.bed:output.melody);
 const nodes=[source,gain,high,filter];
 gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+(o.fade||.003));
 gain.gain.setValueAtTime(level,at+Math.max(.004,length-.012));gain.gain.linearRampToValueAtTime(0,at+length);
 if(o.role==='current-return-tail')gain.gain.linearRampToValueAtTime(0,at+Math.min(.6,length));
 if(o.role==='current-drop-pulse')output.bed.gain.setValueAtTime(1,at);
 if(!o.currentDrum){
  const wet=ctx.createGain(),echo=ctx.createDelay(2),eg=ctx.createGain();nodes.push(wet,echo,eg);
  wet.gain.value=o.role==='current-pad'?.65:.3;gain.connect(wet).connect(output.send);
  echo.delayTime.value=60/o.bpm*.75;eg.gain.value=.12;gain.connect(echo).connect(eg).connect(output.melody);
  // Clocked pumping applies to the whole note, including sustained pads.
  const duck=ctx.createGain();nodes.push(duck);gain.disconnect();gain.connect(duck).connect(output.melody);duck.connect(wet);duck.connect(echo);
  const beatSeconds=60/o.bpm,phase=((o.beat%1)+1)%1,first=at-phase*beatSeconds;
  duck.gain.setValueAtTime(.34+.66*Math.min(1,phase*beatSeconds/.13),at);
  for(let q=first;q<at+length;q+=beatSeconds){if(q>=at)duck.gain.setValueAtTime(.34,q);if(q+.13>at)duck.gain.linearRampToValueAtTime(1,q+.13);}
 }
 const voice={track:o.track,gain,source,at,current:true};player.voices.add(voice);
 // Buffer end is bounded; a zero-amplitude timer lets the short echo finish.
 const timer=ctx.createConstantSource(),silent=ctx.createGain();nodes.push(timer,silent);timer.offset.value=0;silent.gain.value=0;timer.connect(silent).connect(output.melody);
 timer.onended=()=>{for(const n of nodes)n.disconnect();player.voices.delete(voice);};timer.start(at);timer.stop(at+length+60/o.bpm*.75+.02);
 source.start(at,o.offset||0);source.stop(at+length+.005);return true;
}
