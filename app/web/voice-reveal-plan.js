import {voicePatternPlan,arrangeVoice} from './voice-pattern.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function revealPlan(seconds,bpm,beatOrigin=0,p={}){
 if(Number.isFinite(p.intro_quick_seconds)){const rate=2**((p.intro_reveal_pitch??0)/12),end=Math.min(seconds/rate,p.intro_quick_seconds);return {style:'quick',rate,clearAt:0,clearEnd:end,end,hits:[],fragment:0,beat:60/(bpm||125),wanted:end};}
 if(p.intro_voice_style==='dj')return voicePatternPlan(seconds,bpm,beatOrigin,p);
 const beat=60/clamp(bpm||125,40,240),rate=2**((p.intro_reveal_pitch??0)/12);
 const wanted=(p.intro_reveal_beats??12)*beat,speech=seconds/rate;
 const clearAt=Math.max(.45,Math.min(wanted*.27,wanted-speech-2*beat));
 const clearEnd=clearAt+speech,spacing=beat*(p.intro_reveal_spacing??.5);
 const rhythmAt=beatOrigin+Math.ceil((clearEnd-beatOrigin)/spacing-1e-9)*spacing;
 const end=Math.max(wanted,rhythmAt+2*beat),hits=[];
 for(let at=rhythmAt;at<end-.06;at+=spacing)hits.push(at);
 return {beat,rate,clearAt,clearEnd,rhythmAt,end,hits,beatOrigin,spacing,wanted,
  uncertainty:clamp(p.intro_reveal_uncertainty??.7,0,1),fragment:clamp(p.intro_reveal_fragment??.58,0,1)};
}
export function revealPhase(plan,time){
 if(plan.style==='dj')return time<0?'ready':time<plan.clearEnd?'recognising':time<plan.loopAt?'building':time<plan.end?'in time':'finished';
 return time<0?'ready':time<plan.clearAt?'searching':time<plan.clearEnd?'recognising':time<plan.end?'in time':'finished';
}
// Find an audible syllable near the chosen position, rather than freezing silence.
export function voiceAnchor(sample,rate,position=.58){
 const window=Math.round(rate*.08),target=position*Math.max(0,sample.length-window);
 let best=Math.max(0,target),score=-1;
 for(let at=Math.max(0,target-rate*.18);at<=Math.min(sample.length-window,target+rate*.18);at+=Math.max(1,Math.round(rate*.015))){
  let energy=0;for(let i=0;i<window;i+=4)energy+=sample[Math.floor(at)+i]**2;
  energy*=1-.2*Math.abs(at-target)/(rate*.18);
  if(energy>score){score=energy;best=at;}
 }
 return Math.round(best);
}

// A voice-only ceiling retains its treatment and repeat grid, ending with the
// existing sample release. Pitch edits cannot silently extend the limit.
export function limitReveal(plan,seconds=plan.maximum){
 if(Number.isFinite(seconds)&&seconds>0){plan.maximum=Math.max(.25,seconds);plan.end=Math.min(plan.end,plan.maximum);plan.hits=plan.hits.filter(h=>(typeof h==='number'?h:h.at)<plan.end);}
 return plan;
}

// Live pitch changes speech speed. Keep the complete phrase, then rejoin the
// same rhythmic grid; the grain texture and selected journey stay unchanged.
export function retimeReveal(plan,clearEnd){
 if(plan.style==='quick'){plan.clearEnd=plan.end=Math.min(plan.wanted,clearEnd);limitReveal(plan);return;}
 if(plan.style==='dj'){arrangeVoice(plan,clearEnd);limitReveal(plan);return;}
 plan.clearEnd=clearEnd;
 plan.rhythmAt=plan.beatOrigin+Math.ceil((clearEnd-plan.beatOrigin)/plan.spacing-1e-9)*plan.spacing;
 plan.end=Math.max(plan.wanted,plan.rhythmAt+2*plan.beat);
 plan.hits=[];
 for(let at=plan.rhythmAt;at<plan.end-.06;at+=plan.spacing)plan.hits.push(at);
 limitReveal(plan);
}
