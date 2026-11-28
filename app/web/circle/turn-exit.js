// Decoder time identifies the turn. Wall time gives a late poll enough frames
// to finish the visible exit without shifting packet timestamps or the hand.
export const resetDuration=Object.freeze({min:.3,max:2,step:.1,defaultSeconds:.9});
const clamp=n=>Math.max(0,Math.min(1,n));
const smooth=n=>{const t=clamp(n);return t*t*(3-2*t);};
export const remainingInk=progress=>1-smooth(progress);

export class TurnExitClock {
 sample(now,time,painted,period,active,seconds=resetDuration.defaultSeconds){
  const end=active&&painted!=null?(Math.floor(painted/period)+1)*period:null;
  if(end!==this.end){this.end=end;this.start=null;}
  // Finish a visible exit at its original speed when the slider moves.
  if(this.start==null)this.durationMs=seconds*1000;
  if(end===null||time<end-this.durationMs){this.start=null;return 0;}
  if(time>=end+period)return 1; // Returning from a long suspension.
  const elapsed=time-(end-this.durationMs);
  this.start??=now-Math.min(60,elapsed);
  return clamp(Math.min(elapsed,now-this.start)/this.durationMs);
 }
}

// Give each observed mark a repeatable onset, even across geometry rebuilds.
export {hash01 as exitSeed} from './scene-geometry.js';
export const linkCut=(progress,seed)=>smooth((progress-.34*seed)/.66);
export function packetPop(progress,seed){
 const t=clamp((progress-.16-.28*seed)/.56);
 return {scale:1+.23*smooth(t/.33)-1.23*smooth((t-.33)/.67),alpha:1-smooth((t-.28)/.72)};
}
// Eight start times let the fallback draw thousands of raw marks in eight strokes.
export const rawPacketSeed=(x,y)=>((Math.round(x*17+y*29)%8+8)%8)/7;
export function packetCentre(op){
 if(!op.key?.startsWith('burst/'))return null;
 const arc=op.args?.[0]?.[0];
 if(arc?.[0]!=='arc')return null;
 const [,x,y,r,start,end]=arc,angle=(start+end)/2;
 return {x:x+r*Math.cos(angle),y:y+r*Math.sin(angle)};
}

// exitData.x is distance along a connection, measured from the upload end.
// Negative codes select a plain fade (-1) or a packet pop (-2 minus its seed).
export const TURN_EXIT_GLSL=`
attribute vec3 exitData;
uniform float turnExit;
vec2 exitInk(inout vec2 p,out float sizeScale){
 sizeScale=1.;
 if(turnExit<=0.)return vec2(1.);
 if(turnExit>=1.)return vec2(0.,-1.);
 if(exitData.x>=0.){
  float t=(turnExit-.34*exitData.y)/.66;
  return vec2(1.,t<=0.?1.:t>=1.?-1.:exitData.x-smoothstep(0.,1.,t));
 }
 if(exitData.x<=-2.){
  float t=clamp((turnExit-.16-.28*(-2.-exitData.x))/.56,0.,1.);
  sizeScale=1.+.23*smoothstep(0.,.33,t)-1.23*smoothstep(.33,1.,t);
  p=exitData.yz+(p-exitData.yz)*sizeScale;
  return vec2(1.-smoothstep(.28,1.,t),1.);
 }
 return vec2(1.-smoothstep(0.,1.,turnExit),1.);
}`;
