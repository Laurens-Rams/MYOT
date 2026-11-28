import {drumVolume} from './instrument-levels.js';
const roots={roleHigh:58,roleThree:53,roleGlass:99,roleWobble:41,rolePerc:62};
export function playRole(player,o){
 const {context:ctx}=player,at=ctx.currentTime+Math.max(0,o.delay||0),near=Math.max(0,Math.min(1,o.near??1)),sr=ctx.createBufferSource(),high=ctx.createBiquadFilter(),low=ctx.createBiquadFilter(),gain=ctx.createGain(),pan=ctx.createStereoPanner(),send=ctx.createGain();
 sr.buffer=player.buffers.get(o.sample);const pitch=(o.noteTarget??roots[o.sample])-roots[o.sample]-Math.round((1-near)*12);
 sr.playbackRate.value=2**(pitch/12);
 high.type='highpass';high.frequency.value=o.sample==='roleWobble'?95:180;high.Q.value=.5;
 low.type='lowpass';low.Q.value=o.wobble?1.1:.55;const cutoff=o.dropHook?(1600+3800*Math.max(0,Math.min(1,o.brightness??.5)))*(.8+.2*near):o.sample==='roleGlass'?2300:o.sample==='roleWobble'?850:2600+1500*near;
 low.frequency.setValueAtTime(cutoff,at);low.frequency.exponentialRampToValueAtTime(cutoff*.65,at+o.length);
 const level=Math.min(1,o.amount)*drumVolume(o.volume??1)*Math.min(1,o.velocity/110)*(o.sample==='roleGlass'?1.6:.7);
 const duration=Math.min(sr.buffer.duration/sr.playbackRate.value,o.length+.12),attack=Math.min(duration/4,o.sample==='roleWobble'?.025:.003);
 gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+attack);gain.gain.setTargetAtTime(0,at+Math.max(attack,duration-.07),.018);
 pan.pan.value=o.pan??0;sr.connect(high);high.connect(low);low.connect(gain);gain.connect(pan);pan.connect(o.responsive?player.motionOutput(o.track):player.output(o.track));
 send.gain.value=o.sample==='roleWobble'?.06:.2;gain.connect(send);send.connect(player.space(o.track,o.bpm||125));
 const nodes=[sr,high,low,gain,pan,send];
 if(o.wobble){const lfo=ctx.createOscillator(),depth=ctx.createGain();lfo.type='sine';lfo.frequency.value=(o.bpm||125)/60*o.wobble;depth.gain.value=cutoff*.42;lfo.connect(depth);depth.connect(low.frequency);lfo.start(at);lfo.stop(at+duration+.03);nodes.push(lfo,depth);}
 const voice={track:o.track,source:sr,gain,at,roleVoice:true};player.voices.add(voice);
 sr.onended=()=>{for(const n of nodes)n.disconnect();player.voices.delete(voice);};sr.start(at);sr.stop(at+duration+.03);return true;
}
