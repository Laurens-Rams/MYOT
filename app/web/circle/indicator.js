import {LIVE_CATCHUP_MS} from './live-response.js';
// Presentation only: interpolate the sweep between feed updates. Packet times
// and the beat-gated traffic reveal retain their original clocks.
export class IndicatorClock {
 constructor(){this.reset();}
 reset(){this.source=null;this.value=0;this.at=0;this.frame=0;this.active=false;this.lookahead=1000;}
 observe(source,now,predict=true){
  if(!Number.isFinite(source)||source<0||(this.source!==null&&source<this.source))return;
  const catchingUp=this.lookahead===0;this.lookahead=predict?1000:0;
  if(source===this.source)return;
  if(!this.active){this.value=Math.max(this.value,source);this.frame=now;}
  else if(!predict||catchingUp)this.value=Math.max(this.value,source-LIVE_CATCHUP_MS);
  this.source=source;this.at=now;this.active=true;
 }
 read(now){
  const elapsed=Math.max(0,now-this.frame);this.frame=now;
  if(!this.active)return this.value;
  const age=Math.max(0,now-this.at),target=this.source+Math.min(age,this.lookahead);
  const rate=Math.max(.85,Math.min(1.15,1+(target-this.value-elapsed)/700));
  const next=elapsed>2000?target:this.value+elapsed*rate;
  this.value=Math.max(this.value,age>=this.lookahead?Math.min(target,next):next);
  return this.value;
 }
 hold(now){this.read(now);this.active=false;}
}

export const INDICATOR_GLSL=`uniform vec2 indicatorRange;uniform float indicatorFraction;uniform float indicatorJoinHighlight;
vec4 highlightIndicator(vec4 ink){float h=clamp(indicatorJoinHighlight,0.,1.);return vec4(mix(ink.rgb,vec3(1.4),h),min(1.,ink.a*(1.+h*.5)));}
float indicatorActivity(float x){
 if(indicatorFraction>=1.)return 1.;if(indicatorFraction<=0.)return 0.;
 float t=clamp((indicatorRange.y-x)/max(1.,indicatorRange.y-indicatorRange.x),0.,1.);
 return 1.-smoothstep(indicatorFraction-.008,indicatorFraction+.008,t);
}
uniform float indicatorBend;uniform float indicatorWidth;
vec3 bendIndicator(vec3 p,float clock){
 float t=clamp((p.x-indicatorRange.x)/max(1.,indicatorRange.y-indicatorRange.x),0.,1.);
 // Two slow, travelling bends rather than a whole hand bowing in unison.
 float envelope=sin(t*3.14159265);
 float bow=(sin(t*5.2-clock*.27)*.65+sin(t*9.1+clock*.19+1.3)*.35)*envelope*indicatorBend;
 p.y+=bow*5.;p.z+=bow*2.;return p;
}`;
