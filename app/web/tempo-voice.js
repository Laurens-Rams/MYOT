// Keep a sampled musical phrase on its beat duration through live tempo changes.
// Short one-shot hits retain their natural pitch/envelope.
export function followTempo(voice,{bpm,rate=1,length,level,rise=0,riseFrom=.4}){
 if(!(bpm>0&&length>.24&&rate>0))return;
 voice.tempo={bpm,rate,remaining:length*bpm/60,total:length*bpm/60,rise:rise*bpm/60,riseFrom,at:voice.at,level};
}
export function retimeVoice(voice,bpm,now){
 const t=voice.tempo;if(!t||voice.fading||t.bpm===bpm||now<voice.at+.08)return;
 t.remaining-=Math.max(0,now-t.at)*t.bpm/60;t.at=now;
 if(t.remaining<=.02){voice.tempo=null;return;}
 const rate=t.rate*bpm/t.bpm,end=now+t.remaining*60/bpm,g=voice.gain.gain;
 voice.source.playbackRate.setValueAtTime(rate,now);
 if(g.cancelAndHoldAtTime)g.cancelAndHoldAtTime(now);else{g.cancelScheduledValues(now);g.setValueAtTime(g.value,now);}
 // The rolling entrance lives on the common bus. Sustain the existing voice
 // to its new beat boundary, then keep a tiny click-free tail.
 const elapsed=t.total-t.remaining;
 const levelAt=beat=>{const x=t.rise?Math.max(0,Math.min(1,beat/t.rise)):1,from=t.riseFrom??.4;return t.level*(t.rise?from+(1-from)*x*x*(3-2*x):1);};
 for(let i=1;i<=16;i++){const left=t.remaining*i/16;g.linearRampToValueAtTime(levelAt(elapsed+left),now+Math.max(.001,left*60/bpm-.008));}
 g.linearRampToValueAtTime(0,end);
 voice.source.stop(end+.003);t.bpm=bpm;t.rate=rate;
}
