import {evidenceBytes} from './evidence-text.js';

// A record is not a whole packet. Use its size only where the receiver retained
// a packet reference; older/unreferenced evidence falls back to actual payload.
export function packetEvidenceLabel(action,packet){
 let best=null;
 for(const a of action.members||[action]){
  const e=a.evidence||{};let marks=e.marks||[];
  if(!marks.length&&e.unit==='encrypted record'){
   const ids=e.packet_ids||[],sizes=e.sizes||[],voice=/voice/.test(a.kind);
   if(ids.length&&ids.length===sizes.length){
    marks=ids.map((id,i)=>({packet:id,bytes:sizes[i],direction:voice||i===0?'up':'down',unit:e.unit,step:i+1}));
   }else{
    const anchor=a.packet??a.rawEvidence?.packet??(a.packetIds?.length===1?a.packetIds[0]:null);
    const size=voice&&/pause/.test(a.kind)?sizes.at(-1):sizes[0];
    if(anchor!=null&&size)marks=[{packet:anchor,bytes:size,direction:'up',unit:e.unit}];
   }
  }
  const matching=marks.filter(m=>m.packet===packet[1]&&m.direction===packet[3]&&Number.isFinite(m.bytes)&&m.bytes>0);
  if(matching.length&&(!best||marks.length>best.score))best={matching,score:marks.length};
 }
 const arrow=packet[3]==='up'?'↑':'↓';
 if(!best)return {text:`${arrow} ${evidenceBytes(packet[6])}`,score:0,matched:false,unit:'packet payload'};
 const marks=best.matching.sort((a,b)=>(a.step||0)-(b.step||0)),unit=marks[0].unit;
 const values=marks.length>1&&marks.every(m=>m.unit===unit&&m.bytes<1024)?`${marks.map(m=>m.bytes).join('→')} B`:evidenceBytes(marks[0].bytes);
 const steps=marks.map(m=>m.step).filter(Number.isFinite),order=best.score>1&&steps.length?`${steps[0]}${steps.length>1?`–${steps.at(-1)}`:''}: `:'';
 const suffix=unit==='encrypted record'?' rec':unit==='payload group'?' group':unit==='new payload'&&marks[0].bytes!==packet[6]?' new':'';
 return {text:`${order}${arrow} ${values}${suffix}`,score:best.score,matched:true,unit};
}

export function drawPacketEvidence(ctx,actions,sources,layout){
 const hits=[],rows=new Map();ctx.save();ctx.font='400 8px ui-monospace, monospace';
 ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.globalAlpha=.95;
 for(const action of actions){
  const source=sources.get(action.key);
  for(const p of source?.targets||[]){
   const packet=p.packet,id=packet[1];if(!Number.isFinite(packet[6])||packet[6]<=0)continue;
   const label=packetEvidenceLabel(action,packet),previous=rows.get(id);
   if(!previous||label.score>previous.label.score)rows.set(id,{p,action,source,label});
  }
 }
 for(const {p,action,source,label} of [...rows.values()].sort((a,b)=>b.label.score-a.label.score)){
  const text=label.text,width=ctx.measureText(text).width+6,height=12,id=p.packet[1];
  const candidates=[8,23,-19,-34].flatMap(dy=>[1,-1].map(sign=>({x:p.x+(sign>0?8:-width-8),y:p.y+dy-6,width,height,actionKey:action.key})))
   .filter(b=>!(b.x<535&&b.x+b.width>365&&b.y<510&&b.y+b.height>390));
  const box=layout.label('evidence/'+action.key+'/'+id,id,'evidence',20,candidates);if(!box)continue;
  const color=p.packet[3]==='up'?'#ffffff':'#80a9ff';
  ctx.strokeStyle=color;ctx.lineWidth=.6;ctx.setLineDash(source.exact?[]:[2,2]);
  ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(box.x+(p.x<box.x?0:box.width),box.y+height/2);ctx.stroke();ctx.setLineDash([]);
  ctx.beginSceneLabel?.(box);ctx.fillStyle='rgba(6,9,15,.82)';ctx.fillRect(box.x,box.y,width,height);
  ctx.fillStyle=color;ctx.fillText(text,box.x+3,box.y+9);ctx.endSceneLabel?.();
  hits.push({x:box.x+width/2,y:box.y+height/2,half:width/2,halfHeight:height/2,action,evidenceLabel:true});
 }
 ctx.restore();return hits;
}
