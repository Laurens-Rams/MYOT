import {cueMetrics,evidenceLabelPoint} from './evidence-text.js';
import {cueTitle} from './cue-groups.js';
import {TurnLayout,dialFont} from './turn-layout.js';
import {cueColour,cueLabelInk} from './flow-lines.js';
import {actionPackets} from './actions.js';
import {labelMetrics,drawLabelPlate} from './label-plate.js';

export function drawActionMarks(ctx, actions, groups, radians, radius, focus, layout=new TurnLayout(), face='clean',linkedActions=new Set(),motion=null,now=0,sources=new Map(),whiteLabels=false) {
  if (!actions.length) return [];
  const point=(t,r)=>({x:450+Math.cos(radians(t))*r,y:450+Math.sin(radians(t))*r});
  const hits=[], boxes=[];
  // Reserve the middle for phone closeness. Place sends before lower-priority
  // readings so that a large download cannot displace a small message cue.
  const ranked=[...actions].sort((a,b)=>b.priority-a.priority || b.time-a.time);
  ctx.save();
  ctx.lineCap='round';ctx.textAlign='left';ctx.textBaseline='middle';
  ctx.font=dialFont(face,11);
  for (const action of ranked) {
    // Start a newly linked clue beside its curve. An already visible timing
    // label stays where it was first placed, even if packet details arrive late.
    if(linkedActions.has(action.key)&&!layout.labels.has('cue/'+action.key))continue;
    const opacity=motion?.sample('cue/'+action.key,[],now).alpha??1;
    ctx.globalAlpha=opacity;
    const evidence=sources.get(action.key);
    const ink=cueColour(action), marker=evidence?.targets[0]||point(action.time,137);
    if(!evidence?.targets.length){ctx.fillStyle=ink;ctx.fillRect(marker.x-1.5,marker.y-1.5,3,3);}
    hits.push({...marker,half:3,action});
    const text=cueTitle(action),metrics=cueMetrics(ctx,text,action,4);
    const reserved=metrics;
    const {width,height}=reserved;
    const candidates=[];
    for (const r of [120,156,187,225,270,315,360]) {
      const p=evidenceLabelPoint(action,point(action.time,r));
      const cx=p.x+(p.x<450?-1:1)*(6+metrics.width/2);
      const x=cx-width/2, y=p.y-height/2;
      if (x<523 && x+width>377 && y<497 && y+height>403) continue;
      candidates.push({x,y,width,height,attach:p.x<450?x+width:x});
    }
    const reservation=layout.label('cue/'+action.key,action.key,'cue',24,candidates);
    if (!reservation) continue;
    const box={...reservation,x:reservation.x+(reservation.width-metrics.width)/2,y:reservation.y+(reservation.height-metrics.height)/2,width:metrics.width,height:metrics.height};
    box.attach=marker.x<450?box.x+box.width:box.x;
    ctx.lineWidth=.8;ctx.strokeStyle=ink;ctx.setLineDash(evidence&&!evidence.exact?[3,3]:[]);
    for(const p of evidence?.targets.length?evidence.targets:[marker]){
      ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x<box.x?box.x:box.x+box.width,box.y+box.height/2);ctx.stroke();
    }
    ctx.setLineDash([]);
    boxes.push({...box,ink,text,metrics,action,opacity});
    hits.unshift({x:box.x+box.width/2,y:box.y+box.height/2,half:box.width/2,halfHeight:box.height/2,action});
  }
  // Paint all plates after their leaders, so a nearby clue cannot cross the text.
  for (const box of boxes) {
    const {x,y,width,ink,text,metrics,action}=box;
    ctx.globalAlpha=box.opacity;
    drawLabelPlate(ctx,box,text,metrics,whiteLabels?'#ffffff':ink,cueLabelInk(ctx,action,x,y,x+width,y),.8);
  }
  if (focus && !sources.size) {
    ctx.globalAlpha=1;
    ctx.strokeStyle=cueColour(focus);ctx.lineWidth=1.5;
    for (const packet of actionPackets(focus,groups)) {
      const p=point(packet[0],radius(groups.owners.get(packet)));
      ctx.beginPath();ctx.arc(p.x,p.y,7.5,0,Math.PI*2);ctx.stroke();
    }
  }
  ctx.restore();
  return hits;
}
