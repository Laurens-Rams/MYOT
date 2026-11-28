import {rateColour} from './phone-radio-motion.js';
const finite=Number.isFinite;
const clamp=value=>Math.max(0,Math.min(1,value));

// Apply once, at the real input boundary. Simulated coordinates are already
// chosen in screen space and continue to follow the pointer directly.
export function orientMotion(frame,flipped=false){
 return flipped&&finite(frame.balance)?{...frame,balance:1-frame.balance}:frame;
}
export function trackFlipped(state,track){
 return state?.graph?.graph?.nodes?.find(n=>n.id===`track-${track}`)?.params.flip_left_right===true;
}
export function dotAppearance(rate,level,maximum=30){
 const amount=finite(level)?clamp(level):0;
 return {colour:rateColour(rate,maximum),size:20+6*amount};
}

// A held position is display-only; it never feeds the instruments. Identity
// changes clear both axes, so a new phone cannot inherit another phone's dot.
export class MovementFieldReading {
 read(frame,now){
  const key=frame?.identity||frame?.id||null;
  if(key!==this.key){this.key=key;this.x=this.y=null;}
  const fresh=!!key&&frame.fresh===true&&finite(frame.deadline)&&now<=frame.deadline;
  if(fresh){
   if(finite(frame.balance))this.x=clamp(frame.balance);
   if(finite(frame.closeness))this.y=clamp(frame.closeness);
  }
  const positioned=finite(this.x)&&finite(this.y);
  const live=fresh&&finite(frame.balance)&&finite(frame.closeness);
  const rate=live&&frame.rateFresh===true&&finite(frame.controlRate)?Math.max(0,frame.controlRate):null;
  const level=rate!==null?frame.controlLevel:null;
  const appearance=dotAppearance(rate,level,frame?.maximum??30);
  return {x:this.x,y:this.y,positioned,live,rate,...appearance,
   status:!positioned?'waiting':!live?'held':rate===null?'position':'live'};
 }
}

// Display smoothing only: never returned to the music/control input.
export class SmoothMovementPoint {
 step(key,x,y,level,now,seconds=.24){
  if(key!==this.key||!Number.isFinite(this.x)||now-this.at>1000){this.key=key;this.x=x;this.y=y;this.level=level;}
  const dt=Math.max(0,Math.min(.1,(now-(this.at??now))/1000));
  const alpha=seconds<=0?1:1-Math.exp(-dt/seconds);
  this.x+=(x-this.x)*alpha;this.y+=(y-this.y)*alpha;this.level+=(level-this.level)*alpha;this.at=now;
  return {x:this.x,y:this.y,level:this.level};
 }
}
