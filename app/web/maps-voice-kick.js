import {drumVolume} from './instrument-levels.js';
// Original synthesis, informed by the reference's envelope/spectrum only.
// No extracted waveform or reference sample is part of this instrument.
export function voiceKickEvent(hit,enabled){
 if(!enabled||hit.note!==36)return hit;
 const {note,kitVoice,...rest}=hit;
 return {...rest,type:'maps-sample',sample:'voiceKick',amount:1,section:'voice',responsive:false};
}
export function makeVoiceKick(sampleRate,bpm=144,body=.72){
 const beat=60/Math.max(60,Math.min(200,bpm)),duration=beat*.99,out=new Float32Array(Math.ceil(sampleRate*duration));
 let phase=0,subPhase=0,low=0,dc=0,seed=918273;
 const lp=1-Math.exp(-2*Math.PI*2600/sampleRate),hp=1-Math.exp(-2*Math.PI*25/sampleRate);
 for(let i=0;i<out.length;i++){
  const t=i/sampleRate,u=t/beat;
  const f=46.5+167*Math.exp(-t/.041)+9*Math.exp(-t/.14);
  phase+=2*Math.PI*f/sampleRate;subPhase+=2*Math.PI*48.5/sampleRate;
  const attack=Math.min(1,t/.0015),end=Math.min(1,(duration-t)/.018);
  const coreEnv=.95*Math.exp(-t/.055)+.52*Math.exp(-t/.23);
  const duck=1-Math.exp(-t/.06),tail=(.5+.5*Math.sin(Math.PI*Math.min(1,u)))*duck;
  const core=Math.sin(phase)+.12*Math.sin(2*phase+.25);
  const bed=(Math.sin(subPhase)+.15*Math.sin(3*subPhase))*tail*Math.max(0,Math.min(1,body))*.94;
  seed=(Math.imul(seed,1664525)+1013904223)|0;
  const snap=(seed/2147483648)*.025*Math.exp(-t/.008);
  const driven=Math.tanh(1.75*(core*coreEnv+bed+snap))/Math.tanh(1.75);
  low+=lp*(driven-low);dc+=hp*(low-dc);
  out[i]=(low-dc)*attack*end*.84;
 }
 return out;
}
export function playVoiceKick(player,o){
 const ctx=player.context;
 if(!(o.amount>0&&o.volume>0&&o.velocity>0)||!Number.isInteger(o.track)||o.track<1||o.track>5||ctx.state!=='running'&&typeof ctx.startRendering!=='function')return false;
 const at=ctx.currentTime+Math.max(0,o.delay||0),bpm=o.voiceBpm||o.bpm||144,body=o.body??.72,key=`voice-kick-${bpm}-${body}`;
 let buffer=player.buffers.get(key);if(!buffer){const pcm=makeVoiceKick(ctx.sampleRate,bpm,body);buffer=ctx.createBuffer(1,pcm.length,ctx.sampleRate);buffer.copyToChannel(pcm,0);player.buffers.set(key,buffer);}
 const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;
 gain.gain.value=Math.min(1,o.amount)*drumVolume(o.volume)*Math.min(1,o.velocity/124)*.83;
 source.connect(gain);gain.connect(player.voiceOutput?.(o.track)||player.output(o.track));
 const voice={track:o.track,gain,at,source,referenceVoice:true};player.voices.add(voice);
 source.onended=()=>{source.disconnect();gain.disconnect();player.voices.delete(voice);};source.start(at);return true;
}
