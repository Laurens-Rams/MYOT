import {ContinuousGesture} from './continuous-gesture.js';

export const distanceLed = state => state?.graph?.graph?.studio?.interaction_mode === 'distance-led';

// Connection holds the distance voice open; stillness is a playable state.
// A short missing-reading grace is musical continuity, never a fresh reading.
export class DistanceGesture extends ContinuousGesture {
 reset(){super.reset();this.distanceActive=false;}
 observe(frame,now,holdMs=2000){
  if(!frame?.distanceLed&&!(frame?.soft&&this.distanceActive)){
   if(this.distanceActive)this.reset();
   return super.observe(frame,now,holdMs);
  }
  if(frame.soft){
   if(!this.last||frame.identity!==this.identity){this.reset();return {valid:false,gate:false,reset:true};}
   return {...this.last,valid:true,gate:now<this.until,reset:false,bridging:true,speed:0};
  }
  const changed=this.identity!==frame.identity;
  if(changed)this.reset();
  this.distanceActive=true;this.identity=frame.identity;this.last=frame;this.lastFresh=now;this.until=now+220;
  return {...frame,valid:true,gate:true,reset:changed,bridging:false,speed:0};
 }
}

// Clocked articulation for Dub: one immediate arrival, then one chord every
// two beats. Polling or distance jitter cannot add attacks, and gaps never catch up.
export class DistancePulse {
 reset(){this.identity=null;this.slot=null;}
 observe(control,now,bpm=120){
  if(!control?.valid||!control.distanceLed){this.reset();return false;}
  const slot=Math.floor(now/(120000/Math.max(30,Math.min(240,bpm))));
  if(!control.gate||control.bridging){this.slot=slot;return false;}
  const changed=this.identity!==control.identity;
  const trigger=changed||this.slot!==slot;
  this.identity=control.identity;this.slot=slot;
  return trigger;
 }
}
