export const curveSourceKey=p=>`connection/${p.exchange.exit[1]}/${p.exchange.entry[1]}`;
export const burstSourceKey=b=>`burst/${b.id}`;

// These timestamps animate already-observed surfaces. They are never packet
// timestamps, reconstructed audio or an additional detector.
export class SurfaceArrivals{
 constructor(){this.reset();}
 reset(){this.births=new Map();}
 observe(keys,clock){
  const active=new Set(keys.filter(Boolean));
  for(const key of active)if(!this.births.has(key))this.births.set(key,clock);
  for(const [key,at]of this.births)if(!active.has(key)&&clock-at>65)this.births.delete(key);
  while(this.births.size>30000)this.births.delete(this.births.keys().next().value);
 }
 born(key){return key?(this.births.get(key)??-100):-100;}
}
// Same one-time envelope for the solid connection and its particle surface.
export const connectionReveal=(age,amount=1)=>{if(amount<=0)return 1;const t=Math.max(0,Math.min(1,age/(.42+Math.min(2,amount)*.12)));return t*t*(3-2*t);};
export const ARRIVAL_GLSL=`float connectionReveal(float born,float clock,float amount){
 if(born< -50.||amount<=0.)return 1.;return smoothstep(0.,.42+min(2.,amount)*.12,max(0.,clock-born));
}`;
export const gatherProgress=(age,duration=.6)=>Math.max(0,1-Math.max(0,age)/duration)**3;
