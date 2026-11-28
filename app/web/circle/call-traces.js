import {AudioTrace,VideoTrace,ACTIVITY_DEFAULTS} from '../phone-activity-model.js';
import {WhatsAppCallTrace} from '../call-camera-change.js';
import {instagramCallPlotInput} from '../instagram-activity-model.js';
import {activityGeometry,drawActivityTrace} from './activity-trace.js';
import {CIRCLE_HISTORY_MS} from './circle-time.js';

// WhatsApp video shows a rise relative to recent traffic. White bars use one-second audio rates.
// Instagram uses its own meters. Each phone owns its filter history.
export class CallTraceHistory {
  constructor(){this.reset();}
  reset(){this.epoch=null;this.app=null;this.audio=new AudioTrace();this.video=new VideoTrace();this.callVideo=new WhatsAppCallTrace('video');this.callAudio=new WhatsAppCallTrace('audio');this.samples=new Map();}
  update(data,app,available,settings=ACTIVITY_DEFAULTS){
    if(!data?.stream_id||!Number.isFinite(data.now_ms))return;
    if(data.stream_id!==this.epoch){this.reset();this.epoch=data.stream_id;}
    const now=data.now_ms;
    if(app!==this.app){this.audio.reset();this.video.reset();this.callVideo.reset();this.callAudio.reset();this.app=app;}
    const supported=available&&['whatsapp','instagram'].includes(app);
    const input=app==='instagram'?instagramCallPlotInput(data,supported):data;
    for(const [kind,model]of [['audio',app==='whatsapp'?this.callAudio:this.audio],['video',app==='whatsapp'?this.callVideo:this.video]]){
      const result=model.update(input,supported,settings);
      for(const point of result.points){
        if(point.t<now-CIRCLE_HISTORY_MS)continue;
        const key=app+'/'+kind+'/'+point.t;
        this.samples.set(key,{...point,service:app,kind,availableAt:point.availableAt??point.t});
      }
      if(!supported||!result.current.valid){
        this.samples.set(app+'/'+kind+'/gap/'+now,{t:now,availableAt:now,valid:false,kind,service:app});
      }
    }
    for(const [key,point]of this.samples)if(point.t<now-CIRCLE_HISTORY_MS)this.samples.delete(key);
  }
  read(){return [...this.samples.values()].sort((a,b)=>a.t-b.t);}
}

export function callTraceSegments(points,time,period){
  const start=Math.floor(time/period)*period,result={audio:[],video:[]};
  for(const kind of ['audio','video']){
    let segment=[],last=null;
    const finish=()=>{if(segment.length>1)result[kind].push(segment);segment=[];};
    for(const point of points){
      if(point.kind!==kind||point.t<start||point.t>time||(point.availableAt??point.t)>time)continue;
      if(!point.valid||!Number.isFinite(point.normalized)){finish();last=null;continue;}
      if(last&&(point.breakBefore||point.service!==last.service||point.t-last.t>500))finish();
      segment.push(point);last=point;
    }
    finish();
  }
  return result;
}

export function callGeometry(range={}){
 const outer=Math.min(425,Math.max(240,range.outer??380));
 const base=Math.max(80,Math.min((range.inner??140)+6,outer-110));
 return {base,depth:outer-base,outer,mid:activityGeometry(range).radius,audioDepth:activityGeometry(range).height};
}

// Suppress marks overlapping observed call intervals for that service,
// including a burst that began just before the call was confirmed.
// Retained packets and unrelated apps remain available; no call is invented
// from a large transfer, and no indefinite tail follows a stale media reading.
export function callBurstMask(points,time,period){
 const segments=callTraceSegments(points,time,period),byService=new Map();
 for(const kind of ['audio','video'])for(const segment of segments[kind]){
  const app=segment[0].service,list=byService.get(app)||[];
  list.push([segment[0].t,Math.min(time,segment.at(-1).t+300)]);byService.set(app,list);
 }
 return burst=>(byService.get(burst.service)||[]).some(([start,end])=>burst.end>=start&&burst.start<=end);
}

export function drawCallTraces(ctx,{callTraces=[],time,period,trafficRange,skipActivityTraces=false}){
  const segments=callTraceSegments(callTraces,time,period);
  const {base,depth}=callGeometry(trafficRange);
  const turn=Math.floor(time/period)*period;
  ctx.save();ctx.lineWidth=1.8;ctx.lineCap='round';ctx.lineJoin='round';ctx.setLineDash([]);ctx.globalAlpha=.95;
  for(const [kind,ink]of [['video','#ff0000'],['audio','#ffffff']]){
    ctx.strokeStyle=ink;
    ctx.lineWidth=kind==='video'?4.8:2.8;
    if(kind==='audio'){drawActivityTrace(ctx,callTraces.filter(p=>p.kind==='audio').map(p=>({...p,baseline:true})),{time,period,trafficRange,skipActivityTraces},ink);continue;}
    for(const segment of segments[kind]){
      ctx.beginPath();
      segment.forEach((point,index)=>{
        const angle=(point.t-turn)/period*Math.PI*2-Math.PI/2;
        const strength=Math.max(0,Math.min(1,point.normalized));
        const radius=base+depth*strength;
        const x=450+radius*Math.cos(angle),y=450+radius*Math.sin(angle);
        if(index)ctx.lineTo(x,y);else ctx.moveTo(x,y);
      });
      ctx.stroke();
    }
  }
  ctx.restore();return {audio:segments.audio.length,video:segments.video.length};
}
