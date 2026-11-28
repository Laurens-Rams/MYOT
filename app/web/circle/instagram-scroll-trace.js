import {instagramFeedControl} from '../instagram-activity-model.js';
import {TraceScale,TraceRelease,traceAppActive,traceSourceFresh,drawActivityTrace} from './activity-trace.js';
import {CIRCLE_HISTORY_MS,CIRCLE_TRACE_LIMIT} from './circle-time.js';

export class InstagramScrollHistory {
 constructor(){this.reset();}
 reset(){this.epoch=null;this.last=-Infinity;this.match=-Infinity;this.session=null;this.sessions=[];this.samples=[];this.scale=new TraceScale();this.release=new TraceRelease(1500);}
 update(data,app,available,memoryMs=2300){
  const now=data?.now_ms;if(!data?.stream_id||!Number.isFinite(now))return;
  if(data.stream_id!==this.epoch||now<this.last){this.reset();this.epoch=data.stream_id;}
  if(now===this.last)return;this.last=now;
  this.samples=this.samples.filter(p=>p.t>=now-CIRCLE_HISTORY_MS).slice(-CIRCLE_TRACE_LIMIT);
  this.sessions=this.sessions.filter(p=>p.time>=now-CIRCLE_HISTORY_MS).slice(-64);
  const matched=data.instagram_feed?.matched_ms;
  const activeApp=traceAppActive(data,app,available,'instagram')&&traceSourceFresh(data.instagram_feed,now);
  if(!activeApp){
   this.session=null;this.release.reset();
   if(Number.isFinite(matched)&&matched<=now)this.match=Math.max(this.match,matched);
   return;
  }
  const r=instagramFeedControl(data,true,'instagram');
  const fresh=r.available&&r.on&&Number.isFinite(matched)&&matched>this.match;
  if(fresh){
   if(!this.session||matched-this.match>memoryMs){this.session={key:'scroll/'+matched,time:now,until:now};this.sessions.push(this.session);}
   this.match=matched;
  }
  if(this.session){
   // Keep the caption through pauses, but stop painting once the short release
   // ends. Repeated source matches cannot restart the tail or create idle ink.
   const bytes=(data.bins||[]).filter(b=>b.t<=now&&b.t>now-1000).reduce((sum,b)=>sum+(b.bytes?.instagram?.[1]||0),0);
   const raw=fresh?(r.strength/100)*(.65+.35*Math.log2(1+bytes/65536)):0;
   const normalized=this.release.sample(this.scale.sample(raw,now),now);
   if(normalized>0)this.samples.push({t:now,availableAt:now,service:'instagram',kind:'scroll',valid:true,normalized});
  }
  this.samples=this.samples.filter(p=>p.t>=now-CIRCLE_HISTORY_MS).slice(-CIRCLE_TRACE_LIMIT);
  this.sessions=this.sessions.filter(p=>p.time>=now-CIRCLE_HISTORY_MS).slice(-64);
 }
 read(){return this.samples.slice();}
 captions(actions){return this.sessions.map(s=>{
  const source=actions.find(a=>a.service==='instagram'&&a.kind==='feed'&&a.time>=s.time-1000&&a.time<=s.time+1000);
  return {...source,...s,kind:'feed',service:'instagram',label:'Scrolling',packetIds:source?.packetIds||[],amounts:[],evidence:source?.evidence||[],scrollSession:true};
 });}
}
export const drawInstagramScrollTrace=(ctx,options)=>drawActivityTrace(ctx,options.instagramScrollTrace||[],options,'#f72aa5');
