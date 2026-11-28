import {exitSeed,packetCentre,rawPacketSeed,TURN_EXIT_GLSL} from './turn-exit.js';
import {RESPONSE_GLSL} from './musical-response.js';
import {INDICATOR_GLSL} from './indicator.js';
import * as THREE from '/circle/vendor/three/three.module.min.js';
import {flattenPath,dashedPaths,cubicPoint,clamp} from './scene-geometry.js';
import {ARRIVAL_GLSL,curveSourceKey} from './scene-arrivals.js';
import {partForOp,connectionParticleBoost} from './scene-parts.js';
import {BAND_GLSL} from './radial-band.js';
const colourCache=new Map(),gradientCache=new WeakMap();
const unitRings=new Map();
// Share a fixed live-scene cache budget: a solo phone can retain a busy sweep,
// while five phones use less total numeric storage than five former caches.
export const trafficCacheLimit=phones=>Math.floor(720000/Math.max(1,Math.min(5,Number(phones)||1)));
export function rgb(css){
 if(!colourCache.has(css)){
  const colour=new THREE.Color();colour.setStyle(css||'#ffffff',THREE.LinearSRGBColorSpace);
  colourCache.set(css,[colour.r,colour.g,colour.b]);
 }
 return colourCache.get(css);
}
function inkAt(ink,x,y){
 if(!ink?.sceneGradient)return rgb(ink);
 const {args:[x1,y1,x2,y2],stops}=ink.sceneGradient,dx=x2-x1,dy=y2-y1;
 const t=clamp(((x-x1)*dx+(y-y1)*dy)/(dx*dx+dy*dy||1));
 let sorted=gradientCache.get(ink);if(!sorted){sorted=stops.slice().sort((a,b)=>a[0]-b[0]);gradientCache.set(ink,sorted);}
 let lo=sorted[0],hi=sorted.at(-1);
 for(let i=1;i<sorted.length;i++)if(t<=sorted[i][0]){lo=sorted[i-1];hi=sorted[i];break;}
 const f=clamp((t-lo[0])/(hi[0]-lo[0]||1)),a=rgb(lo[1]),b=rgb(hi[1]);
 return a.map((v,i)=>v+(b[i]-v)*f);
}
export class InkBuilder{
 constructor(group=5,detail=1,withExit=false){this.exits=withExit?[]:null;this.exitCode=-1;this.exitX=0;this.exitY=0;this.detail=detail;this.traceBases=[];this.traceBase=0;this.positions=[];this.colours=[];this.groups=[];this.shades=[];this.profiles=[];this.edges=[];this.owners=[];this.elements=[];this.particleBoosts=[];this.elementIndex=new Map();this.owner=-1;this.group=group;}
 vertex(p,z,ink,alpha){this.traceBases.push(this.traceBase);this.positions.push(p.x-450,450-p.y,(p.z??0)+z);this.colours.push(...inkAt(ink,p.x,p.y),alpha);this.groups.push(this.group);this.shades.push(this.softShadow?-1:(p.shade??1));this.profiles.push(this.softShadow?(p.edge?.[3]??0):(p.profile??2));this.edges.push(...(p.edge||[0,0,0,0]));this.owners.push(this.owner);if(this.exits)this.exits.push(p.exitU??this.exitCode,this.exitX,this.exitY);}
 triangle(a,b,c,z,ink,alpha){for(const p of [a,b,c])this.vertex(p,z,ink,alpha);}
 disc(p,r,z,ink,alpha,steps=Math.max(6,Math.round(10*this.detail))){
  for(let i=0;i<steps;i++){const a=i/steps*Math.PI*2,b=(i+1)/steps*Math.PI*2;
   this.triangle({...p,edge:[0,0,r,0]},{x:p.x+Math.cos(a)*r,y:p.y+Math.sin(a)*r,z:p.z,exitU:p.exitU,edge:[Math.cos(a),-Math.sin(a),r,1]},{x:p.x+Math.cos(b)*r,y:p.y+Math.sin(b)*r,z:p.z,exitU:p.exitU,edge:[Math.cos(b),-Math.sin(b),r,1]},z,ink,alpha);}
 }
 roundCap(p,r,z,ink,alpha,angle){
  // Adaptive semicircles stay round when enlarged and avoid overlapping the
  // strip body. Tiny marks need fewer triangles than the former full discs.
  const steps=Math.max(8,Math.min(24,Math.ceil(Math.PI*Math.sqrt(r/.3)/2)));
  for(let i=0;i<steps;i++){
   const a=angle-Math.PI/2+i/steps*Math.PI,b=angle-Math.PI/2+(i+1)/steps*Math.PI;
   const edge=t=>({...p,x:p.x+Math.cos(t)*r,y:p.y+Math.sin(t)*r,edge:[Math.cos(t),-Math.sin(t),r,1]});
   this.triangle({...p,edge:[0,0,r,0]},edge(a),edge(b),z,ink,alpha);
  }
 }
 // A closed HUD circle has no caps. Reuse its unit polygon and fit the
 // segment count to the radius (under .16 circle units of radial error).
 ring(x,y,r,width,ink,alpha){
  if(!(r>0&&width>0&&alpha>0))return;
  const steps=Math.max(12,Math.min(128,Math.ceil(Math.PI/Math.acos(Math.max(0,1-.16/(r+width/2))))));
  let unit=unitRings.get(steps);
  if(!unit){unit=Array.from({length:steps},(_,i)=>[Math.cos(i*2*Math.PI/steps),Math.sin(i*2*Math.PI/steps)]);unitRings.set(steps,unit);}
  const half=width/2,inner=Math.max(0,r-half),outer=r+half;
  let firstIn,firstOut,prevIn,prevOut;
  for(const [dx,dy] of unit){
   const inside={x:x+inner*dx,y:y+inner*dy,edge:[-dx,dy,half,1]};
   const outside={x:x+outer*dx,y:y+outer*dy,edge:[-dx,dy,half,-1]};
   if(prevIn){this.triangle(prevIn,prevOut,inside,0,ink,alpha);this.triangle(prevOut,outside,inside,0,ink,alpha);}
   else{firstIn=inside;firstOut=outside;}
   prevIn=inside;prevOut=outside;
  }
  this.triangle(prevIn,prevOut,firstIn,0,ink,alpha);this.triangle(prevOut,firstOut,firstIn,0,ink,alpha);
 }
 stroke(path,width,z,ink,alpha,round=false){
  if(path.length<2||width<=0||alpha<=0)return;
  const r=width/2;
  // Shared strip vertices avoid overlapping alpha at every line segment.
  const left=[],right=[];
  for(let i=0;i<path.length;i++){
   const p=path[i],a=path[Math.max(0,i-1)],b=path[Math.min(path.length-1,i+1)],len=Math.hypot(b.x-a.x,b.y-a.y)||1;
   const nx=-(b.y-a.y)/len*r,ny=(b.x-a.x)/len*r;
   left.push({...p,x:p.x+nx,y:p.y+ny,edge:[nx/r,-ny/r,r,1]});right.push({...p,x:p.x-nx,y:p.y-ny,edge:[nx/r,-ny/r,r,-1]});
  }
  for(let i=1;i<path.length;i++){
   this.triangle(left[i-1],right[i-1],left[i],z,ink,alpha);
   this.triangle(right[i-1],right[i],left[i],z,ink,alpha);
  }
  if(round){
   if(this.group===0||this.group===1){
    const a=path[0],b=path[1],c=path.at(-2),d=path.at(-1);
    this.roundCap(a,r,z,ink,alpha,Math.atan2(a.y-b.y,a.x-b.x));
    this.roundCap(d,r,z,ink,alpha,Math.atan2(d.y-c.y,d.x-c.x));
   }else{this.disc(path[0],r,z,ink,alpha);this.disc(path.at(-1),r,z,ink,alpha);}
  }
 }
 fill(path,z,ink,alpha){
  if(path.length<3||alpha<=0)return;
  const contour=path.map(p=>new THREE.Vector2(p.x,p.y));
  for(const face of THREE.ShapeUtils.triangulateShape(contour,[]))this.triangle(...face.map(i=>path[i]),z,ink,alpha);
 }
 curve(point){
  // Suppressed background connections have no visible geometry. Keeping their
  // transparent strips used CPU, GPU uploads and particle sampling even after
  // the detail budget hid them.
  if(!(point.opacity>0)||!point.widths?.some(width=>width>0))return;
  if(this.owner>=0)this.particleBoosts[this.owner]=connectionParticleBoost(point);
  const z=0,startDepth=point.exchange?.from.direction==='up'?5:0,endDepth=point.exchange?.to.direction==='up'?5:0;
  const lift=34+Math.min(42,Math.hypot(point.curve[3].x-point.curve[0].x,point.curve[3].y-point.curve[0].y)*.13);
  const count=Math.max(16,Math.round(40*this.detail)),strips=[];
  for(let i=0;i<=count;i++){
   const t=i/count,p=cubicPoint(point.curve,t,lift),a=cubicPoint(point.curve,Math.max(0,t-.002)),b=cubicPoint(point.curve,Math.min(1,t+.002));
   if(this.exits)p.exitU=point.exchange?.from.direction==='up'?t:1-t;
   p.z+=startDepth*(1-t)+endDepth*t;
   const len=Math.hypot(b.x-a.x,b.y-a.y)||1,r=(point.widths[0]*(1-t)+point.widths[1]*t)/2;
   // The fragment shader shades a rounded cross-section using this -1..1
   // width coordinate, without extra strips, lights or shadow maps.
   strips.push([-1,1].map(side=>({...p,x:p.x-(b.y-a.y)/len*r*side,y:p.y+(b.x-a.x)/len*r*side,
    edge:[-(b.y-a.y)/len,-(b.x-a.x)/len,r,side],profile:side,shade:.92+.08*Math.sin(Math.PI*t)})));
  }
  for(let i=1;i<=count;i++){
   for(let j=0;j<1;j++){
    this.triangle(strips[i-1][j],strips[i-1][j+1],strips[i][j],z,point.ink,point.opacity);
    this.triangle(strips[i-1][j+1],strips[i][j+1],strips[i][j],z,point.ink,point.opacity);
   }
  }
  this.disc({...point.curve[0],z:startDepth,exitU:startDepth?0:1},point.widths[0]/2,z,point.ink,point.opacity);
  this.disc({...point.curve[3],z:endDepth,exitU:endDepth?0:1},point.widths[1]/2,z,point.ink,point.opacity);
 }
 // Cached traffic is a completed batch: assemble its numeric buffers in bulk
 // instead of growing millions of JS array entries again on every reveal.
 captureCached(capture,cache,previous){
  const records=capture.ops.map(op=>{
   const key=op.type==='curve'?curveSourceKey(op.point):op.key,p=op.point;
   const state=op.state,stroke=op.type==='stroke'||op.type==='strokeRect';
   const ink=stroke?state.strokeStyle:state?.fillStyle;
   const signature=this.detail+'/'+JSON.stringify(op.type==='curve'
    ?[key,op.z,p.exchange.from.direction,p.exchange.to.direction,p.curve,p.widths,p.ink?.sceneGradient||p.ink,p.opacity]
    :[key,op.type,op.z,op.traceBase,op.group,op.args,ink?.sceneGradient||ink,state?.globalAlpha,state?.softShadow,stroke&&state.lineWidth,stroke&&state.lineCap,stroke&&state.dash]);
   return {op,key,signature};
  });
  this.signatures=records.map(r=>r.signature);
  const unchanged=previous?.signatures?.length===records.length&&this.signatures.every((s,i)=>s===previous.signatures[i]);
  const positionLimit=cache.positionLimit??180000;
  // Never evict a piece needed later in this same frame. A sequential FIFO
  // scan larger than the cache used to discard every hit before reaching it.
  if(!unchanged){const wanted=new Set(this.signatures);for(const [key,piece]of cache)if(!wanted.has(key)){cache.weight-=piece.positions.length;cache.delete(key);}}
  while(cache.weight>positionLimit){const key=cache.keys().next().value;cache.weight-=cache.get(key).positions.length;cache.delete(key);}
  if(unchanged)return previous;
  const chunks=[];let vertices=0;this.cacheHits=0;
  for(const {op,key,signature}of records){
   if(key&&!this.elementIndex.has(key)){this.elementIndex.set(key,this.elements.length);this.elements.push(key);}
   const owner=key?this.elementIndex.get(key):-1;
   let piece=cache.get(signature);
   if(piece)this.cacheHits++;
   else{
    piece=new InkBuilder(5,this.detail,!!this.exits).capture({ops:[op]});
    for(const field of ['positions','colours','groups','shades','profiles','edges','traceBases'])piece[field]=Float64Array.from(piece[field]);
    if(piece.exits)piece.exits=Float32Array.from(piece.exits);
    if(cache.size<4096&&(cache.weight||0)+piece.positions.length<=positionLimit){cache.set(signature,piece);cache.weight=(cache.weight||0)+piece.positions.length;}
   }
   if(owner>=0)this.particleBoosts[owner]=piece.particleBoosts[0]??1;
   chunks.push({piece,owner});vertices+=piece.positions.length/3;
  }
  const fields={positions:3,colours:4,groups:1,shades:1,profiles:1,edges:4,traceBases:1};
  for(const [field,size]of Object.entries(fields))this[field]=new Float64Array(vertices*size);
  if(this.exits)this.exits=new Float32Array(vertices*3);
  this.owners=new Int32Array(vertices);let offset=0;
  for(const {piece,owner}of chunks){
   for(const [field,size]of Object.entries(fields))this[field].set(piece[field],offset*size);
   if(this.exits)this.exits.set(piece.exits,offset*3);
   const n=piece.positions.length/3;this.owners.fill(owner,offset,offset+n);offset+=n;
  }
  return this;
 }
 capture(capture,cache=null,previous=null){
  if(cache)return this.captureCached(capture,cache,previous);
  for(const op of capture.ops){
   this.group=partForOp(op);this.softShadow=!!op.state?.softShadow;this.traceBase=op.traceBase||0;
   const key=op.type==='curve'?curveSourceKey(op.point):op.key;
   if(key&&!this.elementIndex.has(key)){this.elementIndex.set(key,this.elements.length);this.elements.push(key);}
   this.owner=key?this.elementIndex.get(key):-1;
   if(this.exits){
    const centre=packetCentre(op);
    this.exitCode=centre?-2-exitSeed(key):-1;
    this.exitX=centre?centre.x-450:op.type==='curve'?exitSeed(key):0;
    this.exitY=centre?450-centre.y:0;
   }
   if(op.type==='curve'){this.curve(op.point,op.z);continue;}
   const state=op.state,stroke=op.type==='stroke'||op.type==='strokeRect';
   let commands=op.args[0];
   if(op.type==='fillRect'||op.type==='strokeRect')commands=[['rect',...op.args]];
   if(!['fill','stroke','fillRect','strokeRect'].includes(op.type))continue;
   const rawPackets=this.exits&&key?.startsWith('packet-strokes/');
   for(const path of flattenPath(commands)){
    if(rawPackets){
     const a=path[0],b=path.at(-1),x=(a.x+b.x)/2,y=(a.y+b.y)/2;
     this.exitCode=-2-rawPacketSeed(x,y);this.exitX=x-450;this.exitY=450-y;
    }
    if(stroke)for(const part of dashedPaths(path,state.dash))this.stroke(part,state.lineWidth,op.z,state.strokeStyle,state.globalAlpha,state.lineCap==='round');
    else this.fill(path,op.z,state.fillStyle,state.globalAlpha);
   }
  }
  return this;
 }

 apply(geometry,arrivals=null){
  // Each surface has one arrival time, shared by all of its vertices.
  const births = arrivals ? this.elements.map(key=>arrivals.born(key)) : [];
  const fields=[['position',this.positions,3],['ink',this.colours,4],['part',this.groups,1],['shade',this.shades,1],['profile',this.profiles,1],['born',this.owners,1],['traceBase',this.traceBases,1]];
  if(this.exits)fields.push(['exitData',this.exits,3]);
  if(fields.some(([name,values])=>geometry.getAttribute(name)&&geometry.getAttribute(name).array.length<values.length))geometry.dispose();
  for(const [name,values,size]of fields){
   let attribute=geometry.getAttribute(name);
   if(!attribute||attribute.array.length<values.length){attribute=new THREE.BufferAttribute(new Float32Array(Math.max(1024,Math.ceil(values.length*1.3/size))*size),size);attribute.setUsage(THREE.DynamicDrawUsage);geometry.setAttribute(name,attribute);}
   if (!values.length) continue;
   if (name==='born') {
    if (!arrivals) attribute.array.fill(-100,0,values.length);
    else for (let i=0;i<values.length;i++) attribute.array[i]=births[values[i]]??-100;
   } else attribute.array.set(values);
   // A small frame after a dense sweep only uploads its visible prefix.
   attribute.clearUpdateRanges();
   attribute.addUpdateRange(0,values.length);
   attribute.needsUpdate=true;
  }
  geometry.setDrawRange(0,this.positions.length/3);
 }
}
export const inkVertex=`${RESPONSE_GLSL}
attribute vec4 ink;attribute float part;attribute float shade;attribute float profile;attribute float born;attribute float traceBase;uniform float traceAnimate;varying vec4 vInk;varying float vProfile;varying float vShadow;uniform float inkOpacity;uniform float depth;uniform float shading;uniform float morph[10];uniform float solidLinks;uniform float clock;uniform float gathering;
${BAND_GLSL}
${INDICATOR_GLSL}
${ARRIVAL_GLSL}
${TURN_EXIT_GLSL}
varying float vExitEdge;
void main(){float solid=1.-morph[int(part)];
 // All three vertices of a surface triangle belong to the same part.
 if(solid<=0.||inkOpacity<=0.){vInk=vec4(0.);vProfile=2.;vShadow=0.;vExitEdge=1.;gl_Position=vec4(2.,2.,2.,1.);return;}
 float fresh=born> -50.?pow(max(0.,1.-max(0.,clock-born)/.62),2.)*gathering:0.;vInk=vec4(ink.rgb*mix(1.,shade,shading),ink.a*inkOpacity*solid*(part>1.5&&part<2.5?min(1.,solidLinks+fresh*.22)*connectionReveal(born,clock,gathering):1.));vProfile=profile;vShadow=shade<0.?1.:0.;vec3 p=position;if(traceBase>0.&&born> -50.&&traceAnimate>.5){float t=clamp((clock-born)/.26,0.,1.);float growth=1.-pow(1.-t,3.);float r=length(p.xy);float d=r-traceBase;p.xy*=max(.001,traceBase+min(d,2.)+max(0.,d-2.)*growth)/max(.001,r);}if(part>7.5&&part<8.5){float handStrength=indicatorActivity(p.x);p.y*=mix(.42,1.,handStrength);vInk.a*=mix(.36,1.,handStrength);vInk.rgb=mix(vInk.rgb,vec3(1.),.28*handStrength);vInk=highlightIndicator(vInk);p=bendIndicator(p,clock);}float popScale;vec2 leave=exitInk(p.xy,popScale);vInk.a*=leave.x;vExitEdge=leave.y;p.xy=bandPoint(p.xy);vInk.rgb+=responseLighting(p.xy);p.z*=depth;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`;
export const inkFragment=`uniform float bloomOnly;uniform float bloomCutoff;varying vec4 vInk;varying float vProfile;varying float vShadow;uniform float shading;varying float vExitEdge;void main(){float light=1.;if(abs(vProfile)<=1.001)light=.62+.46*sqrt(max(0.,1.-vProfile*vProfile))+.12*vProfile;vec3 ink=vInk.rgb*mix(1.,light,shading);float glow=bloomOnly>.5?smoothstep(bloomCutoff,bloomCutoff+.12,dot(ink*vInk.a,vec3(.2126,.7152,.0722))):1.;float feather=vShadow>.5?1.-smoothstep(.32,1.,abs(vProfile)):1.;gl_FragColor=vec4(ink,vInk.a*glow*feather*smoothstep(-.012,.012,vExitEdge));}`;
