// One finite answer to a gesture. Nearest chord tones keep each voice's register;
// a short pluck gets a short slide, not a new sustained pad.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function shakeTarget(note,chord){
 const pcs=new Set(chord.filter(Number.isFinite).map(n=>(n%12+12)%12));
 const candidates=Array.from({length:13},(_,i)=>Math.round(note)-6+i).filter(n=>n>=21&&n<=108&&pcs.has(n%12));
 return candidates.sort((a,b)=>Math.abs(a-note)-Math.abs(b-note)||a-b)[0]??Math.round(note);
}
export function shakeArticulation(seconds=2,settings={}){
 const glide=clamp(settings.pianoGlide??.55,.08,1.8),fast=seconds<.65;
 const slide=fast?Math.min(glide,clamp(seconds*.48,.08,.25)):glide;
 return {slide,rise:Math.min(fast?.055:.22,slide*.4),begin:Math.min(.1,slide*.18),
  length:fast?clamp(seconds*1.25,.22,.8):Math.max(1.1,slide+1.3),
  amount:clamp(settings.amount??.8,0,1),touch:.43+clamp(settings.pianoTouch??0,0,.4)};
}
