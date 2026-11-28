import {packetMarkAnchor,exchangeCurve} from './exchange-overlay.js';
import {bandPoint} from './radial-band.js';

export function captureCompositionLinks(drawing,links){
 const layers=drawing.layers||[drawing],byId=new Map(layers.map(layer=>[layer.source,layer]));
 return links.flatMap(link=>{
  const from=byId.get(link.from),to=byId.get(link.to);
  if(!from||!to||from.completed.epoch!==link.fromEpoch||to.completed.epoch!==link.toEpoch)return [];
  const a=packetMarkAnchor(from.points,link.fromPacket,from.completed.period),b=packetMarkAnchor(to.points,link.toPacket,to.completed.period);
  if(!a||!b)return [];
  return [{label:'Possible exchange',points:exchangeCurve(bandPoint(a,from.band),bandPoint(b,to.band)).map(p=>({x:p.x,y:p.y,z:p.z??4}))}];
 });
}
export function drawSavedLinks(ctx,links,project){
 ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
 for(const link of links||[]){
  const [a,c,b]=link.points.map(p=>project(p.x,p.y,p.z));
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.quadraticCurveTo(c.x,c.y,b.x,b.y);
  ctx.setLineDash([]);ctx.strokeStyle='#070d17';ctx.lineWidth=5;ctx.stroke();
  ctx.setLineDash([3,6]);ctx.strokeStyle='#8fe9ff';ctx.lineWidth=1.5;ctx.stroke();ctx.setLineDash([]);
  for(const p of [a,b]){ctx.beginPath();ctx.arc(p.x,p.y,7,0,Math.PI*2);ctx.strokeStyle='#a6efff';ctx.lineWidth=1.6;ctx.stroke();ctx.beginPath();ctx.arc(p.x,p.y,3,0,Math.PI*2);ctx.fillStyle='#effcff';ctx.fill();}
  const dx=b.x-c.x,dy=b.y-c.y,len=Math.hypot(dx,dy)||1;
  ctx.beginPath();ctx.moveTo(b.x-dx/len*9-dy/len*3,b.y-dy/len*9+dx/len*3);ctx.lineTo(b.x,b.y);ctx.lineTo(b.x-dx/len*9+dy/len*3,b.y-dy/len*9-dx/len*3);ctx.strokeStyle='#b6f2ff';ctx.lineWidth=1.5;ctx.stroke();
 }ctx.restore();
}
