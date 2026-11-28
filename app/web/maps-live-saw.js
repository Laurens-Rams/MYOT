import {playSaw} from './maps-saw-voice.js';
const unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
// Preserve the accepted synthesis, with a per-phone cancellable output and
// kick ducking aligned to the musical clock, not AudioContext time zero.
export function playLiveSaw(player,o){
 const ctx=player.context,at=ctx.currentTime+Math.max(0,o.delay||0),gain=ctx.createGain();
 gain.gain.value=unit(o.amount)*unit(o.volume??1)*unit(o.velocity/100);
 gain.connect(player.output(o.track));
 const voice={track:o.track,gain,at,dropSaw:true};
 const echo=ctx.createDelay(2),high=ctx.createBiquadFilter(),low=ctx.createBiquadFilter(),wet=ctx.createGain();
 high.type='highpass';high.frequency.value=230;low.type='lowpass';low.frequency.value=1800;
 echo.delayTime.value=60/o.bpm*.75;wet.gain.value=o.sawKind===1?.17:.07;
 gain.connect(high);high.connect(low);low.connect(echo);echo.connect(wet);wet.connect(player.output(o.track));
 voice.source=playSaw(ctx,gain,{at,note:o.noteTarget,length:o.length,accent:o.accent??1,chord:o.chord,kind:o.sawKind,
  open:unit(o.brightness),bpm:o.bpm,kickAt:at+(o.kickOffsetBeats||0)*60/o.bpm,colour:unit(o.colour??1),
  onended:()=>{gain.disconnect();player.voices.delete(voice);}});
 // A separate silent timer retains the short echo tail, then frees its nodes.
 const timer=ctx.createOscillator(),silent=ctx.createGain();silent.gain.value=0;timer.connect(silent);silent.connect(player.output(o.track));
 timer.onended=()=>{for(const n of [echo,high,low,wet,timer,silent])n.disconnect();};timer.start(at);timer.stop(at+o.length+60/o.bpm*.75+.08);
 player.voices.add(voice);return true;
}
