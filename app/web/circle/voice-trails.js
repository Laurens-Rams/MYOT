import {cueMetrics,evidenceLabelPoint} from './evidence-text.js';
import {SERVICE_STYLES} from './flow-lines.js';
import {isVoice} from './cue-labels.js';
import {cueTitle} from './cue-groups.js';
import {dialFont} from './turn-layout.js';
import {labelMetrics,drawLabelPlate} from './label-plate.js';
import {voiceWaveform} from './voice-waveform.js';
import {VOICE_NOTE_TIMEOUT_MS} from '../whatsapp-action-guard.js';
const recording='voice_note_recording_pulse',pause='voice_note_pause_pulse';
// Connect observed pulses, never extrapolate recording to a guessed ending.
export function voiceConnections(actions,time,period){
  const events=[...new Map(actions.flatMap(a=>a.members||[a]).filter(a=>
    [recording,pause].includes(a.kind)&&a.flow!=null&&a.time<=time).map(a=>[a.key,a])).values()].sort((a,b)=>a.time-b.time);
  const records=new Map(),last=new Map(),links=[],start=Math.floor(time/period)*period;
  for(const event of events){
    const flow=event.service+'/'+event.flow;
    const supported=records.get(flow+'/'+event.supportsPacket);
    const prior=event.kind===pause&&last.get(flow)?.kind===recording?supported:event.kind===recording?last.get(flow):null;
    if(prior?.kind===recording&&!(prior.interruptedAt<=event.time)&&event.time>prior.time&&event.time-prior.time<VOICE_NOTE_TIMEOUT_MS&&event.time>=start)
      links.push({from:prior,to:event,start:Math.max(start,prior.time),end:event.time});
    if(event.kind===recording)records.set(flow+'/'+event.packet,event);
    last.set(flow,event);
  }
  return links;
}

export const VOICE_PREVIEW_MS=VOICE_NOTE_TIMEOUT_MS;
// A live tail is a provisional preview, not evidence of a final duration.
// Fresh recording evidence renews the preview. Without it, stop growing after
// twelve seconds, retaining the drawn history without inventing a stop cue.
export function voiceSessions(actions,time,period){
  const events=[...new Map(actions.flatMap(a=>a.members||[a]).filter(a=>
    [recording,pause].includes(a.kind)&&a.flow!=null&&a.time<=time).map(a=>[a.key,a])).values()].sort((a,b)=>a.time-b.time);
  const sessions=[],current=new Map(),turn=Math.floor(time/period)*period;
  for(const event of events){
    const key=event.service+'/'+event.flow;
    let session=current.get(key);
    if(event.kind===recording){
      if(!session||session.stop||session.interrupted||Number.isFinite(session.interruptedAt)&&event.time>session.interruptedAt||event.time-session.last.time>=VOICE_NOTE_TIMEOUT_MS){
        session={first:event,last:event,records:new Map(),service:event.service,flow:event.flow};
        sessions.push(session);current.set(key,session);
      }
      if(Number.isSafeInteger(event.packet))session.records.set(event.packet,event);session.last=event;
      if(Number.isFinite(event.interruptedAt))session.interruptedAt=Math.min(session.interruptedAt??Infinity,event.interruptedAt);
    }else if(session&&!session.stop){
      const source=Number.isSafeInteger(event.supportsPacket)?session.records.get(event.supportsPacket):null;
      if(source&&event.time>source.time&&event.time-source.time<=VOICE_NOTE_TIMEOUT_MS)session.stop=event;
      else if(!source)session.interrupted=true;
    }
  }
  return sessions.flatMap(session=>{
    const interrupted=Number.isFinite(session.interruptedAt)&&session.interruptedAt<=time;
    const previewEnd=session.last.time+VOICE_PREVIEW_MS;
    const pending=!session.stop&&!interrupted&&!session.interrupted&&time<previewEnd;
    const end=interrupted?Math.max(session.first.time,Math.min(session.stop?.time??Infinity,session.interruptedAt)):session.stop?.time??(session.interrupted?session.last.time:Math.min(time,previewEnd));
    if(end<turn)return [];
    return [{...session,start:Math.max(turn,session.first.time),end,pending}];
  });
}

const point=(a,r)=>({x:450+Math.cos(a)*r,y:450+Math.sin(a)*r});
export const voiceRadius=range=>Math.max(255,Math.min(365,(range?.inner??140)+((range?.outer??380)-(range?.inner??140))*.72));

export function placeVoiceLabels(ctx,actions,layout,face,radians,range,sources=new Map()){
  const labels=[];ctx.font=dialFont(face,11);
  const rail=voiceRadius(range);
  for(const action of actions.filter(isVoice).sort((a,b)=>a.time-b.time)){
    const text=cueTitle(action),metrics=cueMetrics(ctx,text,action,5),a=radians(action.time);
    const target=sources.get(action.key)?.targets.find(p=>p.packet[3]==='up')||sources.get(action.key)?.targets[0];
    const near=target?Math.max(rail,Math.min(395,Math.hypot(target.x-450,target.y-450)-18)):rail;
    const candidates=[near,near-26,near+24,near-52,near+48].filter(r=>r>=230&&r<=405).map(r=>{
      const p=evidenceLabelPoint(action,point(a,r));
      return {x:p.x-metrics.width/2,y:p.y-metrics.height/2,...metrics,radius:r,angle:a};
    }).filter(b=>!(b.x<552&&b.x+b.width>348&&b.y<520&&b.y+b.height>380));
    const box=layout.label('voice/'+action.key,action.key,'voice',24,candidates);
    if(box)labels.push({...box,metrics,text,action});
  }
  return labels;
}

export function drawVoiceTrails(ctx,{evidenceActions=[],time,period,trafficRange},groups,radius,labels=[]){
  const sessions=voiceSessions(evidenceActions,time,period),turn=Math.floor(time/period)*period;
  const angle=t=>(t-turn)/period*Math.PI*2-Math.PI/2,owners=new Map(),segments=[];
  for(const label of labels)for(const member of label.action.members||[label.action])owners.set(member.key,label);
  for(const session of sessions){
    const from=owners.get(session.first.key),to=session.stop&&owners.get(session.stop.key);
    segments.push({...session,from,to,end:to?.action.time??session.end});
  }
  ctx.save();ctx.strokeStyle='#ffffff';ctx.lineWidth=2.4;ctx.lineCap='round';ctx.setLineDash([]);ctx.globalAlpha=.95;
  for(const segment of segments){
    ctx.globalAlpha=segment.pending?.85:.98;
    const rail=segment.from?.radius??segment.to?.radius??voiceRadius(trafficRange);
    const b=angle(segment.end);
    ctx.beginPath();
    for(const bar of voiceWaveform(segment,groups,period,rail)){
      const a=angle(bar.time),p=point(a,rail-bar.height/2),q=point(a,rail+bar.height/2);
      ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);
    }
    ctx.stroke();
    // Labels stay on the recognition angle. If a collision required a radial
    // slot, the short radial join still ends at the label, never at the rim.
    if(segment.to&&segment.to.radius!==rail){
      const p=point(b,rail),q=point(b,segment.to.radius);
      ctx.setLineDash([1,4]);ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.stroke();ctx.setLineDash([]);
    }
  }
  ctx.restore();return segments.length;
}

export function drawVoiceLeaders(ctx,labels,sources){
  ctx.save();ctx.lineWidth=.65;
  for(const label of labels){
    const evidence=sources.get(label.action.key);ctx.strokeStyle=SERVICE_STYLES[label.action.service].colour;
    ctx.setLineDash(evidence?.exact?[]:[3,3]);
    for(const p of evidence?.targets||[]){
      ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(label.x+label.width/2,label.y+label.height/2);ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawVoiceLabels(ctx,labels,face,motion=null,now=0,whiteLabels=false){
  ctx.save();ctx.font=dialFont(face,11);ctx.globalAlpha=1;ctx.setLineDash([]);
  for(const label of labels){
    ctx.globalAlpha=motion?.sample('voice/'+label.action.key,[],now).alpha??1;
    drawLabelPlate(ctx,label,label.text,label.metrics,whiteLabels?'#ffffff':SERVICE_STYLES[label.action.service].colour,SERVICE_STYLES[label.action.service].colour);
  }
  ctx.restore();return labels.map(b=>({x:b.x+b.width/2,y:b.y+b.height/2,radius:b.radius,angle:b.angle,half:b.width/2,halfHeight:b.height/2,action:b.action,voiceLabel:true}));
}
