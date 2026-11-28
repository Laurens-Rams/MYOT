import {drumVolume} from './instrument-levels.js';
import {followTempo} from './tempo-voice.js';
export function playSelected(player,o){
 const c=player.context,buffer=player.buffers.get(o.sample);
 if(!buffer||!(o.amount>0&&o.volume>0&&o.velocity>0)||!Number.isInteger(o.track)||o.track<1||o.track>5)return false;
 const at=c.currentTime+Math.max(0,o.delay||0),rate=o.rate||1,offset=o.offset||0,length=Math.min(o.length,(buffer.duration-offset)/rate);
 if(!(length>.01))return false;
 player.selectedOutputs??=new Map();
 if(!player.selectedOutputs.has(o.track)){
  const out=c.createGain(),guard=c.createDynamicsCompressor();guard.threshold.value=-8;guard.knee.value=4;guard.ratio.value=3;guard.attack.value=.005;guard.release.value=.12;
  out.connect(guard);player.router.connectPhone(c,guard,o.track,{traffic:false});player.selectedOutputs.set(o.track,out);
 }
 const source=c.createBufferSource(),g=c.createGain();source.buffer=buffer;source.playbackRate.value=rate;
 const level=o.level*Math.min(1,o.amount)*drumVolume(o.volume)*Math.min(1.2,o.velocity/110);
 g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(level,at+.004);g.gain.setValueAtTime(level,at+Math.max(.005,length-.012));g.gain.linearRampToValueAtTime(0,at+length);
 let treble,high,low;
 let inlet=source;
 if(o.hp>0){high=c.createBiquadFilter();high.type='highpass';high.frequency.value=o.hp;high.Q.value=.65;inlet.connect(high);inlet=high;}
 if(o.lp>0){low=c.createBiquadFilter();low.type='lowpass';low.frequency.value=o.lp;low.Q.value=.5;inlet.connect(low);inlet=low;}
 if(o.trebleDb<0){treble=c.createBiquadFilter();treble.type='highshelf';treble.frequency.value=2500;treble.gain.value=o.trebleDb;inlet.connect(treble).connect(g);}else inlet.connect(g);
 g.connect(o.packetLayer?player.packetOutput(o.track):o.selectedGroup==='voice'?player.voiceOutput(o.track):player.selectedOutputs.get(o.track));
 const voice={track:o.track,source,gain:g,at,selectedGroup:o.selectedGroup,packetLayer:!!o.packetLayer,referenceVoice:o.selectedGroup==='voice'};followTempo(voice,{bpm:o.bpm,rate,length,level});player.voices.add(voice);
 source.onended=()=>{source.disconnect();treble?.disconnect();high?.disconnect();low?.disconnect();g.disconnect();player.voices.delete(voice);};source.start(at,offset);source.stop(at+length+.005);return true;
}
export function fadeSelected(player,track,group,seconds,delay=0){
 const at=player.context.currentTime+Math.max(0,delay);
 for(const v of player.voices)if(v.track===track&&v.selectedGroup===group){v.fading=true;const g=v.gain.gain;
  if(g.cancelAndHoldAtTime)g.cancelAndHoldAtTime(at);else{g.cancelScheduledValues(at);g.setValueAtTime(g.value,at);}
  g.linearRampToValueAtTime(0,at+seconds);try{v.source.stop(at+seconds+.01);}catch{}
 }
}
