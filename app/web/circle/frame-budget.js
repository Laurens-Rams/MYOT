// Keep fractional frame time: resetting the deadline to the last draw can
// halve the frame rate on displays whose callbacks arrive just under a limit.
export class CircleFramePacer{
 constructor(){this.next=null;}
 take(now){
  if(this.next!==null&&now<this.next-.75)return false;
  this.next=this.next===null?now+1000/60:Math.max(now,this.next+1000/60);
  return true;
 }
}
export function nextBackgroundLevel(current,{phones,frameMs,workMs,callbackMs=1000/60}){
 if(phones<=1)return 1;
 // A steady 30 Hz browser/display with cheap frames is not proof of overload.
 // Keep the data readable in that case; shed decorative work when drawing is
 // actually consuming most of the 60 fps budget.
 const available=Math.max(1000/60,Math.min(1000/30,callbackMs));
 if(frameMs>available*1.17&&workMs>available*.66)return Math.max(.2,current*.82);
 if(workMs<available*.48||frameMs<available*1.04)return Math.min(1,current+.1);
 return current;
}
