import {grainRandom} from './grain-motion.js';

export const centreModes=['none','distance','shake'];
export const centreModeLabels={none:'None',distance:'Distance',shake:'Shake'};

// The accepted visual shake also triggers the musical shake; drawing controls stay visual.
export const shakeSpecs=[
 ['shakeStrength','Shake strength',0,5,.1,2.4],
 ['shakeThreshold','Minimum shake strength',0,40,1,14],
 ['shakeConfirm','Shake confirmation',.08,.4,.02,.12],
 ['shakeEdgeSize','Size at active edge',.5,1.5,.05,.8],
 ['shakeCloseSize','Size when closest',1,2,.05,1.45],
 ['shakeSensitivity','Shake sensitivity',.5,4,.1,1.5],
 ['shakeBounce','Whole-ball bounce',0,1,.05,.7],
 ['shakeChaos','Chaos',0,1,.05,.45],
 ['shakeSettle','Settling time',.2,2.5,.1,.8],
 ['shakeLinks','Connecting lines',0,1,.05,.55],
 ['shakeInnerLinks','Inside connections',0,1,.05,.35],
 ['shakeLineWidth','Line thickness',.2,2,.05,.45],
 ['shakeLineOpacity','Line opacity',0,1,.05,.32]
];
export const shakeDefaults=Object.freeze(Object.fromEntries(shakeSpecs.map(([id,,,,,value])=>[id,value])));
export function shakeSettings(value={}){
 return Object.fromEntries(shakeSpecs.map(([id,,min,max,,fallback])=>[id,Number.isFinite(value[id])?Math.max(min,Math.min(max,value[id])):fallback]));
}
// Require repeated fresh strong observations, not repeated animation frames.
// This is a stricter visual gate, not a claim to identify a physical gesture.
export class VisualShakeGate {
 constructor(){this.clear();}
 clear(){this.at=null;this.since=null;this.active=false;}
 update(frame,eligible,settings){
  const at=frame?.sourceAt,rate=frame?.controlRate;
  if(!eligible||!frame?.rateFresh||frame.guarded||!Number.isFinite(at)||!Number.isFinite(rate)){this.clear();return false;}
  if(this.at!==null&&at===this.at)return this.active;
  if(this.at!==null&&(at<this.at||at-this.at>.6))this.clear();
  this.at=at;
  const minimum=settings.shakeThreshold*(this.active?.8:1);
  if(rate<minimum){this.since=null;this.active=false;return false;}
  if(this.since===null)this.since=at;
  this.active ||= at-this.since+1e-8>=settings.shakeConfirm;
  return this.active;
 }
}
export function shakeDistanceScale(proximity,start,settings){
 const t=Math.max(0,Math.min(1,(proximity-start)/Math.max(.05,1-start))),ease=t*t*(3-2*t);
 return settings.shakeEdgeSize+(settings.shakeCloseSize-settings.shakeEdgeSize)*ease;
}

// One damped body, not a physics simulation per grain. Small substeps keep
// impulses stable across frame drops; radio confidence still gates the input.
export class ShakeBall {
 constructor(){this.x=0;this.y=0;this.vx=0;this.vy=0;this.time=0;}
 update(level,dt,s){
  const steps=Math.max(1,Math.ceil(dt/.008)),h=dt/steps;
  for(let i=0;i<steps;i++){
   this.time+=h;const t=this.time,b=s.shakeBounce,c=s.shakeChaos;
   const reach=level*s.shakeStrength*4,omega=10,damping=22-10*b;
   const tx=reach*(Math.sin(t*12.7)+c*.55*Math.sin(t*27.1+.8));
   const ty=reach*(Math.cos(t*10.3+.7)+c*.5*Math.sin(t*23.7));
   this.vx+=((tx-this.x)*omega*omega-damping*this.vx)*h;
   this.vy+=((ty-this.y)*omega*omega-damping*this.vy)*h;
   this.x+=this.vx*h;this.y+=this.vy*h;
   const r=Math.hypot(this.x,this.y),limit=12;
   if(r>limit){const nx=this.x/r,ny=this.y/r,v=this.vx*nx+this.vy*ny;this.x=nx*limit;this.y=ny*limit;if(v>0){this.vx-=(1+.65*b)*v*nx;this.vy-=(1+.65*b)*v*ny;}}
  }
  return {x:this.x,y:this.y,stretch:Math.max(-.10,Math.min(.10,this.vx*.0005)),energy:Math.min(2,level*s.shakeStrength),chaos:s.shakeChaos};
 }
}

// Make the compact disc once. The GPU keeps these polar coordinates resident.
export const shakeGrains=Array.from({length:72},(_,i)=>({
 angle:i*2.39996323,radius:13*Math.sqrt((i+.5)/72),seed:grainRandom(i+71),
 size:1.25+.75*grainRandom(i+311),alpha:.48+.4*grainRandom(i+509)
}));

// A fixed sparse graph: neighbouring outer grains, plus a few inner spokes.
// Stable pairs follow their grains rather than finding all pairwise distances each frame.
const outerGrains=shakeGrains.map((g,id)=>({...g,id})).filter(g=>g.radius>=10.3).sort((a,b)=>(a.angle%(Math.PI*2))-(b.angle%(Math.PI*2)));
const outerEdges=outerGrains.map((g,i)=>[g.id,outerGrains[(i+1)%outerGrains.length].id]).sort((a,b)=>grainRandom(a[0]+821)-grainRandom(b[0]+821));
const innerGrains=shakeGrains.map((g,id)=>({...g,id})).filter(g=>g.radius>4&&g.radius<9).filter((_,i)=>i%2===0);
const innerEdges=innerGrains.map(g=>[g.id,outerGrains.reduce((best,o)=>{
 const d=Math.abs(Math.atan2(Math.sin(g.angle-o.angle),Math.cos(g.angle-o.angle)));
 return !best||d<best.d?{id:o.id,d}:best;
 },null).id]);
export function selectShakeLinks(visuals={}){
 const s=shakeSettings(visuals);
 if(s.shakeLinks<=0||s.shakeLineOpacity<=0)return [];
 return [...outerEdges.slice(0,Math.round(outerEdges.length*s.shakeLinks)),...innerEdges.slice(0,Math.round(innerEdges.length*s.shakeLinks*s.shakeInnerLinks))];
}
export function shakeLinkFade(a,b,scale=1){
 // Thin long crossings gently fade as the grains disperse instead of forming a dense cage.
 const length=Math.hypot(b.x-a.x,b.y-a.y)/Math.max(.1,scale);
 return Math.max(.12,Math.min(1,(80-length)/45));
}

// The flat fallback and QR handoff sample the same orbit as the vertex shader.
export function shakePoint(grain,{phase=0,level=0,x=0,y=0,stretch=0,energy=level,chaos=0,scale=1}={}){
 const {angle,radius,seed,size}=grain;
 const a=angle+phase*(.55+seed)*(seed<.5?-1:1);
 const r=radius*(1+.8*energy+.07*Math.sin(a*1.7+angle));
 const scatter=energy*(2+chaos*9);
 return {x:(x+Math.cos(a)*r*(1+stretch)+Math.sin(phase*(1.8+seed*1.7)+seed*27)*scatter)*scale,y:(y+Math.sin(a)*r*(1-stretch)+Math.cos(phase*(1.3+seed*1.1)+seed*19)*scatter)*scale,size:size*(1+energy*(.28+.22*seed))*scale};
}
export const SHAKE_ORBIT_GLSL=`
uniform vec4 shakeBody;uniform float shakeChaos;uniform float shakeScale;
vec2 shakePoint(vec2 polar,float seed,vec2 shake){
 float a=polar.x+shake.x*(.55+seed)*(seed<.5?-1.:1.);
 float r=polar.y*(1.+.8*shakeBody.w+.07*sin(a*1.7+polar.x));
 float scatter=shakeBody.w*(2.+shakeChaos*9.);
 return (shakeBody.xy+vec2(cos(a)*(1.+shakeBody.z),sin(a)*(1.-shakeBody.z))*r+vec2(sin(shake.x*(1.8+seed*1.7)+seed*27.),cos(shake.x*(1.3+seed*1.1)+seed*19.))*scatter)*shakeScale;
}`;

export function drawShakeCentre(canvas,state,colour,visuals={}){
 // Only the small flat fallback paints pixels. 3D moves the grains in its shader.
 if(canvas.width!==400||canvas.height!==400){canvas.width=400;canvas.height=400;}
 const c=canvas.getContext('2d');c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,400,400);c.fillStyle=colour;
 const points=shakeGrains.map(g=>shakePoint(g,state)),settings=shakeSettings(visuals);
 c.strokeStyle=colour;c.lineWidth=settings.shakeLineWidth;c.lineCap='round';
 for(const [a,b]of selectShakeLinks(visuals)){
  const from=points[a],to=points[b];c.globalAlpha=settings.shakeLineOpacity*shakeLinkFade(from,to,state.scale);
  c.beginPath();c.moveTo(200+from.x,200-from.y);c.lineTo(200+to.x,200-to.y);c.stroke();
 }
 for(let i=0;i<shakeGrains.length;i++){
  const grain=shakeGrains[i],p=points[i];c.globalAlpha=grain.alpha;
  c.fillRect(200+p.x-p.size/2,200-p.y-p.size/2,p.size,p.size);
 }
 c.globalAlpha=1;
}
