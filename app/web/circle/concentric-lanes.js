const ease=t=>t*t*(3-2*t),mix=(a,b,t)=>a+(b-a)*t;
export const laneTargets=(count,{laneInner=100,laneOuter=420,laneGap=18}={})=>{
 const span=Math.max(1,laneOuter-laneInner);
 laneGap=Math.min(laneGap,Math.max(0,(span-12*count)/Math.max(1,count-1)));
 const width=(span-laneGap*Math.max(0,count-1))/Math.max(1,count);
 return Array.from({length:count},(_,i)=>({inner:laneInner+i*(width+laneGap),outer:laneInner+i*(width+laneGap)+width,margin:Math.min(laneGap*.28,width*.2)}));
};
// Admission order is held through brief missing reads. A new phone occupies
// the outside band; old geometry shrinks without clearing its traffic history.
export class ConcentricLanes{
 constructor(){this.reset();}
 reset(){this.order=[];this.entries=new Map();this.signature='';}
 update(ids,active,fresh,settings,now,reduce=false){
  for(const id of this.order){const e=this.entries.get(id);if(!ids.includes(id)){this.entries.delete(id);continue;}if(active.includes(id))e.missing=null;else if(fresh)e.missing??=now;}
  this.order=this.order.filter(id=>this.entries.has(id)&&!(fresh&&this.entries.get(id).missing!==null&&now-this.entries.get(id).missing>4000));
  for(const id of active)if(!this.order.includes(id)){this.order.push(id);this.entries.set(id,{born:now,missing:null,new:true});}
  const targets=laneTargets(this.order.length,settings),signature=JSON.stringify([this.order,settings.laneInner,settings.laneOuter,settings.laneGap]);
  if(signature!==this.signature){
   this.order.forEach((id,i)=>{const e=this.entries.get(id),current=e.to?this.read(id,now,reduce):null,target=targets[i];e.from=current||{inner:Math.min(444,settings.laneOuter+14),outer:Math.min(449,settings.laneOuter+20),margin:target.margin};e.to=target;e.start=now;e.duration=settings.laneTransition*1000;e.new=false;});this.signature=signature;
  }
  const result=new Map();this.order.forEach((id,index)=>result.set(id,{...this.read(id,now,reduce),index,count:this.order.length}));return result;
 }
 read(id,now,reduce=false){const e=this.entries.get(id);if(!e?.to)return null;const t=reduce?1:ease(Math.min(1,Math.max(0,(now-e.start)/e.duration))),show=reduce?1:Math.min(1,Math.max(0,(now-e.born)/Math.min(900,e.duration)));
  return {inner:mix(e.from.inner,e.to.inner,t),outer:mix(e.from.outer,e.to.outer,t),margin:e.to.margin,opacity:show,joined:reduce?0:Math.max(0,1-(now-e.born)/2400)};
 }
}
