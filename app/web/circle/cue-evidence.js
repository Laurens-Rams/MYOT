import {actionPackets} from './actions.js';
import {cueColour} from './flow-lines.js';

export function cueEvidence(action,groups,time=Infinity){
  const exact=actionPackets(action,groups);
  const members=action.members||[action],referenced=members.some(a=>a.packetIds?.length);
  const candidates=referenced?exact:groups.bursts?.flatMap(b=>{
    if(b.service!==action.service)return [];
    const p=b.packets.find(p=>p[6]>0&&members.some(a=>Number.isFinite(a.until)&&
      p[0]>=(a.evidenceStart??a.time)&&p[0]<=Math.min(time,a.until)));
    return p?[p]:[];
  })||[];
  // Keep the first source on each burst, with both directions when available.
  // The complete evidence stays in inspection; three leaders avoid a fan of lines.
  const marked=new Set(members.flatMap(a=>(a.evidence?.marks||[]).map(m=>m.packet)));
  if(marked.size)return {exact:referenced,packets:exact.filter(p=>marked.has(p[1])).slice(0,5),total:exact.length};
  const perBurst=new Map();
  for(const p of candidates)if(groups.owners.has(p)&&!perBurst.has(groups.owners.get(p)))perBurst.set(groups.owners.get(p),p);
  const all=[...perBurst.values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const targets=[all.find(p=>p[3]==='up'),all.find(p=>p[3]==='down'),...all].filter(Boolean);
  return {exact:referenced,packets:[...new Set(targets)].slice(0,3),total:all.length};
}

export function cueSources(actions,groups,radians,radius,time,anchorTime=packet=>packet[0]){
  const result=new Map();
  for(const action of actions){
    const evidence=cueEvidence(action,groups,time);
    result.set(action.key,{...evidence,targets:evidence.packets.map(packet=>{
      const burst=groups.owners.get(packet),r=radius(burst),angle=radians(anchorTime(packet,burst));
      return {x:450+Math.cos(angle)*r,y:450+Math.sin(angle)*r,packet};
    })});
  }
  return result;
}

export function drawCueAnchors(ctx,actions,sources,showEvidence=false){
  const seen=new Set();ctx.save();ctx.lineWidth=1.2;
  for(const action of actions){
    const evidence=sources.get(action.key);if(!evidence)continue;
    ctx.strokeStyle=cueColour(action);
    ctx.setLineDash(evidence.exact?[]:[2,2]);
    for(const p of evidence.targets){
      const key=action.service+'/'+p.packet[1];if(seen.has(key))continue;seen.add(key);
      if(showEvidence){ctx.strokeStyle=p.packet[3]==='up'?'#ffffff':'#6596ff';ctx.lineWidth=evidence.exact?1.9:1.2;}
      ctx.beginPath();ctx.arc(p.x,p.y,showEvidence?7.6:evidence.exact?6.3:5.2,0,Math.PI*2);ctx.stroke();
      if(showEvidence&&evidence.exact){ctx.fillStyle=ctx.strokeStyle;ctx.beginPath();ctx.arc(p.x,p.y,2.7,0,Math.PI*2);ctx.fill();}
    }
  }
  ctx.restore();
}
