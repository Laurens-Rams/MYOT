import {NumberGrains} from '../number-grains.js';

// Circle-only behaviour: stable stroke grains keep the value readable while
// a smaller cohort visibly travels and gathers. Field/Piano stay unchanged.
export class CentreGrains extends NumberGrains {
 constructor(){super();this.gatherTime=0;this.changedAt=-Infinity;this.previousGlyph=null;}
 step(sources,dt,time,reducedMotion=false){
  const elapsed=Math.max(0,Math.min(.05,dt)),source=sources.find(s=>s.life>.002&&s.glyph.length);
  this.gatherTime+=elapsed;
  const changed=source&&this.previousGlyph&&source.glyph!==this.previousGlyph;
  if(changed&&!reducedMotion){
   this.changedAt=this.gatherTime;
   for(const p of this.points){
    p.departureLight=p.light||0;
    if(!p.visibleSeed||!p.owner||p.seed<.68)continue;
    // No position jump: tangential velocity makes the retained grain take a
    // bent path toward its newly assigned stroke before it settles.
    const angle=Math.atan2(p.y-source.y,p.x-source.x)+Math.PI/2+(p.seed-.5)*1.8;
    const speed=95+70*p.seed;
    p.vx+=Math.cos(angle)*speed;p.vy+=Math.sin(angle)*speed;
    p.shape=null;
   }
  }
  this.previousGlyph=source?.glyph??null;
  const age=this.gatherTime-this.changedAt,transition=age<1.4;
  if(!reducedMotion&&this.look.motion>0){
   for(const p of this.points)if(p.visibleSeed&&p.owner&&p.seed>=.68){
    const phase=p.seed*31,force=(transition?42:18)*Math.min(1.5,this.look.motion);
    p.vx+=Math.sin(this.gatherTime*.83+phase)*force*elapsed;
    p.vy+=Math.cos(this.gatherTime*.67+phase*1.3)*force*elapsed;
   }
  }
  // A value change has a short visible gathering period. Once settled, use
  // the original simulator speed and retain all identities/destinations.
  super.step(sources,elapsed*(transition&&!reducedMotion?.70:1),time,reducedMotion);
  if(transition&&!reducedMotion){
   const carry=.78*Math.exp(-age/.75);
   for(const p of this.points)if(p.visibleSeed&&p.owner)p.light=Math.max(p.light,(p.departureLight||0)*carry);
  }
 }
}
