const finite=Number.isFinite;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const MOVEMENT_DEFAULTS=Object.freeze({left_db:6,right_db:6,centre_db:0,smoothing_s:.4,jitter_db:.25,edge_hold_db:.5});
const limits={left_db:[2,20],right_db:[2,20],centre_db:[-30,30],smoothing_s:[0,1.2],jitter_db:[0,1],edge_hold_db:[0,2]};
export function movementSettings(value={}){
 return Object.fromEntries(Object.entries(MOVEMENT_DEFAULTS).map(([key,fallback])=>[key,finite(value?.[key])?clamp(value[key],...limits[key]):fallback]));
}
export function orientedMovementSettings(value,flipped=false){
 const s=movementSettings(value);
 return flipped?{...s,left_db:s.right_db,right_db:s.left_db}:s;
}
// All instruments and the drawing consume this same mapping. History belongs
// to a single PhoneRadioMotion; settings never change the measured speed.
export class LateralBalance {
 update(raw,at,settings){
  this.settings=movementSettings(settings);
  const s=this.settings,key=JSON.stringify(s),dt=at-(this.at??at);
  const reset=!finite(this.x)||dt>1.2||key!==this.settingsKey;
  if(!finite(raw)||!finite(at))return;
  const alpha=reset||s.smoothing_s===0?1:1-Math.exp(-Math.max(0,dt)/s.smoothing_s);
  this.x=reset?raw:this.x+alpha*(raw-this.x);
  if(reset){this.steady=this.x;this.edge=null;}
  else if(Math.abs(this.x-this.steady)>s.jitter_db)
   this.steady=this.x-Math.sign(this.x-this.steady)*s.jitter_db;
  const x=this.steady-s.centre_db,filtered=this.x-s.centre_db;
  // Enter the endpoint at the chosen reach, then require a deliberate retreat.
  // This stops small antenna changes flickering the endpoint style.
  if(filtered>=s.left_db)this.edge='left';
  else if(filtered<=-s.right_db)this.edge='right';
  else if(this.edge==='left'&&filtered<s.left_db-Math.min(s.edge_hold_db,s.left_db*.5))this.edge=null;
  else if(this.edge==='right'&&filtered>-s.right_db+Math.min(s.edge_hold_db,s.right_db*.5))this.edge=null;
  this.balance=this.edge==='left'?0:this.edge==='right'?1:clamp(.5-x/(2*(x>=0?s.left_db:s.right_db)),0,1);
  this.outside=filtered>s.left_db||filtered<-s.right_db;
  this.at=at;this.settingsKey=key;
 }
}
