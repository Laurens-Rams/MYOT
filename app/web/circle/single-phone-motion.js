import {ShakeBall,shakeSettings,VisualShakeGate,shakeDistanceScale} from './centre-shake.js';
import {MovementLean} from './movement-lean.js';
import {PhoneRadioMotion} from '../phone-radio-motion.js';
import {orientMotion} from '../movement-field.js';
import {positionSettings} from './position-settings.js';
const clamp=(x,min=0,max=1)=>Math.max(min,Math.min(max,x));
// Relative antenna balance, not measured physical position. Preserve the shared
// centre, asymmetric reach and orientation; apply extra reach only to the drawing.
export function nearPositionWeight(proximity,start=.5,full=.75){
 const t=clamp((proximity-start)/Math.max(.05,full-start));return t*t*(3-2*t);
}

// Scalar random-walk Kalman estimate. Update on distinct observations, never
// render frames. Sustained innovations raise process uncertainty so a real
// crossing is followed without letting one noisy reading reset the position.
export class CirclePositionFilter{
 observe(value,at,enabled=true){
  if(!Number.isFinite(this.value)||!enabled||at-this.at>4){this.value=value;this.variance=.018;this.direction=0;this.run=0;}
  else{
   const dt=clamp(at-this.at,0,1),innovation=value-this.value;
   const direction=Math.abs(innovation)>.18?Math.sign(innovation):0;
   this.run=direction&&direction===this.direction?this.run+1:direction?1:0;this.direction=direction;
   const process=.008*dt+(this.run>=2?Math.min(.15,innovation*innovation*.2):0);
   this.variance+=process;
   const gain=this.variance/(this.variance+.018);
   this.value=clamp(this.value+gain*innovation,-1,1);this.variance*=1-gain;
  }
  this.at=at;return this.value;
 }
}

export class SinglePhoneMotion{
 constructor(){this.radio=new PhoneRadioMotion();this.reset();}
 reset(){this.shakeGate=new VisualShakeGate();this.shakeBall=new ShakeBall();this.lean=new MovementLean();this.shakeLevel=0;this.shakePhase=0;this.at=null;this.shift=0;this.velocity=0;this.proximity=0;this.near=0;this.observedNear=0;this.observedSide=0;this.seen=-Infinity;this.sampleKey=null;this.filter=new CirclePositionFilter();}
 update(phone,{single=true,live=true,flipped=false,reduced=false,visuals={},shakeSignal=null}={},now){
  const key=[phone?.id,phone?.epoch,phone?.spatial?.association_epoch,phone?.spatial?.reception_resets].join('/');
  if(key!==this.key){this.reset();this.key=key;this.at=now;}
  const s=positionSettings(visuals),dt=clamp((now-(this.at??now))/1000,0,.1);this.at=now;
  const frame=single?orientMotion(this.radio.update(phone?.spatial,live,now,flipped),flipped):{fresh:false};
  const near=phone?.proximity,valid=live&&phone?.associated&&near&&!near.held&&Number.isFinite(near.percent);
  const proximity=valid?clamp(near.percent/100):0;
  const trustworthy=single&&valid&&frame.fresh&&Number.isFinite(frame.balance)&&(frame.positionSource==='csi-fingerprint'||Number.isFinite(phone?.spatial?.motion?.x_db));
  const stamp=frame.positionSource==='csi-fingerprint'?phone?.spatial?.csi_spatial?.at:frame.sourceAt;
  const sampleKey=[stamp,frame.positionSource,flipped].join('/');
  if(trustworthy&&Number.isFinite(stamp)&&sampleKey!==this.sampleKey){
   this.sampleKey=sampleKey;this.seen=now;this.observedNear=proximity;
   this.observedSide=this.filter.observe(frame.balance*2-1,now/1000,s.positionKalman);
  }
  // Repeated cached snapshots must not keep a held side alive indefinitely.
  // Known departure, disabling, or multiple phones bypass the brief-gap hold.
  const allowed=single&&s.positionFollow&&phone?.associated;
  const available=allowed&&(trustworthy||now-this.seen<=s.positionHold*1000);
  this.near+=(this.observedNear-this.near)*(1-Math.exp(-dt/.7));
  const target=available?clamp(this.observedSide*s.positionSensitivity,-1,1)*nearPositionWeight(this.near,s.positionNear/100,s.positionFull/100)*s.positionTravel:0;
  // Analytic critically damped spring: continuous velocity, no ringing, and
  // smooth direction changes instead of an instant ease back toward centre.
  if(reduced){this.shift=target;this.velocity=0;}
  else{
   const omega=2/s.positionSmooth,error=this.shift-target,b=this.velocity+omega*error,decay=Math.exp(-omega*dt);
   this.shift=target+(error+b*dt)*decay;this.velocity=(this.velocity-omega*b*dt)*decay;
   if(Math.abs(this.shift)>s.positionTravel){this.shift=clamp(this.shift,-s.positionTravel,s.positionTravel);this.velocity=0;}
  }
  this.proximity+=(proximity-this.proximity)*(reduced?1:1-Math.exp(-dt/.3));
  if(Math.abs(proximity-this.proximity)<.0001)this.proximity=proximity;
  const tilt=this.lean.update(this.velocity,dt,{intensity:s.positionLean,active:allowed,reduced});
  const shakeMode=single&&visuals.centreMode==='shake',shakeConfig=shakeSettings(visuals);
  const close=nearPositionWeight(proximity,s.positionNear/100,s.positionFull/100);
  const accepted=shakeSignal?shakeMode&&valid&&close>0&&!reduced&&shakeSignal.active:this.shakeGate.update(frame,shakeMode&&valid&&close>0&&!reduced,shakeConfig);
  const targetLevel=accepted?(shakeSignal?shakeSignal.level:Number.isFinite(frame.controlLevel)?clamp(frame.controlLevel*shakeConfig.shakeSensitivity)*close:0):0;
  if(shakeMode&&!reduced){
   this.shakeLevel+=(targetLevel-this.shakeLevel)*(1-Math.exp(-dt/(targetLevel>this.shakeLevel?.065:shakeConfig.shakeSettle/4)));
   this.shakePhase+=dt*(.16+3.9*this.shakeLevel);
  }else{this.shakeLevel=0;this.shakePhase=0;this.shakeBall=new ShakeBall();}
  const shake=shakeMode?{phase:this.shakePhase,level:this.shakeLevel,...this.shakeBall.update(this.shakeLevel,dt,shakeConfig),scale:shakeDistanceScale(this.proximity,s.positionNear/100,shakeConfig)}:null;
  const pan=allowed?Math.sin(this.shakePhase*3.7)*this.shakeLevel*.014*Math.min(1,s.positionLean):0;
  return {tilt,pan,shake,shift:this.shift,indicatorFraction:this.proximity,state:!allowed?'centred':trustworthy?'following':available?'holding':'returning'};
 }
}
