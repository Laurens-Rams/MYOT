const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
// Display inertia from the circle's smoothed velocity, not raw antenna noise.
// One tiny spring on the existing frame loop; no effect on sound or position.
export class MovementLean{
 constructor(){this.reset();}
 reset(){this.angle=0;this.speed=0;this.previous=0;this.acceleration=0;}
 update(velocity,dt,{intensity=.65,active=true,reduced=false}={}){
  intensity=clamp(Number.isFinite(intensity)?intensity:0,0,2);
  if(reduced||!intensity){this.reset();return 0;}
  dt=clamp(dt,0,.1);if(!dt)return this.angle;
  const acceleration=clamp((velocity-this.previous)/dt,-3,3);this.previous=velocity;
  this.acceleration+=(acceleration-this.acceleration)*(1-Math.exp(-dt/.12));
  const target=active?clamp(velocity*.40+this.acceleration*.025,-.09,.09)*intensity:0;
  const steps=Math.ceil(dt*120),step=dt/steps;
  for(let i=0;i<steps;i++){
   this.speed+=(100*(target-this.angle)-16*this.speed)*step;
   this.angle+=this.speed*step;
  }
  this.angle=clamp(this.angle,-.20,.20);
  return this.angle;
 }
}
export function movementView(angles,tilt=0,reduced=false,pan=0){
 const lean=reduced||!Number.isFinite(tilt)?0:clamp(tilt,-.20,.20);
 return {...angles,yaw:angles.yaw-lean+(reduced?0:pan),roll:lean*.35};
}
