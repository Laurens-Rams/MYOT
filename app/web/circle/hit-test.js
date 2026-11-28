import {clamp,cubicPoint} from './scene-geometry.js';
export function pickProjected(points,project,x,y){
  let nearest=null,distance=12;
  const segment=(a,b,width=0)=>{const dx=b.x-a.x,dy=b.y-a.y,t=clamp(((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1));return Math.max(0,Math.hypot(x-a.x-t*dx,y-a.y-t*dy)-width/2);};
  for(const p of points||[]){
   let d=Infinity;
   if(p.curve){
    const lift=34+Math.min(42,Math.hypot(p.curve[3].x-p.curve[0].x,p.curve[3].y-p.curve[0].y)*.13);let prev=null;
    for(let i=0;i<=40;i++){const t=i/40,q=cubicPoint(p.curve,t,lift),shown=project(q.x,q.y,q.z+(p.exchange?.from.direction==='up'?5:0)*(1-t)+(p.exchange?.to.direction==='up'?5:0)*t);if(prev)d=Math.min(d,segment(prev,shown,p.widths[0]*(1-t)+p.widths[1]*t));prev=shown;}
   }else if(p.arc){
    let prev=null;const z=p.burst?.direction==='up'?5:0;
    for(let i=0;i<=24;i++){const a=p.arc.start+(p.arc.end-p.arc.start)*i/24,q=project(450+Math.cos(a)*p.arc.radius,450+Math.sin(a)*p.arc.radius,z);if(prev)d=Math.min(d,segment(prev,q,p.arc.width));prev=q;}
   }else if(p.start){d=segment(project(p.start.x,p.start.y),project(p.x,p.y));}
   else if(Number.isFinite(p.x)){const q=project(p.x,p.y,8);d=Math.hypot(Math.max(0,Math.abs(x-q.x)-(p.half||0)),Math.max(0,Math.abs(y-q.y)-(p.halfHeight||0)));}
   if(d<distance){distance=d;nearest=p;}
  }
  return nearest?{point:nearest,distance}:null;
 }
