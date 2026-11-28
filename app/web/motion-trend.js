const finite=Number.isFinite;
export const validMotionChains=v=>Array.isArray(v)&&v.length===4&&v.every(x=>finite(x)&&x>=-127&&x<0);
const median=values=>{const a=values.sort((a,b)=>a-b),n=a.length;return n%2?a[n>>1]:(a[n/2-1]+a[n/2])/2;};
const norm=v=>Math.hypot(...v);
const pairRate=(d,dt)=>{
  const pairs=[];for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)pairs.push(Math.abs(d[i]-d[j])/(2*dt));
  return pairs.sort((a,b)=>a-b)[2];
};

// The lab's robust signed slopes, on a shorter time window. Suppress isolated
// excursions where history permits. Two strong changes in a consistent RF
// direction respond sooner than the full trend; these are radio units, not m/s.
export class MotionTrend {
  constructor(){this.reset();}
  reset(){this.points=[];this.previousDelta=null;this.last=null;}
  observe(chains,at,window=.42){
    if(!validMotionChains(chains)||!finite(at)){this.reset();return null;}
    let previous=this.points.at(-1),dt=previous?at-previous.at:Infinity;
    if(dt<=0)return this.last;
    if(dt>.6){this.reset();previous=null;}
    const mean=chains.reduce((a,b)=>a+b,0)/4,vector=chains.map(v=>v-mean);
    let fast=0,delta=null;
    if(previous&&dt>=.08&&dt<=.25){
      const change=vector.map((v,i)=>v-previous.vector[i]),rate=pairRate(change,dt);
      delta={change,rate};
      const old=this.previousDelta;
      if(old&&old.rate>=8&&rate>=8){
        const coherence=change.reduce((s,v,i)=>s+v*old.change[i],0)/(norm(change)*norm(old.change));
        if(coherence>=.65)fast=Math.min(old.rate,rate);
      }
    }
    this.previousDelta=delta;
    this.points.push({at,vector});this.points=this.points.filter(p=>at-p.at<=window).slice(-16);
    const points=this.points;
    if(points.length<3||at-points[0].at<.18)return this.last=null;
    const slopes=vector.map((v,k)=>{
      const values=[];
      for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
        const span=points[j].at-points[i].at;
        if(span>=.08)values.push((points[j].vector[k]-points[i].vector[k])/span);
      }
      return median(values);
    });
    const trend=Math.hypot(...slopes)/2;
    return this.last={rate:Math.max(trend,fast),trend,fast};
  }
}
