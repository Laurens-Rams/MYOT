import {matchChordVoices,voiceMidiAt} from './piano-chord-glide.js';
import {shakeTarget,shakeArticulation} from './harmonic-shake.js';

export function renewPianoChord(audio,hit,notes){
 if(!audio.loaded||!audio.enabled||audio.context?.state!=='running'||!(hit.shakeAmount>0))return null;
 const time=Math.max(audio.currentTime+.004,hit.time??0),group=hit.group||'whatsapp-ordinary';
 const active=[...audio.voices].filter(v=>v.track===hit.track&&v.start<=time&&v.end+v.tail>time+.04&&!v.bypassColour);
 const chord=active.filter(v=>v.group===group),previous=chord.length?chord:(hit.renewFrom||[]).map(note=>({note,start:0}));
 const plan=matchChordVoices(previous,notes),settings={amount:hit.shakeAmount,pianoGlide:hit.glideSeconds,pianoTouch:hit.glideTouch};
 const make=(from,note,velocity,voiceGain,shape,targetGroup,common=false)=>{
  const input={...hit,note:from,time,group:targetGroup,velocity,voiceGain,restrike:false,mergeWindow:0,duration:shape.length,release:.15};
  if(audio.play(input)===null)return;
  const v=[...audio.voices].at(-1),level=v.gain*shape.amount*(common?.82:1),env=v.envelope.gain;
  env.cancelScheduledValues(time);env.setValueAtTime(0,time);env.linearRampToValueAtTime(level,time+shape.rise);
  env.exponentialRampToValueAtTime(Math.max(.00001,level*.84),time+Math.min(shape.length*.65,shape.slide+.3));
  env.exponentialRampToValueAtTime(.00001,time+shape.length);
  v.attack=shape.rise;v.gain=level;v.end=time+shape.length-.15;v.tail=.15;
  const rate=v.source.playbackRate;rate.setValueAtTime(2**((from-v.sampleMidi)/12),time+shape.begin);
  rate.exponentialRampToValueAtTime(2**((note-v.sampleMidi)/12),time+shape.slide);
  v.note=note;v.pitchGlide={from,to:note,start:time+shape.begin,end:time+shape.slide};v.source.stop(time+shape.length+.02);
  audio.play({...input,note,time:time+shape.slide,velocity:velocity*shape.amount*shape.touch*(common?.55:1),duration:Math.min(.7,shape.length*.3),release:Math.min(1,shape.length*.4),softness:.35});
  const landing=[...audio.voices].at(-1);if(landing!==v&&shape.length<1){
   const at=time+shape.slide,end=time+shape.length,level=landing.gain,param=landing.envelope.gain;
   param.cancelScheduledValues(at);param.setValueAtTime(0,at);param.linearRampToValueAtTime(level,at+.008);param.exponentialRampToValueAtTime(.00001,end);
   landing.attack=.008;landing.end=end-.03;landing.tail=.03;landing.source.stop(end+.01);
  }
 };
 for(const v of chord)audio._release(v,.14,time);
 const shape=shakeArticulation(2,settings);shape.length=Math.max(2.65,shape.slide+1.4);
 for(const p of plan.pairs)make(p.voice?.note??p.note,p.note,hit.velocity*2.2,1/Math.sqrt(notes.length),shape,group,p.common);
 // Only voices already sounding are touched. Future Genie attacks retain their
 // timing/model state. Limit renewal of fast runs to their four newest pitches.
 const singles=active.filter(v=>v.group!==group&&!v.group.endsWith('-shake')).sort((a,b)=>b.start-a.start),seen=new Set();let count=0;
 for(const v of singles){
  const from=voiceMidiAt(v,time),to=shakeTarget(from,notes),single=shakeArticulation(v.shakeDuration??v.end-v.start,settings);
  if(seen.has(v.note)||count>=4)continue;seen.add(v.note);count++;
  audio._release(v,.07,time);
  make(from,to,v.shakeVelocity??.22,v.shakeVoiceGain??1,single,v.group+'-shake',from===to);
 }
 return {time,notes:[...notes],changed:plan.pairs.filter(p=>!p.common).length,common:plan.pairs.filter(p=>p.common).length,added:plan.pairs.length,singles:count,renewed:true};
}
