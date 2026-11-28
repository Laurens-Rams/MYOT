import {SERVICE_STYLES,serviceId,serviceLabelInk,serviceTextInk,flowKey} from './flow-lines.js';
import {labelMetrics} from './label-plate.js';

const amountFont='500 7px ui-monospace, SFMono-Regular, monospace';
const instrumentGap=6;
const instrumentFont='400 15px "Squared", monospace';
function instrumentMetrics(ctx,name,font){
  ctx.font=font;ctx.textAlign='left';ctx.textBaseline='middle';
  const m=ctx.measureText(name.toUpperCase()),left=m.actualBoundingBoxLeft??0;
  return {instrumentWidth:Math.max(1,left+(m.actualBoundingBoxRight??m.width)),instrumentBearing:left,instrumentFont:font};
}
export const appAmountBytes=n=>n>=1e9?(n/1e9).toFixed(2)+' GB':n>=1e6?(n/1e6).toFixed(2)+' MB':n>=1000?(n/1000).toFixed(1)+' kB':Math.round(n)+' B';

// One amount badge per named service in this revolution, including services
// already active before the turn. These are service totals, not a single flow
// or proof that the app is foreground. Do not count header-only packets.
export function appTrafficLabels(starts,groups,time,period){
  const turn=Math.floor(time/period)*period,totals=new Map(),seen=new Set();
  for(const burst of groups.bursts){
    if(!burst.service||burst.service==='unknown'||!SERVICE_STYLES[burst.service])continue;
    for(const p of burst.packets){
      if(p[0]<turn||p[0]>time||seen.has(p[1])||!['up','down'].includes(p[3])||!Number.isFinite(p[6])||!(p[6]>0))continue;
      seen.add(p[1]);
      let total=totals.get(burst.service);
      if(!total){total={service:burst.service,up:0,down:0,time:p[0],flows:new Set(),packets:[]};totals.set(burst.service,total);}
      total[p[3]]+=p[6];total.time=Math.min(total.time,p[0]);
      const flow=flowKey(p);if(flow!==null)total.flows.add(flow);
      if(total.packets.length<2)total.packets.push(p[1]);
    }
  }
  const replaced=new Set(),badges=[];
  for(const [service,total] of totals){
    const start=starts.find(a=>a.service===service);
    if(start)replaced.add(start.key);
    badges.push({key:'app-traffic/'+service+'/'+turn,kind:'app_traffic',label:SERVICE_STYLES[service].label,
      selectionEvidence:start?.selectionEvidence,service,time:start?.time??total.time,packetIds:total.packets,amounts:[['Received this revolution',total.down],['Sent this revolution',total.up]],
      traffic:{up:total.up,down:total.down,flows:total.flows.size},
      detail:`Observed payload across ${total.flows.size} service connections in this revolution. May include retransmitted payload; not a file size, transfer speed or foreground-app claim.`});
  }
  // Preserve subsequent app-change markers. The first badge for each app gains
  // the amount display; a traffic-derived badge fills in if no transition exists.
  return [...badges,...starts.filter(a=>!replaced.has(a.key))];
}

// A recognised primary-service transition, not a DNS request or confirmed tap.
// The retained pre-turn sample prevents a new badge on every revolution.
export function appStarts(samples,time,period){
  const start=Math.floor(time/period)*period,result=[];
  let previous=null,lastKnown=-Infinity,lastSample=-Infinity;
  for(const sample of samples){
    if(sample.time>time)break;
    if(sample.time-lastSample>1500)previous=null;
    lastSample=sample.time;
    const service=serviceId(sample.view?.primary);
    if(!service||service==='unknown'||!SERVICE_STYLES[service])continue;
    if((service!==previous||sample.time-lastKnown>6500)&&sample.time>=start)
      result.push({key:'app-start/'+service+'/'+sample.time,kind:'app_start',label:SERVICE_STYLES[service].label,
        selectionEvidence:sample.view?.selectionEvidence,service,time:sample.time,packetIds:[],amounts:[],detail:service==='vpn'?'Tunnel protocol observed. Apps inside the tunnel are unavailable.':'First recognised app estimate here. Background traffic can produce this estimate; the exact screen-opening time is unavailable.'});
    previous=service;lastKnown=sample.time;
  }
  return result;
}

export function placeAppStarts(ctx,starts,layout,radians,range,presentation=null,showEvidence=false){
  ctx.font='600 11px system-ui, sans-serif';ctx.textAlign='left';const badges=[];
  const rail=Math.min(433,Math.max(365,(range?.outer??380)+24));
  for(const original of starts){
    const action={...original,evidenceReason:showEvidence?original.selectionEvidence?.reason:null};
    if(presentation?.count>1){
      // Keep the paired change on its own lane and observed-time angle. The
      // existing band mapping moves the entire label intact; it never becomes
      // an outer-ring caption or acquires a new event time.
      const compactScale=1-Math.min(4,presentation.count-1)/4*.34;
      const appFont=`600 ${Math.round((action.service==='vpn'?17:11)/compactScale)}px system-ui, sans-serif`,font=`400 ${Math.round(13/compactScale)}px "Squared", monospace`;
      ctx.font=appFont;const metrics=labelMetrics(ctx,action.label,4);
      const text=action.instrument?instrumentMetrics(ctx,action.instrument.name,font):{instrumentWidth:0};
      const gap=action.instrument?instrumentGap/compactScale:0,width=metrics.width+gap+text.instrumentWidth+2,height=Math.max(metrics.height,16),a=radians(action.time);
      const inner=range?.inner??100,outer=range?.outer??380,middle=(inner+outer)/2;
      const anchor={x:450+Math.cos(a)*middle,y:450+Math.sin(a)*middle},candidates=[];
      const laneRadius=presentation.labelLaneRadius??middle,scale=presentation.labelScale??compactScale;
      const placedAngle=presentation.appLabelAngles?.[action.service],customAngle=Number.isFinite(placedAngle);
      const captionAngle=customAngle?placedAngle:a;
      const stagger=customAngle?0:((presentation.labelLaneIndex??0)%3-1)*34/Math.max(40,laneRadius);
      for(const da of [0,.12,-.12,.24,-.24,.4,-.4,.65,-.65,.9,-.9,1.15,-1.15])for(const radius of [middle,middle+24,middle-24]){
        const angle=captionAngle+stagger+da,px=Math.cos(angle)*laneRadius,py=Math.sin(angle)*laneRadius;
        // Alternating caption rows keep simultaneous changes on adjacent lanes
        // readable; anchors remain at their original event time.
        // The top of each lane already contains its distance and phone name.
        // Reserve that space at the final lane radius, including while joining.
        // The source stays at the observed time; only its caption sits beside it.
        if(px-width*scale/2<70&&px+width*scale/2>-70&&py-height*scale/2<-laneRadius+42&&py+height*scale/2>-laneRadius-24)continue;
        const x=450+Math.cos(angle)*radius-width/2,y=450+Math.sin(angle)*radius-height/2;
        candidates.push({x,y,width,height,anchor,instrumentLeft:false,metrics,appFont,...text,instrumentGap:gap});
      }
      const box=layout.label(action.key,action.key,'app-start',32,candidates.map(b=>action.evidenceReason?{...b,width:Math.max(b.width,action.evidenceReason.length*5+12),height:b.height+12}:b));
      if(box)badges.push({...box,metrics:box.metrics??metrics,action,priority:2});
      continue;
    }
    const appFont=action.service==='vpn'?'600 17px system-ui, sans-serif':'600 11px system-ui, sans-serif';
    ctx.font=appFont;
    const metrics=labelMetrics(ctx,action.label,4),a=radians(action.time),candidates=[];
    if(action.instrument){
      const text=instrumentMetrics(ctx,action.instrument.name,instrumentFont);
      ctx.font=amountFont;
      // Reserve the amount row before its first bytes arrive. Later totals
      // must not resize/recentre a caption that visitors have already seen.
      const width=Math.max(metrics.width+instrumentGap+text.instrumentWidth+2,ctx.measureText('↓ 999.99 MB  ↑ 999.99 MB').width+12);
      const height=Math.max(metrics.height,18)+14;
      const sourceRadius=Math.min(443,(range?.outer??380)+22);
      const captionRadius=Math.min(490,(range?.outer??380)+82);
      const anchor={x:450+Math.cos(a)*sourceRadius,y:450+Math.sin(a)*sourceRadius};
      // Place the app itself beside the accepted transition, not seconds later
      // around the timeline. Keep the name on the right everywhere, using an
      // inner radial slot near the right page edge instead of reversing it.
      const step=height+10;
      const radii=[captionRadius,captionRadius-20,captionRadius-40,sourceRadius,...[16,32,52,76,104,136,172,212,252].map(d=>sourceRadius-d)].filter(r=>r>=100);
      for(const shift of [0,-step,step,-step*2,step*2])for(const radius of radii){
        const px=450+Math.cos(a)*radius-Math.sin(a)*shift,py=450+Math.sin(a)*radius+Math.cos(a)*shift;
        const x=px-metrics.width/2,y=py-metrics.height/2;
        candidates.push({x,y,width,height,anchor,instrumentLeft:false,metrics,...text,instrumentGap});
      }
      const box=layout.label(action.key,action.key,'app-start',32,candidates.map(b=>action.evidenceReason?{...b,width:Math.max(b.width,action.evidenceReason.length*5+12),height:b.height+12}:b));
      if(box)badges.push({...box,metrics:box.metrics??metrics,action});
      continue;
    }
    if(action.traffic){
      ctx.font=amountFont;
      const width=Math.max(metrics.width,ctx.measureText('↓ 999.99 MB  ↑ 999.99 MB').width+12),height=metrics.height+18;
      const edge=range?.outer??380,track=Math.max(100,edge-Math.hypot(width/2,height/2)-10);
      const anchor={x:450+Math.cos(a)*(edge-8),y:450+Math.sin(a)*(edge-8)};
      for(const r of [track,track-30,track-60])for(const shift of [0,-26,26,-52,52,-78,78,-104,104]){
        const x=450+Math.cos(a)*r-Math.sin(a)*shift-width/2,y=450+Math.sin(a)*r+Math.cos(a)*shift-height/2;
        const inside=[x,x+width].every(px=>[y,y+height].every(py=>Math.hypot(px-450,py-450)<=edge-4));
        if(inside&&!(x<546&&x+width>354&&y<517&&y+height>383))candidates.push({x,y,width,height,anchor});
      }
      const box=layout.label(action.key,action.key,'app-start',32,candidates.map(b=>action.evidenceReason?{...b,width:Math.max(b.width,action.evidenceReason.length*5+12),height:b.height+12}:b));
      if(box)badges.push({...box,metrics,action,anchor:box.anchor});
      continue;
    }
    const anchor={x:450+Math.cos(a)*rail,y:450+Math.sin(a)*rail};
    for(const r of [rail,rail-24,rail-48])for(const shift of [0,-26,26,-52,52]){
      const x=450+Math.cos(a)*r-Math.sin(a)*shift-metrics.width/2;
      const y=450+Math.sin(a)*r+Math.cos(a)*shift-metrics.height/2;
      candidates.push({x:Math.max(3,Math.min(897-metrics.width,x)),y:Math.max(3,Math.min(897-metrics.height,y)),width:metrics.width,height:metrics.height});
    }
    const box=layout.label(action.key,action.key,'app-start',32,candidates.map(b=>action.evidenceReason?{...b,width:Math.max(b.width,action.evidenceReason.length*5+12),height:b.height+12}:b));
    if(box)badges.push({...box,metrics,action,anchor});
  }
  return badges;
}

export function drawAppStarts(ctx,badges,motion=null,now=0){
  ctx.save();ctx.font='600 11px system-ui, sans-serif';ctx.setLineDash([]);ctx.globalAlpha=1;
  for(const b of badges){
    ctx.globalAlpha=motion?.sample(b.action.key,[],now).alpha??1;
    const {service,label}=b.action;
    const titleWidth=b.action.traffic||b.action.instrument?b.metrics.width:b.width;
    const titleX=b.x;
    // Always reset text alignment here: the preceding
    // circle drawing may leave centre/right alignment on this shared context.
    ctx.textAlign='left';
    ctx.strokeStyle=SERVICE_STYLES[service].colour;ctx.lineWidth=.8;
    ctx.beginPath();ctx.moveTo(b.anchor.x,b.anchor.y);
    ctx.lineTo(Math.max(titleX,Math.min(titleX+titleWidth,b.anchor.x)),Math.max(b.y,Math.min(b.y+b.metrics.height,b.anchor.y)));ctx.stroke();
    ctx.beginSceneLabel?.({...b,priority:2,...(!b.appFont?{pivot:{x:titleX+titleWidth/2,y:b.y+b.metrics.height/2}}:{})});
    if(b.action.traffic||b.action.instrument){ctx.fillStyle='rgba(6,9,15,.62)';ctx.fillRect(b.x-2,b.y-2,b.width+4,(b.action.traffic?b.height:Math.max(b.metrics.height,18))+4);}
    ctx.fillStyle=serviceLabelInk(ctx,service,titleX,b.y,titleX+titleWidth,b.y);ctx.fillRect(titleX,b.y,titleWidth,b.metrics.height);
    ctx.font=b.appFont||(service==='vpn'?'600 17px system-ui, sans-serif':'600 11px system-ui, sans-serif');
    ctx.fillStyle=serviceTextInk(service);ctx.textAlign='left';ctx.textBaseline='alphabetic';
    ctx.fillText(label,titleX+b.metrics.textX,b.y+b.metrics.textY);
    if(b.action.instrument){
      ctx.font=b.instrumentFont||instrumentFont;ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillStyle='#fff';
      ctx.fillText(b.action.instrument.name.toUpperCase(),titleX+titleWidth+(b.instrumentGap??instrumentGap)+(b.instrumentBearing??0),b.y+b.metrics.height/2);
    }
    if(b.action.traffic){
      const y=b.y+Math.max(b.metrics.height,b.action.instrument?18:0)+10;ctx.font=amountFont;ctx.textAlign='left';ctx.textBaseline='alphabetic';
      ctx.fillStyle='#245cff';ctx.fillText('↓',b.x+4,y);
      ctx.fillStyle='#f0f2f5';ctx.fillText(appAmountBytes(b.action.traffic.down),b.x+16,y);
      const x=b.x+b.width/2+4;ctx.fillText('↑',x,y);ctx.fillText(appAmountBytes(b.action.traffic.up),x+12,y);
    }
    if(b.action.evidenceReason){ctx.font='400 9px ui-monospace, monospace';ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.fillStyle='#b8c5d5';ctx.fillText(b.action.evidenceReason,b.x+4,b.y+b.height-2);}
    ctx.endSceneLabel?.();
  }
  ctx.restore();return badges.map(b=>({x:b.x+b.width/2,y:b.y+b.height/2,half:b.width/2,action:b.action,appStart:true}));
}
