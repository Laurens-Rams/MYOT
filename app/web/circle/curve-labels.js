import {cueMetrics,evidenceLabelPoint} from './evidence-text.js';
import {cuePlacementOrder} from './message-priority.js';
import {cueTitle,cueCurveKey} from './cue-groups.js';
import {CUE_LABELS} from './cue-labels.js';
import {dialFont} from './turn-layout.js';
import {cueColour,cueLabelInk} from './flow-lines.js';
import {labelMetrics,drawLabelPlate} from './label-plate.js';

const words=Object.fromEntries(['typing','typing_pulse','text_send','send','send_candidate','receive','photo_like_send','media_upload','call','audio','video','call_answered','video_call_answered'].map(k=>[k,CUE_LABELS[k]]));
export const curveLabelKey=link=>'curve/'+link.from.id+'/'+link.to.id;
const onCurve=([a,b,c,d],t)=>{
  const u=1-t;
  return {x:u*u*u*a.x+3*u*u*t*b.x+3*u*t*t*c.x+t*t*t*d.x,
    y:u*u*u*a.y+3*u*u*t*b.y+3*u*t*t*c.y+t*t*t*d.y};
};

export function placeCurveLabels(ctx,points,layout,face,motion=null,now=0,grouped=false){
  ctx.font=dialFont(face,11);
  // Reserve enough space for a later, stronger clue on this same connection.
  // Wording and data-slot changes keep the label fixed; its leader follows
  // the same point on the connected curve as the endpoints ease outward.
  const metrics=Object.values(words).map(text=>labelMetrics(ctx,text));
  const width=Math.max(...metrics.map(m=>m.width)),height=Math.max(...metrics.map(m=>m.height));
  const labels=[],represented=new Set();
  for(const point of [...points].sort(cuePlacementOrder)){
    const {emphasis,exchange}=point;
    if(!emphasis)continue;
    const {action}=emphasis;
    const base=words[action.kind];
    if(!base)continue;
    if(grouped&&(represented.has(action.key)||layout.labels.has('cue/'+action.key)))continue;
    const word=cueTitle(action,base);
    const key=grouped?cueCurveKey(action):curveLabelKey(exchange),candidates=[],measured=cueMetrics(ctx,word,action,4);
    const reserved=grouped?measured:{width:Math.max(width,measured.width),height:Math.max(height,measured.height)};
    for(const t of [.5,.32,.68]){
      const anchor=onCurve(point.curve,t);
      const captionAnchor=evidenceLabelPoint(action,anchor),side=anchor.x<450?-1:1;
      for(const direction of [side,-side])for(const dy of [0,-25,25,-50,50]){
        const cx=captionAnchor.x+direction*(10+measured.width/2),cy=captionAnchor.y+dy;
        const x=cx-reserved.width/2,y=cy-reserved.height/2;
        if(x<546&&x+reserved.width>354&&y<517&&y+reserved.height>383)continue;
        candidates.push({x,y,width:reserved.width,height:reserved.height,anchor,anchorT:t});
      }
    }
    const box=layout.label(key,grouped?action.key:exchange.entry[1],'curve',24,candidates);
    if(!box)continue;
    const anchor=onCurve(point.curve,box.anchorT??.5);
    const x=box.x+(box.width-measured.width)/2,y=box.y+(box.height-measured.height)/2;
    const opacity=motion?.sample('caption/'+key+'/'+base,[],now).alpha??1;
    labels.push({...box,anchor,x,y,key,action,opacity,service:action.service,active:point.active,text:word,metrics:measured,
      attachX:anchor.x<x?x:x+measured.width,attachY:y+measured.height/2});
    represented.add(action.key);
  }
  return {labels,represented};
}

export function drawCurveLeaders(ctx,labels,sources=new Map()){
  ctx.save();ctx.lineWidth=.8;ctx.setLineDash([]);
  for(const label of labels){
    ctx.globalAlpha=label.opacity*(label.active?.75:.25);
    ctx.strokeStyle=cueColour(label.action);
    const evidence=sources.get(label.action.key);
    ctx.setLineDash(evidence&&!evidence.exact?[3,3]:[]);
    for(const p of evidence?.targets.length?evidence.targets:[label.anchor]){
      ctx.beginPath();ctx.moveTo(p.x,p.y);
      ctx.lineTo(p.x<label.x?label.x:label.x+label.metrics.width,label.attachY);ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawCurveLabels(ctx,labels,face,whiteLabels=false){
  const hits=[];
  ctx.save();ctx.font=dialFont(face,11);ctx.textAlign='left';ctx.textBaseline='middle';ctx.setLineDash([]);
  for(const label of labels){
    const {x,y,metrics,service,action}=label;
    ctx.globalAlpha=label.opacity*(label.active?1:.45);
    drawLabelPlate(ctx,label,label.text,metrics,whiteLabels?'#ffffff':cueColour(action),
      cueLabelInk(ctx,action,x,y,x+metrics.width,y));
    hits.push({x:x+metrics.width/2,y:y+metrics.height/2,half:metrics.width/2,halfHeight:metrics.height/2,action,curveLabel:true});
  }
  ctx.restore();return hits;
}
