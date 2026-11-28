import {EXHIBITION_PHONE_LIMIT} from '../exhibition-capacity.js';
import {performanceSettings} from './performance-model.js';
export const MAIN_BANDS_KEY='circle-main-bands.v1';
export function mainBandSettings(value={}){
 const s=performanceSettings(value);
 return {enabled:value.enabled!==false,laneInner:Math.min(s.laneInner,s.laneOuter-100),laneOuter:s.laneOuter,laneGap:s.laneGap,laneTransition:s.laneTransition,detail:s.detail,distanceReadable:s.distanceReadable};
}
export class AutomaticPhones{
 constructor(limit=EXHIBITION_PHONE_LIMIT){this.limit=limit;this.order=[];this.missing=new Map();}
 update(snapshot,now){
  if(snapshot?.state!=='connected')return this.order.slice();
  const departed=new Set([...(snapshot.departedIds||[]),...(snapshot.phones||[]).filter(p=>p.associated===false).map(p=>p.id)]);
  this.order=this.order.filter(id=>!departed.has(id));
  const active=[...new Set((snapshot.phones||[]).filter(p=>p.associated&&p.participating!==false&&typeof p.id==='string'&&p.id).map(p=>p.id))];
  for(const id of this.order){if(active.includes(id))this.missing.delete(id);else if(!this.missing.has(id))this.missing.set(id,now);}
  this.order=this.order.filter(id=>!this.missing.has(id)||now-this.missing.get(id)<4000);
  for(const id of active)if(!this.order.includes(id)&&this.order.length<this.limit){this.order.push(id);this.missing.delete(id);}
  for(const id of this.missing.keys())if(!this.order.includes(id))this.missing.delete(id);
  return this.order.slice();
 }
}

export const departureMotion=(now,start,reduced=false)=>{
 const t=reduced?1:Math.max(0,Math.min(1,(now-start)/720)),e=t*t*(3-2*t);
 return {opacity:1-e,scale:1-e*.04,drop:e*10,done:t===1};
};
