import {replayLabel} from './scene-capture.js';
import {reserveLabel} from './label-spacing.js';
import {sceneLabelPlacement} from './viewport-layout.js';

// Text has its own screen-resolution layer, independent of the adaptive GPU
// resolution. Repaint only when the labels, projection or viewport change.
export class SharpLabels{
 constructor(parent){this.canvas=document.createElement('canvas');this.canvas.dataset.circleLayer='sharpLabels';this.canvas.setAttribute('aria-hidden','true');parent.append(this.canvas);}
 draw(placements,project,{size,viewport,pageRect,phoneRect,scale,key,opacity=1}){
  this.canvas.style.opacity=String(opacity);
  if(opacity<=0||(!placements?.length&&!this.paintRects?.length))return;
  const dpr=Math.min(devicePixelRatio||1,2),pixels=Math.max(1,Math.round((pageRect?.width??size)*dpr)),height=Math.max(1,Math.round((pageRect?.height??size)*dpr)),stamp=[key,pixels,height,scale,size,viewport?.left,viewport?.top].join('/');
  if(pageRect)Object.assign(this.canvas.style,{left:(pageRect.left-phoneRect.left)+'px',top:(pageRect.top-phoneRect.top)+'px',width:pageRect.width+'px',height:pageRect.height+'px'});
  if(stamp===this.key)return;this.key=stamp;
  if(this.canvas.width!==pixels||this.canvas.height!==height){this.canvas.width=pixels;this.canvas.height=height;this.paintRects=[];}
  const ctx=this.canvas.getContext('2d');for(const r of this.paintRects||[])ctx.clearRect(r.x,r.y,r.width,r.height);this.paintRects=[];ctx.save();ctx.scale(size*dpr/900,size*dpr/900);ctx.translate(-(viewport?.left??0),-(viewport?.top??0));
  this.hits=[];const occupied=[];
  for(const {label} of [...(placements||[])].sort((a,b)=>Number(Boolean(b.label.box.stable))-Number(Boolean(a.label.box.stable))||(b.label.box.priority||0)-(a.label.box.priority||0)||Number(Boolean(b.label.box.persistent))-Number(Boolean(a.label.box.persistent)))){
   const b=label.box,p=sceneLabelPlacement(label,project,scale,8,viewport);
   const bounds={...p,width:b.width*p.scale,height:b.height*p.scale};
   // Main captions were admitted into fixed slots. Camera movement must not
   // toggle them off; secondary network labels yield to those slots instead.
   if(b.stable)occupied.push(bounds);else if(!reserveLabel(bounds,occupied))continue;
   const unit=size*dpr/900,pad=4,left=Math.floor((p.x-pad*scale-(viewport?.left??0))*unit)-1,top=Math.floor((p.y-pad*scale-(viewport?.top??0))*unit)-1;
   this.paintRects.push({x:left,y:top,width:Math.ceil((p.x+(b.width+pad)*scale-(viewport?.left??0))*unit)+1-left,height:Math.ceil((p.y+(b.height+pad)*scale-(viewport?.top??0))*unit)+1-top});
   this.hits.push({...p,width:b.width*scale,height:b.height*scale,sourceX:label.source?.x??b.x+b.width/2,sourceY:label.source?.y??b.y+b.height/2});
   ctx.save();ctx.translate(p.x,p.y);ctx.scale(p.scale,p.scale);ctx.translate(-b.x,-b.y);
   ctx.beginPath();ctx.rect(b.x-pad,b.y-pad,b.width+pad*2,b.height+pad*2);ctx.clip();replayLabel(ctx,label);ctx.restore();
  }
  ctx.restore();
 }
 pick(points,x,y){
  if(Number(this.canvas.style.opacity)<.1)return null;
  for(const b of (this.hits||[]).slice().reverse())if(x>=b.x-3&&x<=b.x+b.width+3&&y>=b.y-3&&y<=b.y+b.height+3){
   const point=points?.find(p=>p.half&&Math.abs(p.x-b.sourceX)<1&&Math.abs(p.y-b.sourceY)<1);
   if(point)return {point,distance:0};
  }
  return null;
 }
 dispose(){this.canvas.remove();}
}
