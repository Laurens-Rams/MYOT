import {drumVolume} from './instrument-levels.js';
import {followTempo} from './tempo-voice.js';
export function playCarbon(player,o){
 const c=player.context,b=player.buffers.get(o.sample);
 if(!b||!(o.amount>0&&o.volume>0&&o.velocity>0)||!Number.isInteger(o.track)||o.track<1||o.track>5)return false;
 player.carbonOutputs??=new Map();
 if(!player.carbonOutputs.has(o.track)){
  const bed=c.createGain(),perc=c.createGain();
  // Keep the selected kick/bass balance; existing panning textures can still
  // colour percussion. The common instrument route retains volume/fades/mute.
  player.router.connectPhone(c,bed,o.track,{traffic:false,texture:false});
  player.router.connectPhone(c,perc,o.track,{traffic:false});
  player.carbonOutputs.set(o.track,{bed,perc});
 }
 const at=c.currentTime+Math.max(0,o.delay||0),rate=o.rate||1,len=Math.min(o.length,b.duration/rate),s=c.createBufferSource(),g=c.createGain();
 if(!(len>.005))return false;
 s.buffer=b;s.playbackRate.value=rate;
 const level=o.level*Math.min(1,o.amount)*drumVolume(o.volume)*Math.min(1.2,o.velocity/110);
 g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(level,at+.001);g.gain.setValueAtTime(level,at+Math.max(.002,len-.003));g.gain.linearRampToValueAtTime(0,at+len);
 s.connect(g).connect(player.carbonOutputs.get(o.track)[o.role==='carbon-percussion'?'perc':'bed']);
 const voice={track:o.track,source:s,gain:g,at,selectedGroup:'carbon'};if(o.role!=='carbon-kick')followTempo(voice,{bpm:o.bpm,rate,length:len,level});player.voices.add(voice);
 s.onended=()=>{s.disconnect();g.disconnect();player.voices.delete(voice);};s.start(at);s.stop(at+len+.003);return true;
}
