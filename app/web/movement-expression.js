import {musicPermission} from './signal-bridge.js';

const clamp=x=>Math.max(0,Math.min(1,x));
export const movementExpressionEnabled=state=>state?.graph?.graph?.studio?.movement_expression===true;
export const horizontalCentered=(state,near)=>{
 const studio=state?.graph?.graph?.studio;
 return studio?.horizontal_centered===true||studio?.horizontal_near_only===true&&(!Number.isFinite(near)||near<=.5);
};
export const centredMotion=(state,frames,instrument=null)=>{
 const studio=state?.graph?.graph?.studio;
 // Left/right is the original acid instrument's note input, including far
 // away. Keep the near-only restriction for distance-led bends/other voices.
 const direct=state?.graph?.graph?.nodes?.find(n=>n.id==='direct')?.params;
 if(instrument==='direct'&&direct?.pitch_source==='balance'&&!studio?.horizontal_centered)return frames;
 if(!studio?.horizontal_centered&&!studio?.horizontal_near_only)return frames;
 return frames.map(f=>{
  const near=Number.isFinite(f.closeness)?f.closeness:state?.graph?.tracks?.find(r=>r.track===f.track)?.closeness;
  return horizontalCentered(state,near)?{...f,balance:.5,x:0,outside:false}:f;
 });
};

// Only qualified radio speed supplies energy. Lateral balance, smoothed
// proximity and held colour values never become motion observations.
export function movementReading(state,frame,now,receivedAt=now){
 const instrument=state?.graph?.graph?.studio?.assignments?.[frame?.track-1];
 const p=musicPermission(state,frame?.track,instrument,frame?.id);
 const wifi=p.device?.wifi;
 const identity=wifi&&wifi.association_epoch!==undefined?`${p.device.id}|${wifi.association_epoch}|${wifi.reception_resets??0}`:null;
 const ready=movementExpressionEnabled(state)&&!p.hard&&!state.connection_lost&&now-receivedAt<750&&now>=receivedAt&&
  p.device?.admitted&&p.device.id===frame?.id&&p.row?.fresh&&wifi?.associated!==false&&
  frame?.connected===true&&frame.fresh===true&&frame.rateFresh===true&&!frame.guarded&&
  Number.isFinite(frame.at)&&Number.isFinite(frame.controlRate)&&frame.controlRate>=0&&
  Number.isFinite(frame.deadline)&&now<frame.deadline-420&&(!identity||frame.simulation||frame.identity===identity);
 return {ready:!!ready,key:`${p.key}|${frame?.identity??''}`,at:frame?.at,
  rate:ready?frame.controlRate:0,amount:ready?clamp((frame.controlRate-3)/17):0,until:ready?frame.deadline-420:now};
}

// Piano needs a deliberate gesture, not the first small fluctuation. Two or
// more fresh source observations must span 60 ms above 12; below 8 ends the run.
export class PianoMovement {
 constructor(){this.reset();}
 reset(){this.key=null;this.at=null;this.since=null;this.active=false;this.amount=0;this.until=-Infinity;}
 update(reading,now){
  if(this.key!==reading.key){this.reset();this.key=reading.key;}
  if(!reading.ready||now>=reading.until||this.at!==null&&now>=this.until&&reading.at<=this.at){this.active=false;this.since=null;this.amount=0;return 0;}
  if(this.at!==null&&reading.at<=this.at)return this.amount;
  if(this.at!==null&&reading.at-this.at>.18){this.active=false;this.since=null;}
  this.at=reading.at;this.until=reading.until;
  if(reading.rate<8){this.active=false;this.since=null;}
  if(!this.active){
   if(reading.rate>=12){this.since??=reading.at;if(reading.at-this.since>=.06-1e-8)this.active=true;}
   else this.since=null;
  }
  this.amount=this.active?.25+.75*clamp((reading.rate-12)/8):0;
  return this.amount;
 }
}

// Immediate attack and a short effect release. Repeated or older samples
// cannot extend an effect's lifetime; replacements never inherit energy.
export class MovementEnvelope {
 constructor(){this.reset();}
 reset(){this.key=null;this.at=null;this.value=0;this.last=null;this.until=-Infinity;}
 update(reading,now,release=.35){
  if(this.key!==reading.key){this.reset();this.key=reading.key;}
  const dt=this.last===null?0:Math.max(0,(now-this.last)/1000);this.last=now;
  let target=0;
  if(reading.ready&&(this.at===null||reading.at>=this.at)){
   if(this.at===null||reading.at>this.at){this.at=reading.at;this.until=reading.until;}
   if(now<this.until)target=reading.amount;
  }
  this.value=target>=this.value||release<=0?target:Math.max(target,this.value-dt/release);
  return this.value;
 }
}
