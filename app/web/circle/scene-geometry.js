// Pure geometry in the established 900-unit circle coordinate system.
export const TAU=Math.PI*2;
export const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export function cubicPoint(curve,t,lift=0){
 const [a,b,c,d]=curve,u=1-t;
 return {x:u*u*u*a.x+3*u*u*t*b.x+3*u*t*t*c.x+t*t*t*d.x,
  y:u*u*u*a.y+3*u*u*t*b.y+3*u*t*t*c.y+t*t*t*d.y,z:Math.sin(t*Math.PI)*lift};
}
export function flattenPath(commands){
 const paths=[];let current=null,last={x:0,y:0};
 const move=(x,y)=>{current=[{x,y}];paths.push(current);last=current[0];};
 const line=(x,y)=>{if(!current)move(x,y);else{last={x,y};current.push(last);}};
 for(const [name,...v]of commands){
  if(name==='moveTo')move(...v);
  else if(name==='lineTo')line(...v);
  else if(name==='rect'){const [x,y,w,h]=v;move(x,y);line(x+w,y);line(x+w,y+h);line(x,y+h);line(x,y);current.closed=true;}
  else if(name==='closePath'){if(current?.length){line(current[0].x,current[0].y);current.closed=true;}}
  else if(name==='bezierCurveTo'||name==='quadraticCurveTo'){
   const a={...last},quadratic=name==='quadraticCurveTo';
   const b={x:v[0],y:v[1]},c=quadratic?b:{x:v[2],y:v[3]},d={x:v[quadratic?2:4],y:v[quadratic?3:5]};
   const count=Math.max(4,Math.min(48,Math.ceil((Math.hypot(b.x-a.x,b.y-a.y)+Math.hypot(d.x-b.x,d.y-b.y))/9)));
   for(let i=1;i<=count;i++){const t=i/count,u=1-t,p=quadratic?{x:u*u*a.x+2*u*t*b.x+t*t*d.x,y:u*u*a.y+2*u*t*b.y+t*t*d.y}:cubicPoint([a,b,c,d],t);line(p.x,p.y);}
  }else if(name==='arc'){
   const [x,y,r,start,end,ccw=false]=v;let span=end-start;
   if(!ccw){span=span>=TAU?TAU:((span%TAU)+TAU)%TAU;}else{span=span<=-TAU?-TAU:-(((-span%TAU)+TAU)%TAU);}
   const count=Math.max(2,Math.min(240,Math.ceil(Math.abs(span)*Math.max(2,r)/5)));
   line(x+Math.cos(start)*r,y+Math.sin(start)*r);
   for(let i=1;i<=count;i++){const a=start+span*i/count;line(x+Math.cos(a)*r,y+Math.sin(a)*r);}
  }
 }
 return paths;
}
export function dashedPaths(path,dash){
 if(!dash?.length||dash.every(v=>v===0))return [path];
 const lengths=dash.length%2?[...dash,...dash]:dash,result=[];
 let part=0,left=Math.max(.05,lengths[0]),segment=[];
 for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],length=Math.hypot(b.x-a.x,b.y-a.y);if(!length)continue;
  let at=0;
  while(at<length-1e-7){
   const take=Math.min(left,length-at),p=t=>({x:a.x+(b.x-a.x)*t/length,y:a.y+(b.y-a.y)*t/length});
   if(part%2===0){if(!segment.length)segment.push(p(at));segment.push(p(at+take));}
   at+=take;left-=take;
   if(left<1e-6){if(segment.length){result.push(segment);segment=[];}part=(part+1)%lengths.length;left=Math.max(.05,lengths[part]);}
  }
 }
 if(segment.length)result.push(segment);return result;
}
export function hash01(value){let h=2166136261;for(const c of String(value)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;return (h>>>0)/4294967296;}
export function orbitAngles(seconds,amount=1,speed=1,reduce=false){
 if(reduce)return {yaw:0,pitch:0};
 const phase=seconds/25*TAU*speed;
 return {yaw:Math.sin(phase)*Math.PI/30*amount,pitch:Math.sin(phase*.73+.6)*Math.PI/60*amount};
}
