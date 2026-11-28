// A gallery tile is one completed turn from every currently displayed phone.
// Phones may have different source-clock origins, so do not compare raw times.
export class CompletedComposition{
 constructor(){this.reset();}
 reset(){this.signature='';this.members=[];this.pending=new Map();}
 configure(members,enabled){
  const next=enabled?members.slice(0,5):[],signature=JSON.stringify(next);
  if(signature!==this.signature){this.pending.clear();this.members=next;this.signature=signature;}
 }
 add(drawing){
  if(!this.members.some(([id,epoch])=>id===drawing.source&&epoch===drawing.completed.epoch))return null;
  this.pending.set(drawing.source,drawing);
  if(!this.members.every(([id])=>this.pending.has(id)))return null;
  const layers=this.members.map(([id])=>this.pending.get(id)),period=layers[0].completed.period;
  const ends=layers.map(layer=>layer.completedAt),latest=Math.max(...ends);
  if(layers.some(layer=>layer.completed.period!==period)){this.pending.clear();return null;}
  // A paused/missing phone must not contribute a stale turn to a newer sheet.
  if(latest-Math.min(...ends)>=period){for(const layer of layers)if(latest-layer.completedAt>=period)this.pending.delete(layer.source);return null;}
  this.pending.clear();
  const summary={packets:0,up:0,down:0,domains:[],services:[],phoneCount:layers.length};
  for(const key of ['packets','up','down'])summary[key]=layers.reduce((sum,layer)=>sum+(layer.summary[key]||0),0);
  for(const key of ['domains','services'])summary[key]=[...new Set(layers.flatMap(layer=>layer.summary[key]||[]))].sort();
  return {layers,summary,completed:layers[0].completed,completedAt:latest,
   identity:JSON.stringify(layers.map(layer=>[layer.source,layer.completed.epoch,period,layer.completed.start]))};
 }
}
