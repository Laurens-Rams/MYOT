import {shakeTarget,shakeArticulation} from './harmonic-shake.js';

// Replay the current string through its own amp/effects. The renewed source is
// owned by the original voice pool, so mute, handover and stop release it too.
export function shakeGuitarVoices(audio,chord,settings={}){
 const ctx=audio?.ctx;if(!ctx||ctx.state!=='running'||!(settings.amount>0))return 0;
 if(audio.roles)return shakeBandVoices(audio,chord,settings);
 const time=ctx.currentTime+.004,active=[...audio.voices].filter(v=>!v.released&&v.start<=time&&v.end>time+.025&&v.shakeInfo&&!v.shakeRenewed);
 const selected=[...active].sort((a,b)=>b.shakeInfo.level-a.shakeInfo.level),seen=new Set();let count=0;
 for(const original of selected){
  const info=original.shakeInfo;if(seen.has(info.note)||count>=6)continue;seen.add(info.note);count++;
  const from=original.note??info.note,to=shakeTarget(from,chord),shape=shakeArticulation(original.end-original.start,settings);
  for(const v of active)if(v.shakeInfo.note===info.note)audio.release(v,time,.08);
  const spawn=(note,at,level,rise,slide)=>{
   const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner(),tone=ctx.createBiquadFilter();
   source.buffer=original.source.buffer;source.detune.value=info.detune??0;pan.pan.value=info.pan??0;
   tone.type='lowpass';tone.frequency.value=info.cutoff??Math.min(18000,ctx.sampleRate*.43);tone.Q.value=.45;
   const rate=info.rate*2**((note-info.note)/12),targetRate=info.rate*2**((to-info.note)/12);
   const length=Math.min(shape.length,(source.buffer.duration-(info.offset??0))/Math.max(rate,targetRate)-.01);if(length<=.06)return;
   const glide=Math.min(slide,length*.55),peakAt=Math.min(rise,length*.2);
   source.playbackRate.setValueAtTime(rate,at);if(glide>0)source.playbackRate.exponentialRampToValueAtTime(targetRate,at+glide);
   gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+peakAt);
   gain.gain.exponentialRampToValueAtTime(Math.max(.00001,level*.65),at+Math.max(peakAt+.001,length*.5));gain.gain.linearRampToValueAtTime(0,at+length);
   source.connect(gain);gain.connect(tone);tone.connect(pan);pan.connect(info.destination);
   const v={source,gain,pan,tone,start:at,end:at+length,note:to,shakeRenewed:true,kind:original.kind,layer:original.layer,action:original.action};
   audio.voices.add(v);source.onended=()=>{for(const n of [source,gain,pan,tone])n.disconnect();audio.voices.delete(v);};
   source.start(at,info.offset??0);source.stop(at+length+.005);return v;
  };
  spawn(from,time,info.level*shape.amount*1.12,shape.rise,shape.slide);
  spawn(to,time+shape.slide,info.level*shape.amount*shape.touch*(from===to?.55:1),.006,0);
 }
 if(count&&audio.finishing){const end=Math.max(time,...[...audio.voices].filter(v=>!v.released).map(v=>v.end));audio.finishAt=end+.65;audio.gate.gain.cancelAndHoldAtTime(time);audio.gate.gain.setTargetAtTime(1,time,.015);audio.gate.gain.setValueAtTime(1,end);audio.gate.gain.linearRampToValueAtTime(0,end+.65);}
 return count;
}

function shakeBandVoices(audio,chord,settings){
 const time=audio.ctx.currentTime+.004;let count=0;
 for(const v of audio.voices){if(v.released||v.start>time||v.end<=time+.025)continue;
  const to=shakeTarget(v.note,chord),shape=shakeArticulation(v.end-v.start,settings),end=time+shape.length,level=(v.level??.1)*shape.amount;
  for(const osc of v.osc){osc.frequency.cancelAndHoldAtTime(time);osc.frequency.exponentialRampToValueAtTime(440*2**((to-69)/12),time+shape.slide);osc.stop(end+.005);}
  const p=v.gain.gain;p.cancelAndHoldAtTime(time);p.linearRampToValueAtTime(level,time+shape.rise);p.setValueAtTime(level*.75,time+shape.slide);p.linearRampToValueAtTime(level*(.75+shape.touch*.3),time+shape.slide+.015);p.exponentialRampToValueAtTime(.00001,end);
  v.note=to;v.end=end;count++;
 }
 if(count&&audio.finishing){const end=Math.max(time,...[...audio.voices].filter(v=>!v.released).map(v=>v.end));audio.gate.gain.cancelAndHoldAtTime(time);audio.gate.gain.setTargetAtTime(1,time,.015);audio.gate.gain.setValueAtTime(1,end);audio.gate.gain.linearRampToValueAtTime(0,end+.6);audio.finishAt=end+.6;}
 return count;
}
