import {drumVolume} from './instrument-levels.js';
import {followTempo} from './tempo-voice.js';
import {REFERENCE_SOURCE_BPM} from './maps-reference-recordings.js';
// Direct playback of the user-supplied recording. No synthesizer, added EQ,
// reverb or compression. The retained source mix already contains those.
export function playRecordedVoice(player,o){
 const ctx=player.context,buffer=player.buffers.get(o.sample);
 if(!buffer||!(o.amount>0&&o.volume>0&&o.velocity>0)||!Number.isInteger(o.track)||o.track<1||o.track>5||ctx.state!=='running'&&typeof ctx.startRendering!=='function')return false;
 const at=ctx.currentTime+Math.max(0,o.delay||0),bpm=o.voiceBpm||o.bpm||144,rate=bpm/REFERENCE_SOURCE_BPM,beats=Math.min(4,Math.max(.01,o.beats??4)),duration=Math.min(buffer.duration/rate,beats*60/bpm);
 const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;source.playbackRate.value=rate;
 const level=Math.min(1,o.amount)*drumVolume(o.volume)*Math.min(1,o.velocity/124)*.95;
 gain.gain.setValueAtTime(level,at);
 // Full bars have anti-click edges in the source; only truncated last bars
 // require a new fade, so the original interior waveform stays unchanged.
 if(beats<3.999){gain.gain.setValueAtTime(level,at+Math.max(0,duration-.008));gain.gain.linearRampToValueAtTime(0,at+duration);}
 source.connect(gain);gain.connect(player.recordingOutput(o.track));
 const voice={track:o.track,source,gain,at,recorded:true};followTempo(voice,{bpm,rate,length:duration,level});player.voices.add(voice);
 source.onended=()=>{source.disconnect();gain.disconnect();player.voices.delete(voice);};source.start(at);source.stop(at+duration);return true;
}
