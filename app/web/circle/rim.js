import {bandRadius} from './radial-band.js';
import {SERVICE_STYLES,serviceInk} from './flow-lines.js';

const TAU=Math.PI*2;
export const INDICATOR_INK='#aeb4bc';
// The 3D scene owns its live hand/tint. Capturing an additional centre-based
// hand before the first beat creates a wide polygon as an annular lane enters.
// The 2D fallback still needs a rim, starting at the lane's source inner edge.
export function trafficRimOptions(options,band,depth){
 return {...options,rim:!depth&&options.rim,handInner:band?.sourceInner??0};
}
export function indicatorShape(options){
 const outer=Math.max(396,(options.trafficRange?.outer??380)+12)+4;
 const service=rimSpans(options.time,options.period,options.estimateSpans).at(-1)?.service||'unknown';
 const width=options.indicatorWidth??2.4;
 return {inner:options.handInner>0?Math.max(options.handInner,width*2):0,outer,width,service,
   angle:Math.PI/2-((options.handTime??options.time)%options.period)*TAU/options.period};
}
export function drawIndicator(ctx,shape){
 const {inner,outer,width,service}=shape;
 ctx.save();ctx.globalAlpha=service==='unknown'?.78:.9;ctx.lineWidth=width;ctx.lineCap='round';
 ctx.strokeStyle=INDICATOR_INK;
 ctx.beginPath();for(let i=0;i<=32;i++){const x=450+inner+(outer-inner)*i/32;i?ctx.lineTo(x,450):ctx.moveTo(x,450);}ctx.stroke();ctx.restore();
}
const position=(angle,radius)=>({x:450+Math.cos(angle)*radius,y:450+Math.sin(angle)*radius});

// Unknown intervals include missing history and expired app estimates. Never
// carry the last known app across a gap or recolour a whole turn retrospectively.
export function rimSpans(time,period,estimates=[]) {
  const start=Math.floor(time/period)*period, spans=[];
  let cursor=start;
  for(const span of estimates) {
    const from=Math.max(cursor,start,span.start), to=Math.min(time,span.end);
    if(to<=from)continue;
    if(from>cursor)spans.push({start:cursor,end:from,service:'unknown'});
    spans.push({start:from,end:to,service:SERVICE_STYLES[span.service]?span.service:'unknown'});
    cursor=to;
  }
  if(cursor<time)spans.push({start:cursor,end:time,service:'unknown'});
  return spans;
}

export function drawRim(ctx,{time,handTime=time,period,estimateSpans=[],sectorTint=.04,sectorOpacity=1,showRing=false,trafficRange=null,beatPulse=0,handInner=0,indicatorWidth=2.4,indicatorFraction=1,joinHighlight=0,showHand=true,band=null}) {
  const sourceRadius=Math.max(396,(trafficRange?.outer??380)+12);
  const radius=bandRadius(sourceRadius,band);
  const turn=Math.floor(time/period)*period;
  const angle=t=>(t-turn)*TAU/period-Math.PI/2;
  const spans=rimSpans(time,period,estimateSpans);
  ctx.save();
  const previousGroup=ctx.sceneGroup;ctx.sceneGroup=9;
  for(const span of sectorTint>0?spans:[]) {
    const a=angle(span.start), b=angle(span.end);
    const from=position(a,radius),to=position(b,radius);
    const ink=serviceInk(ctx,span.service,from.x,from.y,to.x,to.y);
    ctx.globalAlpha=sectorOpacity*sectorTint*(span.service==='unknown'?.4:1);
    ctx.fillStyle=ink;
    if(band&&handInner>0){
      // The flat canvas can draw the remapped circular boundaries directly.
      const inner=bandRadius(handInner,band);
      ctx.beginPath();ctx.arc(450,450,radius,a,b);ctx.arc(450,450,inner,b,a,true);ctx.closePath();ctx.fill();
    }else if(handInner>0){
      // Small annular panels survive the nonlinear lane remap. A centre fan
      // stretches across the other phones while a new band is shrinking in.
      const count=Math.max(1,Math.ceil((b-a)/.035));
      ctx.beginPath();
      for(let i=0;i<count;i++){
        const q=a+(b-a)*i/count,r=a+(b-a)*(i+1)/count;
        const vertices=[position(q,handInner),position(q,radius),position(r,radius),position(r,handInner)];
        vertices.forEach((p,j)=>j?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();
      }
      ctx.fill();
    }else{ctx.beginPath();ctx.moveTo(450,450);ctx.arc(450,450,radius,a,b);ctx.closePath();ctx.fill();}
  }
  ctx.sceneGroup=previousGroup;
  if(showRing){
    ctx.globalAlpha=1;ctx.lineWidth=1;ctx.strokeStyle='#34404c';
    ctx.beginPath();ctx.arc(450,450,radius,0,TAU);ctx.stroke();
    ctx.beginPath();
    for(let tick=0;tick<40;tick++) {
      const a=tick*TAU/40-Math.PI/2,start=position(a,radius),end=position(a,bandRadius(sourceRadius+(tick%10===0?12:5),band));
      ctx.moveTo(start.x,start.y);ctx.lineTo(end.x,end.y);
    }
    ctx.stroke();
    ctx.sceneGroup=9;
    for(const span of spans) {
      const a=angle(span.start),b=angle(span.end),from=position(a,radius),to=position(b,radius);
      ctx.strokeStyle=serviceInk(ctx,span.service,from.x,from.y,to.x,to.y);
      ctx.globalAlpha=sectorOpacity*(span.service==='unknown'?.45:1);ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(450,450,radius,a,b);ctx.stroke();
    }
  }
  ctx.sceneGroup=previousGroup;
  if(!showHand){ctx.restore();return;}
  const hand=angle(handTime),inner=handInner>0?Math.max(handInner,indicatorWidth*2):0,outer=sourceRadius+4;
  const from=position(hand,bandRadius(inner,band)),to=position(hand,bandRadius(outer,band));
  const service=spans.at(-1)?.service || 'unknown';
  const pulse=Math.max(0,Math.min(1,beatPulse));
  const fraction=Math.max(0,Math.min(1,indicatorFraction)),alpha=service==='unknown'?.62:.74;
  ctx.lineCap='round';ctx.strokeStyle=INDICATOR_INK;
  const stroke=(a,b,width,opacity)=>{ctx.globalAlpha=opacity;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();};
  if(fraction<1)stroke(from,to,indicatorWidth*.42,alpha*.36);
  if(fraction>0){
   const highlight=Math.max(0,Math.min(1,joinHighlight));
   ctx.strokeStyle=`rgb(${200+55*highlight},${205+50*highlight},${211+44*highlight})`;
   stroke(to,position(hand,bandRadius(outer-(outer-inner)*fraction,band)),indicatorWidth,Math.min(1,alpha+.10*pulse+highlight*.38));
  }
  ctx.restore();
}
