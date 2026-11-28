import {bandPoint} from './radial-band.js';
import {CIRCLE_HISTORY_MS} from './circle-time.js';

export const TRACE_GROW_MS=260;
export const traceGrowth=(age,reduced=false)=>{if(reduced)return 1;const t=Math.max(0,Math.min(1,age/TRACE_GROW_MS));return 1-(1-t)**3;};
// Visual release only. A new measured peak can raise the envelope, but quiet
// samples cannot renew it. It reaches zero in finite time, leaving no idle ink.
export class TraceRelease {
 constructor(duration){this.duration=duration;this.reset();}
 reset(){this.peak=0;this.at=-Infinity;}
 sample(target,now){
  const t=Math.max(0,Math.min(1,(now-this.at)/this.duration));
  const falling=this.peak*(1-t)**2;
  if(target>0&&target>=falling){this.peak=target;this.at=now;return target;}
  return falling>.008?falling:0;
 }
}
// A remembered heading is not a fresh app selection. Also reject a conflicting
// receiver selection while the guarded heading is still catching up.
export const traceAppActive=(data,app,available,expected)=>Boolean(available&&app===expected&&
 ['active','held','waiting'].includes(data.state)&&data.capture_health?.capture_ready!==false&&data.reader_recovery?.state!=='recovering'&&
 (!data.selected||data.selected==='neutral'||data.selected===expected));
export const traceSourceFresh=(source,now)=>Number.isFinite(source?.sample_ms)&&source.sample_ms<=now&&now-source.sample_ms<=750;
// Display-only scale. Learn slowly from fresh samples; never rescale old ink.
export class TraceScale {
 constructor(){this.level=.65;this.at=null;}
 sample(raw,at){
  if(!(raw>0))return 0;
  const dt=this.at===null?0:Math.max(0,Math.min(1000,at-this.at));this.at=at;
  const target=Math.max(.65,raw*1.25);
  this.level+=(target-this.level)*(1-Math.exp(-dt/(target>this.level?3000:16000)));
  return Math.min(.94,Math.max(.025,raw/(raw+this.level)));
 }
}
export function activityGeometry(range={}){
 const outer=Math.min(425,Math.max(240,range.outer??380));
 const inner=Math.max(80,Math.min((range.inner??140)+6,outer-110)),depth=outer-inner;
 return {radius:inner+depth*.02,height:Math.min(42,depth*.16)};
}
// Source timestamps are retained separately. Each fresh sample is placed at
// the visible hand on its first paint, then remains fixed through later polls.
export class TraceInk {
 constructor(){this.reset();}
 reset(){this.epoch=null;this.points=new Map();}
 reveal(samples,hand,epoch,sourceTime=Infinity,now=performance.now()){
  if(this.epoch!==epoch){this.reset();this.epoch=epoch;}
  const out=[];
  for(const p of samples){
   if(p.t>sourceTime||(p.availableAt??p.t)>sourceTime)continue;
   const key=[p.service,p.kind,p.t].join('/');let fixed=this.points.get(key);
   if(!fixed){fixed={...p,sourceT:p.t,bornAt:now,t:hand,availableAt:hand};this.points.set(key,fixed);}
   out.push(fixed);
  }
  for(const [k,p]of this.points)if(p.t<hand-CIRCLE_HISTORY_MS)this.points.delete(k);
  return out;
 }
}
export function activityBars(samples,time,period,range){
 const {radius,height}=activityGeometry(range),turn=Math.floor(time/period)*period;
 // Leave a small gap around the wider strokes instead of welding sustained
 // activity into a solid ribbon, including on a two-minute revolution.
 const step=Math.max(40,Math.min(1600,period*7.2/(Math.PI*2*radius))),bins=new Map();
 for(const p of samples){
  if(!p.valid||p.t<turn||p.t>time||(p.availableAt??p.t)>time||!Number.isFinite(p.normalized))continue;
  if(p.normalized<=0&&!p.baseline)continue;
  const key=Math.floor((p.t-turn)/step);
  // First published mark in a slot is immutable, including a quiet baseline.
  if(!bins.has(key))bins.set(key,p);
 }
 return [...bins.values()].map(p=>({t:p.t,angle:(p.t-turn)/period*Math.PI*2-Math.PI/2,
  bornAt:p.bornAt,radius,height:2+height*Math.max(0,Math.min(1,p.normalized)),strength:p.normalized}));
}
export function drawActivityTrace(ctx,samples,options,colour){
 if(options.skipActivityTraces)return 0;
 const bars=activityBars(samples,options.time,options.period,options.trafficRange);
 if(!bars.length)return 0;
 const captured=ctx.sceneTraceBase!==undefined,oldKey=ctx.sceneKey,oldBase=ctx.sceneTraceBase;
 ctx.save();ctx.strokeStyle=colour;ctx.lineWidth=5.6;ctx.lineCap='round';ctx.globalAlpha=options.traceOpacity??1;ctx.setLineDash([]);
 if(!captured)ctx.beginPath();
 for(const b of bars){const c=Math.cos(b.angle),s=Math.sin(b.angle);
  const progress=Number.isFinite(options.traceNow)&&Number.isFinite(b.bornAt)?traceGrowth(options.traceNow-b.bornAt,options.reduced):1;
  const height=2+(b.height-2)*progress;
  const a=bandPoint({x:450+b.radius*c,y:450+b.radius*s},options.traceBand);
  const z=bandPoint({x:450+(b.radius+height)*c,y:450+(b.radius+height)*s},options.traceBand);
  if(captured){ctx.sceneKey='activity-trace/'+colour+'/'+b.t;ctx.sceneTraceBase=b.radius;ctx.beginPath();}
  ctx.moveTo(a.x,a.y);ctx.lineTo(z.x,z.y);
  if(captured)ctx.stroke();
 }
 if(!captured)ctx.stroke();
 if(captured){ctx.sceneKey=oldKey;ctx.sceneTraceBase=oldBase;}
 ctx.restore();return bars.length;
}
// The flat view repaints only these three small paths, not traffic or labels.
export function drawFlatActivityTraces(canvas,options,now,band,reduced=false,opacity=1){
 const ctx=canvas.getContext('2d');ctx.clearRect(0,0,900,900);
 if(!options)return;
 const view={...options,time:options.traceTime??options.time,traceNow:now,traceBand:band,reduced,traceOpacity:opacity,skipActivityTraces:false};
 drawActivityTrace(ctx,(options.visibleCallTraces||[]).filter(p=>p.kind==='audio').map(p=>({...p,baseline:true})),view,'#ffffff');
 drawActivityTrace(ctx,options.mapsPanTrace||[],view,'#fbbc04');
 drawActivityTrace(ctx,options.instagramScrollTrace||[],view,'#f72aa5');
}
