// A musical hold, not a new sensor reading. Only accepted fresh movement can
// extend it. Missing estimates preserve the current voice and its natural tail.
export class ContinuousGesture {
 constructor(){this.reset();}
 reset(){this.identity=null;this.until=-Infinity;this.last=null;this.lastFresh=-Infinity;this.sample=-Infinity;this.bridged=false;}
 observe(frame,now,holdMs=2000){
  if(!frame||frame.ready===false&&!frame.soft){this.reset();return {valid:false,gate:false,reset:true};}
  if(frame.soft){
   if(!this.last||(frame.identity?frame.identity!==this.identity:frame.generation!==this.last.generation)){this.reset();return {valid:false,gate:false,reset:true};}
   this.bridged=true;
   return {...this.last,valid:true,gate:now<this.until,reset:false,bridging:true,speed:0};
  }
  const changed=this.identity!==frame.identity,rebase=changed||this.bridged||now-this.lastFresh>holdMs;
  if(changed)this.reset();
  if(rebase){this.identity=frame.identity;this.anchor=frame;}
  const at=Number.isFinite(frame.sampleAt)?frame.sampleAt:now;
  const travel=Math.max(Math.abs(frame.position-this.anchor.position),Math.abs(frame.pitchPosition-this.anchor.pitchPosition))>=.002;
  const motion=frame.moving&&at>this.sample;
  // In movement mode the qualified radio gate owns excitation. Position
  // smoothing and RF jitter alone must not keep extending the sound.
  if(!rebase&&travel&&frame.qualifiedOnly!==true||!changed&&motion){this.anchor=frame;this.until=now+holdMs;}
  this.sample=Math.max(this.sample,at);this.lastFresh=now;this.last=frame;this.bridged=false;
  return {...frame,valid:true,gate:now<this.until,reset:changed,bridging:false};
 }
}
