import {PianoMovement} from './movement-expression.js';

const clamp=x=>Math.max(0,Math.min(1,x));

// Distance owns the note. Only an intentional gesture in a settled, near
// ten-point band can bend it; lateral position sets the continuous interval.
export class AcidDistanceBend {
 constructor(){this.motion=new PianoMovement();this.reset();}
 reset(){this.key=null;this.sample=null;this.low=this.high=null;this.since=null;this.seen=-Infinity;this.motion.reset();}
 update({key,sample,near,rawNear=near,balance,fresh,reading},now){
  if(key!==this.key){this.reset();this.key=key;}
  if(!fresh||!Number.isFinite(near)||!Number.isFinite(rawNear)||near<=.5||rawNear<=.5){this.reset();return 0;}
  if(sample!==undefined&&(this.sample===null||sample>this.sample)){
   if(now-this.seen>400){this.low=this.high=null;this.since=null;this.motion.reset();}
   this.sample=sample;this.seen=now;
   const low=Math.min(near,rawNear),high=Math.max(near,rawNear);
   this.low=Math.min(this.low??low,low);this.high=Math.max(this.high??high,high);
   if(this.high-this.low>.1+1e-8){this.low=low;this.high=high;this.since=now;this.motion.reset();}
   this.since??=now;
  }
  const settled=now-this.seen<=400&&now-this.since>=350&&this.high-this.low<=.1+1e-8;
  const amount=this.motion.update({...reading,ready:reading.ready&&settled},now);
  if(!amount||!Number.isFinite(balance))return 0;
  const x=clamp(balance)*2-1;
  // A small centre dead zone avoids tuning wobble around the unbent note.
  return Math.sign(x)*Math.max(0,(Math.abs(x)-.08)/.92)*7;
 }
}

// Add strikes to the existing two-beat distance pulse. The first accepted
// gesture answers immediately, then quarter/eighth notes follow the clock.
// No catch-up, extra hits on held samples, or double attacks on base beats.
export class DubMovementPulse {
 constructor(){this.motion=new PianoMovement();this.reset();}
 reset(){this.motion.reset();this.identity=null;this.active=false;this.pending=false;this.slot=null;this.lastHit=-Infinity;}
 observe(control,reading,now,bpm=120,baseline=false){
  if(!control?.valid||!control.distanceLed||!control.gate||control.bridging){this.reset();return false;}
  if(control.identity!==this.identity){this.reset();this.identity=control.identity;}
  const amount=this.motion.update(reading,now),beat=60000/Math.max(30,Math.min(240,bpm));
  const slot=Math.floor(now/(beat/2)),due=slot!==this.slot&&(amount>=.6||slot%2===0);
  this.pending=amount>0&&(!this.active||this.pending);
  const untilBase=beat*2-now%(beat*2);
  const extra=amount>0&&(this.pending||due)&&now-this.lastHit>=80&&untilBase>=80;
  this.active=amount>0;this.slot=slot;
  if(baseline||extra){this.pending=false;this.lastHit=now;return true;}
  return false;
 }
}
