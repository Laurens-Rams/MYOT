export const PHRASE_SECONDS=4;
export const MIN_PHRASE_SECONDS=1.5;
export const EASING_SECONDS=.4;
export const EASING_RATIO=.45;

// Called only for increasing, fresh source observations. This is a musical
// phrase boundary, not a claim that the phone has become physically still.
export class HarmonyPhrase {
 constructor(){this.reset();}
 reset(){this.startedAt=null;this.peak=0;this.easedAt=null;}
 observe(at,activity,active){
  if(!active)return false;
  if(this.startedAt===null)this.startedAt=at;
  this.peak=Math.max(this.peak,activity);
  if(this.peak>0&&activity<=this.peak*EASING_RATIO){
   if(this.easedAt===null)this.easedAt=at;
  }else this.easedAt=null;
  const age=at-this.startedAt;
  return age>=PHRASE_SECONDS || (age>=MIN_PHRASE_SECONDS&&this.easedAt!==null&&at-this.easedAt>=EASING_SECONDS);
 }
}
