import {drumVolume} from './instrument-levels.js';
import {followTempo} from './tempo-voice.js';
import {playSaw} from './maps-saw-voice.js';
const unit=x=>Math.max(0,Math.min(1,Number(x)||0));
const SOURCE_BPM=143.9849366;
// The accepted C audition's parts, on the installation's single beat clock.
// Four-bar phrases reach the audition's later bass in their second half.
export function cVoiceHits({step,bar,bpm,kind=0,bars=4,level=1,movement=0}){
 const sec=60/bpm,late=bar>=Math.max(1,bars/2),b=Math.floor(bar*8/bars),progress=unit(bar/Math.max(1,bars-1)),hits=[];
 const add=(sample,part,extra={})=>hits.push({type:'maps-sample',sample,cVoice:true,part,amount:level,velocity:110,section:'voice-c',responsive:false,role:'c-'+part,...extra});
 if(step%4===0)hits.push({type:'note',note:36,kitVoice:'kick',velocity:[124,113,121,117][step/4],length:sec*.95,preserveAccent:true,voiceCore:true,role:'voice-kick'});
 if([2,6,10,14].includes(step))add('referenceOffbeatLoop','hat',{level:.60,length:.17,offset:.5*60/SOURCE_BPM,hp:2100,lp:13000,rate:bpm/SOURCE_BPM});
 const gates=b<2?[2,6,10,14]:b%2?[1,4,7,9,12,15]:[2,5,8,10,13];
 if(gates.includes(step))add('referenceOffbeatLoop','gate',{level:late?.29:.25,length:sec*(b<2?.42:.28),offset:(step%4)*60/SOURCE_BPM,hp:360,lp:1100+progress*4000,endLp:800+progress*1700,pan:step%2?.22:-.22,rate:bpm/SOURCE_BPM});
 const bass=!late?[2,10]:kind===1?(bar%2?[2,5,8,10,14]:[2,6,9,10,14]):kind===2?[2,6,7,10,14]:[2,6,10,14];
 if(bass.includes(step))add('cSaw','bass',{level:late?[1.25,1.20,1.10][kind]:.48,length:kind===0?(late?.215:.16):kind===1?(step%4===1?.09:.16):.115,noteTarget:kind===2&&bar%4===3&&step===14?32:29,sawKind:kind===2?2:0,accent:kind===1?(step===2||step===10?1:.72):.9,brightness:late?[.19,.32,.42][kind]:.12,kickOffsetBeats:-(step%4)/4});
 if(bar>=1&&step===0&&b!==6)add('machined','machine',{level:.18+progress*.08,length:4*sec,rate:bpm/120,offset:(bar%2)*2,hp:1100,lp:3200+progress*3500,endLp:(3200+progress*3500)*1.2});
 if(bar>=1){
  const cells=!late?[7,15]:kind===0?(bar%2?[3,7,14]:[7,11,15]):kind===1?(bar%2?[3,6,11,14,15]:[3,7,10,15]):[3,7,11,15];
  const index=cells.indexOf(step);
  if(index>=0)add(index%2?'searchRim':'searchTom','percussion',{level:(late?.255:.155)*(.85+.3*unit(movement)),length:.13,rate:2**((index%2?1:-2)/12),hp:180,lp:7500,endLp:3800,pan:index%2?-.2:.2});
  if(late&&bar%2&&[14.5,15.5].includes(step))add('referenceOffbeatLoop','fill',{level:.29,length:.055,offset:.5*60/SOURCE_BPM,hp:2400,lp:10000,rate:bpm/SOURCE_BPM});
  if(kind===2&&late&&bar%2===0&&step===14)add('referenceOffbeatLoop','answer',{level:.22,length:.11,offset:60/SOURCE_BPM,hp:650,lp:5200,endLp:1800,rate:bpm/SOURCE_BPM});
 }
 return hits;
}
export function playCVoice(player,o){
 const ctx=player.context;
 if(!(o.amount>0&&o.volume>0&&o.velocity>0)||!Number.isInteger(o.track)||o.track<1||o.track>5||ctx.state!=='running'&&typeof ctx.startRendering!=='function')return false;
 const at=ctx.currentTime+Math.max(0,o.delay||0),gain=ctx.createGain(),destination=o.rollingPan?player.panRollOutput(o.track):player.recordingOutput(o.track),nodes=[gain];
 const scale=unit(o.amount)*drumVolume(o.volume)*Math.min(1.2,o.velocity/110),level=o.level*scale,riseFrom=o.rollFadeFrom??.4;
 let source;gain.connect(destination);
 const voice={track:o.track,gain,at,referenceVoice:!o.rollingPan,rollingPan:!!o.rollingPan};
 const done=()=>{nodes.forEach(n=>n.disconnect());player.voices.delete(voice);};
 if(o.part==='bass'){
  gain.gain.value=level;
  source=playSaw(ctx,gain,{at,note:o.noteTarget,length:o.length,accent:o.accent,kind:o.sawKind,open:o.brightness,bpm:o.bpm,kickAt:at+o.kickOffsetBeats*60/o.bpm,chord:false,onended:done});
 }else{
  const buffer=player.buffers.get(o.sample);if(!buffer){gain.disconnect();return false;}
  source=ctx.createBufferSource();source.buffer=buffer;source.playbackRate.value=o.rate||1;
  if(o.loopSeconds){source.loop=true;source.loopStart=0;source.loopEnd=Math.min(buffer.duration,o.loopSeconds);}
  nodes.push(source);
  if(o.directRecording)source.connect(gain);
  else{
   const high=ctx.createBiquadFilter(),low=ctx.createBiquadFilter(),pan=ctx.createStereoPanner();nodes.push(high,low,pan);
   high.type='highpass';high.frequency.value=o.hp||20;high.Q.value=.6;low.type='lowpass';low.Q.value=o.lp<6000?1.05:.6;
   low.frequency.setValueAtTime(o.lp||18000,at);low.frequency.exponentialRampToValueAtTime(o.endLp||o.lp||18000,at+o.length);pan.pan.value=o.pan||0;
   source.connect(high).connect(low).connect(gain);gain.disconnect();gain.connect(pan).connect(destination);
  }
  gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level*(o.rollFade?riseFrom:1),at+(o.fade||.003));if(o.rollFade){for(let i=1;i<=32;i++){const t=i/32;gain.gain.linearRampToValueAtTime(level*(riseFrom+(1-riseFrom)*t*t*(3-2*t)),at+(o.fade||.003)+(Math.min(o.rollFade,o.length-.01)-(o.fade||.003))*t);}gain.gain.linearRampToValueAtTime(0,at+o.length);}else if(o.panReturn)gain.gain.linearRampToValueAtTime(0,at+Math.min(.6,o.length));else{gain.gain.setValueAtTime(level,at+Math.max(o.fade||.004,o.length-.008));gain.gain.linearRampToValueAtTime(0,at+o.length);}
  source.onended=done;source.start(at,o.offset||0);source.stop(at+o.length);
 }
 voice.source=source;if(o.part!=='bass'&&!o.panReturn)followTempo(voice,{bpm:o.bpm,rate:o.rate||1,length:o.length,level,rise:o.rollFade||0,riseFrom});player.voices.add(voice);return true;
}
