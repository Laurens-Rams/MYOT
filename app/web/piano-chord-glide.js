// Match real sounding voices to the next existing voicing. Shared keys are locked
// first; the remaining voices take the smallest total move without duplicates.
export function matchChordVoices(voices,notes){
 const targets=[...new Set(notes)].filter(n=>Number.isInteger(n)&&n>=21&&n<=108).slice(0,8);
 const pool=[...voices].sort((a,b)=>b.start-a.start),pairs=[],used=new Set();
 for(const note of targets){const voice=pool.find(v=>v.note===note&&!used.has(v));if(voice){pairs.push({voice,note,common:true});used.add(voice);}}
 const remaining=targets.filter(n=>!pairs.some(p=>p.note===n));
 const candidates=pool.filter(v=>!used.has(v)).slice(0,10),memo=new Map();
 function solve(i,mask){if(i===remaining.length)return {cost:0,pairs:[]};const key=i+':'+mask;if(memo.has(key))return memo.get(key);
  const note=remaining[i],rest=solve(i+1,mask);let best={cost:13+rest.cost,pairs:[{voice:null,note,common:false},...rest.pairs]};
  candidates.forEach((voice,j)=>{if(mask&(1<<j))return;const distance=Math.abs(voice.note-note);if(distance>12)return;const next=solve(i+1,mask|(1<<j)),cost=distance+next.cost;if(cost<best.cost)best={cost,pairs:[{voice,note,common:false},...next.pairs]};});memo.set(key,best);return best;
 }
 pairs.push(...solve(0,0).pairs);return {pairs:pairs.sort((a,b)=>a.note-b.note),retire:pool.filter(v=>!pairs.some(p=>p.voice===v))};
}
export function voiceMidiAt(voice,time){const g=voice.pitchGlide;if(!g)return voice.note;const t=Math.max(0,Math.min(1,(time-g.start)/(g.end-g.start)));return g.from+(g.to-g.from)*t;}
function voiceGainAt(v,time){if(v.gainHold&&time>=v.gainHold.at)return v.gainHold.value*Math.pow(.001,Math.max(0,Math.min(1,(time-v.end)/v.tail)));
 if(time<v.start+v.attack)return v.gain*Math.max(0,(time-v.start)/v.attack);
 return v.gain*Math.pow(.001,Math.max(0,Math.min(1,(time-v.end)/v.tail)));
}
export function ringingChordVoices(audio,track,group,time){return [...audio.voices].filter(v=>v.track===track&&v.group===group&&v.start<=time&&v.end+v.tail>time+.06);}
export function glidePianoChord(audio,hit,notes){
 if(!audio.loaded||!audio.enabled||audio.context?.state!=='running')return null;
 const time=Math.max(audio.currentTime+.002,hit.time??audio.currentTime),group=hit.group||'whatsapp-ordinary',voices=ringingChordVoices(audio,hit.track,group,time);
 if(!voices.length)return null;
 const glide=Math.max(.08,Math.min(1.8,hit.glideSeconds??.55)),touch=Math.max(0,Math.min(.4,hit.glideTouch??0)),plan=matchChordVoices(voices,notes),sounding=[];
 for(const {voice,note,common} of plan.pairs){
  if(!voice){if(audio.play({...hit,note,voiceGain:1/Math.sqrt(notes.length),restrike:false})!==null)sounding.push(note);continue;}
  const end=time+Math.max(glide+.1,Math.min(4,hit.duration??1.7)),tail=Math.max(.2,Math.min(3,hit.release??1));
  if(!common){const from=voiceMidiAt(voice,time),root=voice.sampleMidi??voice.note-12*Math.log2(voice.source.playbackRate.value),rate=voice.source.playbackRate;
   rate.cancelScheduledValues(time);rate.setValueAtTime(2**((from-root)/12),time);rate.exponentialRampToValueAtTime(2**((note-root)/12),time+glide);
   voice.pitchGlide={from,to:note,start:time,end:time+glide};voice.note=note;
  }
  const gain=Math.max(.00001,voiceGainAt(voice,time)),param=voice.envelope.gain;
  if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(time);else{param.cancelScheduledValues(time);param.setValueAtTime(gain,time);}
  param.setValueAtTime(gain,end);param.exponentialRampToValueAtTime(Math.min(.0001,gain*.001),end+tail);
  voice.gainHold={at:time,value:gain};voice.end=end;voice.tail=tail;voice.source.stop(end+tail+.03);sounding.push(note);
  // Optional quiet hammer layer only on moving voices, while their original
  // strings continue through the slide. Zero creates no additional attacks.
  if(touch>0&&!common)audio.play({...hit,note,time:time+glide,group:group+'-glide-touch',duration:.12,release:.5,velocity:(hit.velocity??.2)*touch,voiceGain:1/Math.sqrt(notes.length),restrike:false});
 }
 for(const voice of plan.retire)audio._release(voice,Math.min(.25,glide),time);
 return {time,notes:sounding,changed:plan.pairs.filter(p=>p.voice&&!p.common).length,common:plan.pairs.filter(p=>p.common).length,added:plan.pairs.filter(p=>!p.voice).length};
}
