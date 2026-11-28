import {CentreGrains} from './centre-grains.js';

// Keep the existing gathering experiment intact. Only the live Circle
// readout needs to settle fast enough to follow rapidly changing values.
export class ReadableCentreGrains extends CentreGrains {
 setMovingShare(value=.18){this.movingShare=Number.isFinite(value)?Math.max(0,Math.min(1,value)):.18;}
 setWander(value=.35){this.wander=Number.isFinite(value)?Math.max(0,Math.min(1,value)):.35;}
 step(sources,dt,time,reducedMotion=false){
  const threshold=1-(this.movingShare??.18);
  for(const p of this.points){
   // Held grains keep their stroke destination until the value changes.
   // Releasing them resumes the same simulator rather than replacing points.
   if(p.seed<threshold){p.walkAt=Infinity;p.readoutX=p.x;p.readoutY=p.y;}
   else if(!Number.isFinite(p.walkAt))p.walkAt=this.motionTime+.2;
  }
  super.step(sources,dt,time,reducedMotion);
  const elapsed=Math.max(0,Math.min(.05,dt)),settle=reducedMotion?1:1-Math.exp(-elapsed*42);
  for(const p of this.points)if(p.visibleSeed&&p.owner){
   if(p.seed>=threshold){
    // Keep loose grains near their real stroke instead of roaming far away.
    const tightness=(1-(this.wander??.35))/.65;
    const returnToStroke=reducedMotion?1:1-Math.exp(-elapsed*5*tightness);
    p.x+=(p.anchorX-p.x)*returnToStroke;p.y+=(p.anchorY-p.y)*returnToStroke;
    const damping=Math.exp(-elapsed*(4+4*tightness));p.vx*=damping;p.vy*=damping;continue;
   }
   const x=p.anchorX,y=p.anchorY;
   p.x=p.readoutX+(x-p.readoutX)*settle;p.y=p.readoutY+(y-p.readoutY)*settle;p.vx*=1-settle;p.vy*=1-settle;
   if(Math.hypot(p.x-x,p.y-y)<.35){p.x=x;p.y=y;p.vx=p.vy=0;}
   const arrived=Math.exp(-Math.hypot(p.x-x,p.y-y)/10);
   p.light=(p.contour?.96:.72+.18*p.seed)*arrived;p.glow=p.light;
  }
 }
}
