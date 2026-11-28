import {exitSeed,linkCut,packetCentre,packetPop,rawPacketSeed,remainingInk} from './turn-exit.js';
import {curveSourceKey} from './scene-arrivals.js';
import {drawAppIcon} from './app-icons.js';
import {flattenPath,cubicPoint} from './scene-geometry.js';
import {reserveLabel} from './label-spacing.js';
// Presentation only: source geometry, note anchors and byte scales remain fixed.
export function bandRadius(r,band){
 if(!band||r<.0001)return r;
 const {sourceInner:a,sourceOuter:b,inner:c,outer:d,margin=4}=band,s=(d-c)/(b-a),m=Math.max(.001,margin);
 if(r<a)return c-m*(1-Math.exp(-(a-r)*s/m));
 if(r>b)return d+m*(1-Math.exp(-(r-b)*s/m));
 return c+(r-a)*s;
}
export function bandPoint(p,band){if(!band||!p)return p;const x=p.x-450,y=p.y-450,r=Math.hypot(x,y),f=r?bandRadius(r,band)/r:1;return {...p,x:450+x*f,y:450+y*f};}
export function bandAnchor(a,band){
 if(!a||!band)return a;const p=bandPoint(a,band);
 if(Number.isFinite(a.sourceX)){const q=bandPoint({x:a.sourceX,y:a.sourceY},band);p.sourceX=q.x;p.sourceY=q.y;}
 if(Number.isFinite(a.radius))p.radius=bandRadius(a.radius,band);return p;
}
export function bandPhrases(phrases,band){return !band?phrases:phrases.map(p=>({...p,anchor:bandAnchor(p.anchor,band),notes:p.notes.map(n=>({...n,anchor:bandAnchor(n.anchor,band)}))}));}
export const BAND_GLSL=`uniform vec4 bandRange;uniform float bandEnabled;uniform float bandMargin;
vec2 bandPoint(vec2 p){float r=length(p);if(bandEnabled<.5||r<.0001)return p;
 float a=bandRange.x,b=bandRange.y,c=bandRange.z,d=bandRange.w,s=(d-c)/(b-a),m=max(.001,bandMargin),q=c+(r-a)*s;
 if(r<a)q=c-m*(1.-exp(-(a-r)*s/m));else if(r>b)q=d+m*(1.-exp(-(r-b)*s/m));return p*q/r;}`;
export const bandUniforms=()=>({bandRange:{value:[100,430,100,430]},bandEnabled:{value:0},bandMargin:{value:4}});
export function setBandUniforms(material,band){const u=material.uniforms;u.bandEnabled.value=band?1:0;if(band){u.bandRange.value=[band.sourceInner,band.sourceOuter,band.inner,band.outer];u.bandMargin.value=band.margin;}}

// Flat fallback remaps vector paths, but translates labels intact, keeping text
// readable. It shares the same radial function as the GPU renderer.
// Keep the sampled curve edges for the brief exit, including their lane remap.
const exitCurves=new WeakMap();
function curveEdges(p,band){
 const bandKey=band?[band.inner,band.outer,band.sourceInner,band.sourceOuter,band.margin].join('/'):'';
 const cached=exitCurves.get(p);
 if(cached?.bandKey===bandKey)return cached;
 const left=[],right=[];
 for(let i=0;i<=40;i++){
  const t=i/40,q=cubicPoint(p.curve,t),a=cubicPoint(p.curve,Math.max(0,t-.002)),b=cubicPoint(p.curve,Math.min(1,t+.002));
  const len=Math.hypot(b.x-a.x,b.y-a.y)||1,w=(p.widths[0]*(1-t)+p.widths[1]*t)/2;
  const dx=(b.y-a.y)/len*w,dy=(b.x-a.x)/len*w;
  left.push(bandPoint({x:q.x-dx,y:q.y+dy},band));right.push(bandPoint({x:q.x+dx,y:q.y-dy},band));
 }
 const edges={left,right,bandKey};exitCurves.set(p,edges);return edges;
}
function edgePoint(edge,i){
 const a=edge[Math.floor(i)],b=edge[Math.ceil(i)],f=i%1;
 return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f};
}
function paintRibbon(ctx,{left,right},start,end){
 const first=start*40,last=end*40,a=edgePoint(left,first);
 ctx.beginPath();ctx.moveTo(a.x,a.y);
 for(let i=Math.floor(first)+1;i<last;i++)ctx.lineTo(left[i].x,left[i].y);
 for(const p of [edgePoint(left,last),edgePoint(right,last)])ctx.lineTo(p.x,p.y);
 for(let i=Math.ceil(last)-1;i>first;i--)ctx.lineTo(right[i].x,right[i].y);
 const b=edgePoint(right,first);ctx.lineTo(b.x,b.y);ctx.closePath();ctx.fill();
}
const packetBatches=new WeakMap();
function popPacketBatch(ctx,op,band,progress){
 let buckets=packetBatches.get(op);
 if(!buckets){
  buckets=Array.from({length:8},()=>[]);
  for(const [a,b]of flattenPath(op.args[0])){
   const index=Math.round(7*rawPacketSeed((a.x+b.x)/2,(a.y+b.y)/2));buckets[index].push([a,b]);
  }
  packetBatches.set(op,buckets);
 }
 const width=ctx.lineWidth,alpha=ctx.globalAlpha;
 for(let i=0;i<8;i++){
  const pop=packetPop(progress,i/7);if(!buckets[i].length||pop.alpha<=0)continue;
  ctx.lineWidth=width*pop.scale;ctx.globalAlpha=alpha*pop.alpha;ctx.beginPath();
  for(const [a,b]of buckets[i]){
   const u=bandPoint(a,band),v=bandPoint(b,band),x=(u.x+v.x)/2,y=(u.y+v.y)/2;
   ctx.moveTo(x+(u.x-x)*pop.scale,y+(u.y-y)*pop.scale);ctx.lineTo(x+(v.x-x)*pop.scale,y+(v.y-y)*pop.scale);
  }
  ctx.stroke();
 }
}
export function drawBandCapture(ctx,capture,band,{labelScale=1,turnExit=0,reduced=false}={}){
 const state=s=>{for(const k of ['globalAlpha','lineWidth','lineCap','lineJoin','font','textAlign','textBaseline','lineDashOffset'])if(s[k]!==undefined)ctx[k]=s[k];
  for(const k of ['fillStyle','strokeStyle']){let ink=s[k];if(ink?.sceneGradient){const v=ink.sceneGradient,p=bandPoint({x:v.args[0],y:v.args[1]},band),q=bandPoint({x:v.args[2],y:v.args[3]},band);ink=ctx.createLinearGradient(p.x,p.y,q.x,q.y);for(const stop of v.stops)ink.addColorStop(...stop);}if(ink)ctx[k]=ink;}ctx.setLineDash(s.dash||[]);};
 ctx.save();ctx.clearRect(0,0,900,900);
 for(const op of capture.ops){
  if(turnExit>=1)break;
  if(op.type==='curve'){
   const p=op.point,cut=turnExit&&!reduced?linkCut(turnExit,exitSeed(curveSourceKey(p))):0;
   if(cut>=1||p.opacity<=0)continue;
   state({fillStyle:p.ink,globalAlpha:p.opacity*(reduced?remainingInk(turnExit):1)});
   const up=p.exchange?.from.direction==='up';
   paintRibbon(ctx,curveEdges(p,band),up?cut:0,up?1:1-cut);continue;
  }
  const stroke=op.type==='stroke'||op.type==='strokeRect';
  if(!['fill','stroke','fillRect','strokeRect'].includes(op.type))continue;
  state(op.state);
  if(turnExit&&!reduced&&op.key?.startsWith('packet-strokes/')){popPacketBatch(ctx,op,band,turnExit);continue;}
  const centre=turnExit&&!reduced?packetCentre(op):null;
  if(centre){
   const pop=packetPop(turnExit,exitSeed(op.key));if(pop.alpha<=0)continue;
   const q=bandPoint(centre,band);ctx.save();ctx.translate(q.x,q.y);ctx.scale(pop.scale,pop.scale);ctx.translate(-q.x,-q.y);ctx.globalAlpha*=pop.alpha;
  }else ctx.globalAlpha*=remainingInk(turnExit);
  const commands=['fillRect','strokeRect'].includes(op.type)?[['rect',...op.args]]:op.args[0];
  if(!band){
   ctx.beginPath();for(const [name,...args]of commands)ctx[name](...args);stroke?ctx.stroke():ctx.fill();
  }else for(const path of flattenPath(commands)){ctx.beginPath();path.forEach((p,i)=>{const q=bandPoint(p,band);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});stroke?ctx.stroke():ctx.fill();}
  if(centre)ctx.restore();
 }
 if(turnExit>=1){ctx.restore();return;}
 const occupied=[];
 for(const label of [...capture.labels].sort((a,b)=>Number(Boolean(b.box.stable))-Number(Boolean(a.box.stable))||(b.box.priority||0)-(a.box.priority||0)||Number(Boolean(b.box.persistent))-Number(Boolean(a.box.persistent)))){const b=label.box,f=label.frame??b,p=label.pivot??{x:f.x+f.width/2,y:f.y+f.height/2},q=bandPoint(p,band);
  const bounds={x:q.x+(b.x-p.x)*labelScale,y:q.y+(b.y-p.y)*labelScale,width:b.width*labelScale,height:b.height*labelScale};
  if(b.stable)occupied.push(bounds);else if(!reserveLabel(bounds,occupied))continue;
  ctx.save();ctx.translate(q.x,q.y);ctx.scale(labelScale,labelScale);ctx.translate(-p.x,-p.y);
  for(const op of label.ops){state(op.state);ctx.globalAlpha*=remainingInk(turnExit);if(op.type==='fill'||op.type==='stroke'){ctx.beginPath();for(const [name,...args]of op.args[0])ctx[name](...args);ctx[op.type]();}else if(op.type==='appIcon')drawAppIcon(ctx,...op.args);else ctx[op.type](...op.args);}ctx.restore();
 }ctx.restore();
}
