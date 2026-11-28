import {mapsTrafficReadings} from '../maps-activity-model.js';
import {TraceScale,TraceRelease,traceAppActive,traceSourceFresh,activityBars,drawActivityTrace} from './activity-trace.js';
import {CIRCLE_HISTORY_MS,CIRCLE_TRACE_LIMIT} from './circle-time.js';

// Display the existing Maps traffic strength, even when sound is off. This is
// activity consistent with moving/loading a map, not observation of a swipe.
export class MapsPanHistory {
 constructor(){this.reset();}
 reset(){this.epoch=null;this.last=-Infinity;this.match=-Infinity;this.samples=[];this.scale=new TraceScale();this.release=new TraceRelease(450);this.current=null;}
 update(data,app,available){
  const now=data?.now_ms;
  if(!data?.stream_id||!Number.isFinite(now))return;
  if(data.stream_id!==this.epoch||now<this.last){this.reset();this.epoch=data.stream_id;}
  if(now===this.last)return;
  this.last=now;
  const activeApp=traceAppActive(data,app,available,'google_maps')&&traceSourceFresh(data.maps_activity,now);
  const r=mapsTrafficReadings(data,activeApp);
  const valid=r.maps_strength.available&&!r.maps_typing.on&&!r.maps_search.on&&!r.maps_voice.on;
  const matched=data.maps_activity?.matched_ms;
  const fresh=valid&&r.maps_strength.on&&Number.isFinite(matched)&&matched>this.match;
  const bytes=Math.max(0,data.maps_activity?.down_bytes_1s||0);
  const raw=fresh?(r.maps_strength.strength/100)*(.65+.35*Math.log2(1+bytes/65536)):0;
  if(Number.isFinite(matched)&&matched<=now)this.match=Math.max(this.match,matched);
  if(!activeApp||r.maps_typing.on||r.maps_search.on||r.maps_voice.on)this.release.reset();
  const normalized=this.release.sample(this.scale.sample(raw,now),now);
  this.current=fresh?{kind:'maps_pan',time:now}:null;
  if(normalized>0)this.samples.push({t:now,availableAt:now,service:'google_maps',kind:'pan',valid:true,normalized});
  while(this.samples.length&&(this.samples[0].t<now-CIRCLE_HISTORY_MS||this.samples.length>CIRCLE_TRACE_LIMIT))this.samples.shift();
 }
 read(){return this.samples.slice();}
 activity(){return this.current;}
}

export const mapsPanBars=activityBars;
export const drawMapsPanTrace=(ctx,options)=>drawActivityTrace(ctx,options.mapsPanTrace||[],options,'#fbbc04');
