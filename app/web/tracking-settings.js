// The same detector runs in the instrument input and the tuning lab.
export const TRACKING_DEFAULTS=Object.freeze({speed_on:7,speed_off:3,speed_confirm_ms:0,speed_window_s:.42,speed_fast:1});
export const TRACKING_LIMITS={speed_on:[4,40],speed_off:[3,20],speed_confirm_ms:[0,300],speed_window_s:[.24,.8],speed_fast:[0,1]};
export function trackingSettings(value={}){
 const s=Object.fromEntries(Object.entries(TRACKING_DEFAULTS).map(([k,v])=>[k,Number.isFinite(value[k])?Math.max(TRACKING_LIMITS[k][0],Math.min(TRACKING_LIMITS[k][1],value[k])):v]));
 s.speed_off=Math.min(s.speed_off,s.speed_on-1);s.speed_fast=s.speed_fast>=.5?1:0;return s;
}
export class MovementGate {
 constructor(){this.reset();}
 reset(){this.active=false;this.since=null;this.lastAt=null;this.reason='Waiting for data';this.burst=false;}
 observe(rate,at,settings={}){
  const s=trackingSettings(settings);this.burst=false;
  if(!Number.isFinite(rate)||!Number.isFinite(at)){this.reset();return null;}
  if(this.lastAt!==null&&at<=this.lastAt)return this.rate;
  if(this.lastAt!==null&&at-this.lastAt>.6){this.active=false;this.since=null;}
  this.lastAt=at;
  if(this.active&&rate>s.speed_off){this.reason='Movement accepted';return this.rate=rate;}
  if(rate<s.speed_on){this.active=false;this.since=null;this.reason='Below movement threshold';return this.rate=0;}
  this.since??=at;
  if((at-this.since)*1000+1e-6<s.speed_confirm_ms){this.reason='Confirming movement';return this.rate=0;}
  this.burst=!this.active;this.active=true;this.reason='Movement accepted';return this.rate=rate;
 }
}
