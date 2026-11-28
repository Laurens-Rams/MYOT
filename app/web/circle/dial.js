import {drawBurstMark} from './burst-surface.js';
import {blueBurstStrength,blueBurstColours} from './blue-burst-style.js';
import {drawLinkedInSites} from './linkedin-sites.js';
import {explainActions} from './evidence-text.js';
import {drawPacketEvidence} from './packet-evidence-labels.js';
import {domainLabelRadius} from './contact-settings.js';
export {domainLabelRadius};
import {scenePath} from './scene-capture.js';
import {ContactMemory,placeContactLabels,drawContactLabels} from './contact-labels.js';
import {interactionLabelPolicy,selectInteractionLabels} from './interaction-labels.js';
import {performanceDetail} from './performance-model.js';
import {TurnTrafficMarks} from './traffic-budget.js';
import {CONNECTION_WORDS,connectionCaptions,connectionTitle,drawConnectionIcon} from './network-captions.js';
import {curvePaintOrder,messageFocusOpacity,isMessagePoint} from './message-priority.js';
import {drawInstagramScrollTrace} from './instagram-scroll-trace.js';
import {drawCallTraces,callBurstMask} from './call-traces.js';
import {drawMapsPanTrace} from './maps-pan-trace.js';
import {slotEnds,slotOffset,scaledPayload,PAYLOAD_SLOT_FLOORS} from './burst-slots.js';
import {cueSources,drawCueAnchors} from './cue-evidence.js';
import {placeVoiceLabels,drawVoiceTrails,drawVoiceLeaders,drawVoiceLabels} from './voice-trails.js';
import {placeAppStarts,drawAppStarts} from './app-starts.js';
import {isAcknowledgement,isAcknowledgementBurst} from './traffic-filter.js';
import {cueCurveKey,labelSection} from './cue-groups.js';
import {drawRim} from './rim.js';
import {activityEmphasis,connectionWidth} from './activity-emphasis.js';
import {connectionVisible,burstActivityPeak} from './quiet-links.js';
import {curveLabelKey,placeCurveLabels,drawCurveLeaders,drawCurveLabels} from './curve-labels.js';
import {TurnLayout,dialFont} from './turn-layout.js';
import {drawActionMarks} from './action-marks.js';
import {angle, strength} from './model.js';
import {connectionSegments, serviceInk} from './flow-lines.js';

const TAU = 2 * Math.PI;
const trafficInk = {up: '#ffffff', down: '#245cff'};

export function observationText(event) {
  const names = event[10].map(([kind, name, outer]) => (kind === 'SNI' ? 'Server ' : 'Lookup ') + name + (outer ? ' (outer name)' : ''));
  return [...names, ...event[8].filter(flag => CONNECTION_WORDS[flag]).map(flag=>CONNECTION_WORDS[flag])].join(' · ');
}

function position(radians, radius) {
  return {x: 450 + Math.cos(radians) * radius, y: 450 + Math.sin(radians) * radius};
}


function drawLinks(ctx, events, selected, automatic, geometry, limit, hideAcknowledgements=false) {
  const counts = {whatsapp: 0, instagram: 0, google_maps: 0, unknown: 0};
  if (!automatic && !selected) return {total: 0, drawn: 0, named: 0, counts};
  const visible = automatic ? events : events.filter(event => event[2] != null && event[2] === selected[2]);
  const {segments, total} = connectionSegments(visible, limit, automatic);
  const paths = new Map();
  for (const [a, b] of segments) {
    if(hideAcknowledgements&&(isAcknowledgement(a)||isAcknowledgement(b)))continue;
    const hint = a[17]?.service;
    const service = hint && hint === b[17]?.service ? hint : 'unknown';
    const emphasis = selected ? (b[2] === selected[2] ? 1 : .14) : 1;
    const key = service + emphasis;
    if (!paths.has(key)) paths.set(key, {path: scenePath(ctx), service, emphasis});
    const path = paths.get(key).path;
    const start = geometry(a), end = geometry(b);
    path.moveTo(start.x, start.y);
    path.lineTo(end.x, end.y);
    counts[service]=(counts[service] || 0)+1;
  }
  for (const {path, service, emphasis} of paths.values()) {
    ctx.strokeStyle = serviceInk(ctx,service,245,450,655,450);
    ctx.globalAlpha = emphasis * (service === 'unknown' ? .56 : .91);
    ctx.lineWidth = service === 'unknown' ? 1.3 : 1.85;
    ctx.stroke(path);
  }
  ctx.globalAlpha = 1;
  return {total, drawn: segments.length, named: segments.length - counts.unknown, counts};
}

function drawTags(ctx, events, period, points,face,layout=new TurnLayout(),perSection=Infinity,showConnectionEvents=false) {
  // Preserve observed times and use the same connection symbols in replay.
  const occupied = new Set(),sections=Array(8).fill(0);
  ctx.font = dialFont(face,12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  function tag(event, text, radius,captionKey=null,flag=null) {
    if (!text) return;
    const p = position(angle(event[0], period), radius);
    if (text.length > 27) text = text.slice(0,12) + '…' + text.slice(-14);
    const key=captionKey||'name/'+text;
    const section=labelSection(event[0],period);
    if (occupied.has(key)||sections[section]>=perSection) return;
    const width=flag?10:ctx.measureText(text).width+8;
    const x=Math.max(4,Math.min(896-width,p.x-width/2));
    const box=layout.label(key,event[1],'replay',30,[{x,y:p.y-(flag?5:9),width,height:flag?10:18}]);
    if (!box) return;
    occupied.add(key);sections[section]++;
    if(flag)drawConnectionIcon(ctx,box,flag);
    else{ctx.beginSceneLabel?.(box);ctx.fillStyle='#06090f';ctx.fillRect(box.x,box.y,box.width,box.height);
      ctx.fillStyle='#ebeff5';ctx.fillText(text,box.x+box.width/2,box.y+9);ctx.endSceneLabel?.();}
    points.unshift({x:box.x+box.width/2,y:box.y+box.height/2,half:box.width/2,e:event});
  }
  ctx.font='500 10px system-ui, sans-serif';
  if(showConnectionEvents)for(const caption of connectionCaptions(events,events.at(-1)?.[0]??0,period))tag(caption.packet,connectionTitle(caption),178,caption.key,caption.flag);
  for (let index=0; index<events.length && occupied.size<30; index++) {
    const event=events[index];
    if (event[10].length) {
      const [kind, name] = event[10][0];
      tag(event, kind === 'SNI' ? name : 'Lookup ' + name, 373);
    }

  }
}

// A fixed range per app keeps its bursts comparable across turns.
// The bend saturates at four times that app's top slot; exact bytes remain inspectable.
function payloadSize(bytes,service,ceiling) {
  return Math.min(1, Math.log2(1 + scaledPayload(bytes,service,ceiling) / 256) / Math.log2(1025));
}

export const burstBlue=(bytes,metric,service,ceiling)=>blueBurstColours(bytes,metric,service,ceiling).body;
const markScale=markSize=>markSize===1?.8:markSize===2.2?1.2:1;

function burstBarStrength(burst,metric){
  // Total payload sets the radius; peak observed arrival in one second sets
  // the minimum along-track span. Observed duration can extend it further.
  const strength=metric==='count'?.25:Math.min(1,Math.log2(1+scaledPayload(burstActivityPeak(burst),burst.service,burst.scaleMultiplier)/256)/Math.log2(1025));
  return strength;
}
export const burstBarLength=(burst,metric,markSize)=>(5+29*burstBarStrength(burst,metric)**1.45)*markScale(markSize);
export function burstBarWidth(burst,metric,markSize){
  // Thickness reinforces the total-payload radius. Length retains the separate
  // peak-arrival measure, so a slow large transfer can still have a broad bar.
  const strength=blueBurstStrength(burst.payload,metric,burst.service,burst.scaleMultiplier);
  return (2+22*strength**2)*markScale(markSize);
}

export function burstMarkWidth(burst,metric,markSize) {
  // Lift small and medium outgoing dots while preserving the 14-unit ceiling.
  // The scale stays continuous; payload, radial positions and byte labels do not change.
  const strength=metric==='count'?.25:Math.min(1,Math.log2(1+scaledPayload(burst.payload,burst.service,burst.scaleMultiplier)/128)/Math.log2(513));
  return (3.2+10.8*strength**1.15)*markScale(markSize);
}

export function burstVisualScale(burst,options={}){
 const base=(burst.direction==='down'?options.blueBurstSize:options.whiteBurstSize)??1;
 const strength=payloadSize(burst.payload*4,burst.service,burst.scaleMultiplier);
 return base*(1+(options.strongBurstBoost??0)*strength**1.7);
}

function addTaperedCurve(path, curve, widths) {
  const left = [], right = [];
  for (let i = 0; i < curve.length; i++) {
    const p = curve[i], before = curve[Math.max(0,i-1)], after = curve[Math.min(3,i+1)];
    const dx = after.x - before.x, dy = after.y - before.y;
    const scale = (widths[0] + (widths[1]-widths[0])*i/3) / (2 * (Math.hypot(dx,dy) || 1));
    left.push({x:p.x-dy*scale,y:p.y+dx*scale});
    right.push({x:p.x+dy*scale,y:p.y-dx*scale});
  }
  const [a,b,c,d] = left, [e,f,g,h] = right;
  const cap=(before,after,width)=>{
    const dx=after.x-before.x,dy=after.y-before.y,length=Math.hypot(dx,dy)||1;
    return {x:dx/length*width*2/3,y:dy/length*width*2/3};
  };
  const head=cap(curve[0],curve[1],widths[0]);
  const tail=cap(curve[2],curve[3],widths[1]);
  path.moveTo(a.x,a.y);
  path.bezierCurveTo(b.x,b.y,c.x,c.y,d.x,d.y);
  // Rounded half-caps share the endpoint tangent and grow with its own width.
  path.bezierCurveTo(d.x+tail.x,d.y+tail.y,h.x+tail.x,h.y+tail.y,h.x,h.y);
  path.bezierCurveTo(g.x,g.y,f.x,f.y,e.x,e.y);
  path.bezierCurveTo(e.x-head.x,e.y-head.y,a.x-head.x,a.y-head.y,a.x,a.y);
  path.closePath();
}

export function burstRadius(direction,lane,reach=1,range=null) {
  if(range){
    const inner=range.inner,span=range.outer-inner;
    // Bring the white baseline inward without covering the widest blue marks.
    const whiteStart=inner+span*.6+18;
    return direction==='up'?whiteStart+(range.outer-whiteStart)*lane/4:inner+span*.6*lane/7;
  }
  const amount=Math.max(0,Math.min(1,reach));
  const blueStart=168+22*amount,blueStep=13.5+2.5*amount;
  const whiteStart=blueStart+7*blueStep+18,whiteEnd=340+40*amount;
  return direction==='up'?whiteStart+(whiteEnd-whiteStart)*lane/4:blueStart+lane*blueStep;
}

export function burstSlotRadius(direction,{level,position},reach=1,range=null,whiteInward=false){
  const steps=PAYLOAD_SLOT_FLOORS.length-1;
  if(direction==='up'&&whiteInward){
    const start=burstRadius('up',4,reach,range);
    const end=burstRadius('down',7,reach,range)+6;
    const step=(start-end)/steps;
    return start-level*step-slotOffset(level,position)*Math.min(4,step*.12);
  }
  const inner=burstRadius(direction,0,reach,range);
  const outer=burstRadius(direction,direction==='up'?4:7,reach,range);
  const step=(outer-inner)/steps;
  return inner+level*step+slotOffset(level,position)*Math.min(4,step*.12);
}

function renderBursts(ctx, groups, options) {
  const {time, period, selected, markSize, metric, limit} = options;
  const turn = Math.floor(time / period) * period;
  const radians = t => (t - turn) * TAU / period - Math.PI / 2;
  const layout=options.layout || new TurnLayout();
  const occupied=slotEnds();
  const radii = new Map();
  for (const b of groups.bursts) {
    const slot=layout.slot(b,occupied,Math.max(200,period*.009));
    const target=burstSlotRadius(b.direction,slot,options.trafficReach ?? 1,options.trafficRange,options.whiteInward);
    // Start at the measured level. Only a payload change moves an existing mark;
    // it settles exactly into its slot on the same easing as arrival/size changes.
    const shown=options.motion?.sample('radius/'+b.id,[target],options.frameNow,[target]);
    radii.set(b,shown?.values[0]??target);
  }
  const radius = b => {
    if(!radii.has(b))radii.set(b,burstSlotRadius(b.direction,layout.slot(b,occupied,Math.max(200,period*.009)),options.trafficReach??1,options.trafficRange,options.whiteInward));
    return radii.get(b);
  };
  const allActions=explainActions(options.actions || [],groups,options.showEvidence,options.performance),policy=interactionLabelPolicy(options.performance);
  const actions=selectInteractionLabels(allActions,options.performance,period,layout);
  const emphasis=activityEmphasis(groups,options.evidenceActions||allActions,time);
  const sources=cueSources(actions,groups,radians,radius,time);
  const sourcePackets=[];
  if(options.liveTrafficBudget){
    if(selected)sourcePackets.push(selected);
    for(const source of sources.values())if(source.exact)sourcePackets.push(...source.packets);
  }
  const detail=performanceDetail(groups,emphasis,options.performance,{period,sourcePackets});
  const visibleLinks=groups.links.filter(link=>(options.showQuietConnections&&link.exit[6]>0&&link.entry[6]>0)||connectionVisible(link,emphasis.get(link),selected));
  const visibleSet=new Set(visibleLinks),hiddenQuiet=groups.links.length-visibleLinks.length;
  const grouped=Array.isArray(options.cueGroups);
  const cueMatches=grouped?actions.map(action=>({action,matches:new Map([...activityEmphasis(groups,action.members,time)].filter(([link])=>visibleSet.has(link)))})):null;
  const curveLabelsPresent=new Set(grouped?cueMatches.filter(c=>c.matches.size).map(c=>cueCurveKey(c.action)):[...emphasis.keys()].filter(l=>visibleSet.has(l)).map(curveLabelKey));
  const hiddenAcks=new Set(options.hideAcknowledgements?groups.bursts.filter(isAcknowledgementBurst):[]);
  const insideCall=callBurstMask(options.callTraces||[],time,period);
  const hiddenCalls=new Set(groups.bursts.filter(insideCall));
  const cues=new Set(actions.map(a=>a.key));
  const memory=options.contactMemory||(layout.contactMemory??=new ContactMemory());
  const contactRows=options.showOtherContacts?(options.contactRows||memory.update(groups,options.contactSamples,options.routerEvidence,time,period,{...options.contactSettings,epoch:options.contactEpoch||'preview',analytics:options.showAnalyticsContacts!==false,local:options.showLocalDetails!==false})):[];
  placeContactLabels(ctx,contactRows,layout,options.trafficRange,memory,options.contactSettings);
  for (const [key,box] of layout.labels) {
    if (box.group==='cue'||box.group==='voice') {
      if (!cues.has(box.owner)) layout.labels.delete(key);
    } else if(box.group==='evidence') {
      if(!options.showEvidence||!cues.has(box.actionKey))layout.labels.delete(key);
    } else if(box.group==='app-start') {
      if(!(options.appStarts||[]).some(a=>a.key===key))layout.labels.delete(key);
    } else if(box.group==='privacy') {
      if(!options.showOtherContacts)layout.labels.delete(key);
    } else if(box.group==='curve') {
      if(!curveLabelsPresent.has(key)){
        layout.labels.delete(key);
        // Traffic may be regrouped/reduced after the cue was placed. Keep its
        // existing caption slot and use the ordinary evidence leader instead.
        if(grouped&&cues.has(box.owner))layout.labels.set('cue/'+box.owner,{...box,group:'cue'});
      }
    } else if(box.group==='music') {
      // Phrase markers have their own source history, not a packet owner.
      // They live with this TurnLayout and clear on the next revolution.
      continue;
    } else {
      const owner=groups.owners.get(groups.packetIds.get(box.owner));
      if (!owner || hiddenAcks.has(owner) || ((!policy.domains||options.showOtherContacts!==undefined)&&key.startsWith('server/')) || (key.startsWith('server/') && (owner.id!==box.owner || key!=='server/'+owner.server)))
        layout.labels.delete(key);
    }
  }
  const focus=allActions.reduce((best,a)=>a.priority>=2 && time-(a.lastTime??a.time)<=3500 &&
    (!best || a.priority>=best.priority) ? a : best,null);
  const appBadges=placeAppStarts(ctx,options.appStarts||[],layout,radians,options.trafficRange,options.performance);
  const voiceLabels=placeVoiceLabels(ctx,actions,layout,options.face,radians,options.trafficRange,sources);

  const points = [];
  const counts = {whatsapp: 0, instagram: 0, google_maps: 0, unknown: 0};
  const drawableBursts=options.liveTrafficBudget&&(hiddenAcks.size||hiddenCalls.size)
    ?groups.bursts.filter(b=>!hiddenAcks.has(b)&&!hiddenCalls.has(b)):groups.bursts;
  // Explicit display-filter changes may clear the ink; traffic volume, cue
  // expiry and adaptive quality must not. TurnLayout itself resets each turn.
  const inkKey=String(!!options.hideAcknowledgements);
  if(layout.trafficInkKey!==inkKey){layout.trafficInkKey=inkKey;layout.trafficMarks=new TurnTrafficMarks();}
  const retained=options.liveTrafficBudget?layout.trafficMarks:null;
  const marksToDraw=retained?retained.update(drawableBursts,visibleLinks.filter(l=>!hiddenCalls.has(l.from)&&!hiddenCalls.has(l.to)),{
    time,phones:options.performance?.count,period,detail,emphasis,selected}):{bursts:groups.bursts,links:visibleLinks};
  const linkCount=Math.min(marksToDraw.links.length,limit);
  const curvePoints = [];
  let drawn = 0;
  for (let i = 0; i < linkCount; i++) {
    const link = marksToDraw.links[i];
    const service = link.to.service;
    const active = !selected || link.to.flow === selected[2];
    const exitAngle = radians(link.exit[0]), entryAngle = radians(link.entry[0]);
    const from = position(exitAngle, radius(link.from)), to = position(entryAngle, radius(link.to));
    // The along-track mark covers the burst's actual packet times, so each
    // direction change can attach at its observed time again.
    const midAngle = (exitAngle + entryAngle) / 2;
    const tx = -Math.sin(midAngle), ty = Math.cos(midAngle);
    const dx = to.x - from.x, dy = to.y - from.y;
    const startBend = 5 + 160 * payloadSize(link.fromAtTurn,service,link.from.scaleMultiplier) ** 1.4, endBend = 5 + 160 * payloadSize(link.toAtTurn,service,link.to.scaleMultiplier) ** 1.4;
    const c1 = {x:from.x + dx * .25 + tx * startBend, y:from.y + dy * .25 + ty * startBend};
    const c2 = {x:to.x - dx * .25 + tx * endBend, y:to.y - dy * .25 + ty * endBend};
    const curve = [from,c1,c2,to];
    const accent=emphasis.get(link);
    const target = [link.from,link.to].map(b=>connectionWidth(b.payload,accent,service,b.scaleMultiplier,
      b.direction==='down'&&service==='instagram'?burstActivityPeak(b):null));
    const appearance=options.motion?.sample(curveLabelKey(link),target,options.frameNow);
    const fadeTarget=retained?retained.linkAlpha(link):(detail?.link(link)??1),fade=options.motion?.sample('performance/link/'+link.from.id+'/'+link.to.id,[fadeTarget],options.frameNow,[fadeTarget]);
    const noteSource=detail&&(retained?(retained.important(link.from)||retained.important(link.to)):(detail.important(link.from)||detail.important(link.to)));
    const widths=(appearance?.values||target).map(v=>v*(noteSource?detail.sourceScale:(detail?.linkScale??1))),alpha=(appearance?.alpha??1)*(fade?.values[0]??fadeTarget);
    curvePoints.push({curve,widths,alpha,service,active,emphasis:accent,layer:layout.layer(link.entry[1]),exchange:link,burst:link.to});
    counts[service]=(counts[service] || 0)+1;
    drawn++;
  }
  // Referenced Instagram messages stay above other Instagram transfers.
  // Within each layer, retain the established order and all measured geometry.
  curvePoints.sort(curvePaintOrder);
  const effectTime=time+(options.motion?Math.max(0,(options.frameNow??0)-(options.revealedAt??options.frameNow??0)):0);
  const messagePoints=curvePoints.filter(p=>isMessagePoint(p)&&effectTime-p.emphasis.action.time>=0&&effectTime-p.emphasis.action.time<1000);
  const burstCount=Math.min(marksToDraw.bursts.length,limit);
  for (let i = 0; i < burstCount; i++) {
    const b = marksToDraw.bursts[i], r = radius(b);
    if(options.hideAcknowledgements&&isAcknowledgementBurst(b))continue;
    if(!retained&&(hiddenAcks.has(b)||hiddenCalls.has(b)))continue;
    const start = radians(b.start), end = radians(b.end);
    const incoming=b.direction==='down';
    // Strong arrivals occupy more of the track; a sustained burst also grows
    // through its observed duration. There is no extra perpendicular stub.
    const minimumLength=incoming?burstBarLength(b,metric,markSize):8;
    const visibleStart = Math.max(-Math.PI / 2, Math.min(start, 1.5 * Math.PI - minimumLength / r));
    const visibleEnd = Math.min(1.5 * Math.PI, Math.max(end, visibleStart + minimumLength / r));
    const target=(incoming?burstBarWidth(b,metric,markSize):burstMarkWidth(b,metric,markSize))*burstVisualScale(b,options);
    const appearance=options.motion?.sample('burst/'+b.id,[target,visibleEnd],options.frameNow,[target*.85,visibleStart]);
    const fadeTarget=retained?retained.burstAlpha(b):(detail?.burst(b)??1),fade=options.motion?.sample('performance/burst/'+b.id,[fadeTarget],options.frameNow,[fadeTarget]);
    const width=appearance?.values[0]??target,alpha=(appearance?.alpha??1)*(fade?.values[0]??fadeTarget);
    const blue=incoming?blueBurstColours(b.payload,metric,b.service,b.scaleMultiplier):null;
    const ink = incoming?blue.body:trafficInk.up;
    const active = !selected || b.flow === selected[2];
    points.push({burst:b,ink,tipInk:blue?.tip,active,alpha,summary:detail?.summary(b),arc:{radius:r,start:visibleStart,end:appearance?.values[1]??visibleEnd,width}});
  }
  // Within a direction, earlier marks stay above later ones. Blue is the back
  // layer; connections cross above it, with white endpoints and captions on top.
  function paintDirection(direction){
    ctx.lineCap='round';
    for (let i=points.length-1;i>=0;i--) {
      const {burst,ink,tipInk,active,alpha,summary,arc:{radius:r,start,end,width:originalWidth}}=points[i];
      if(burst.direction!==direction)continue;
      if(alpha<=.001)continue;
      const important=retained?retained.important(burst):detail?.important(burst),width=originalWidth*(important?(detail?.sourceScale??1):(detail?.markScale??1));
      // Grouped background uses a real representative, not a long invented
      // dotted arc covering all the gaps between its separate bursts.
      const first=start,last=end;
      ctx.sceneKey='burst/'+burst.id;
      const dash=direction==='up'?[.1,Math.max(width*1.8,important?0:r*(last-first)/(detail?.maxBackgroundDots??Infinity))]:[];
      drawBurstMark(ctx,{radius:r,start:first,end:last,width,ink,tipInk,alpha,active,dash});
    }
    ctx.sceneKey=null;ctx.globalAlpha=1;ctx.setLineDash([]);ctx.lineCap='butt';
  }
  ctx.sceneDepth=0;
  paintDirection('down');
  ctx.sceneDepth=2;
  ctx.strokeStyle = '#06090f';ctx.lineWidth = 1.4;
  for (const point of curvePoints) {
    if(point.alpha<=.001)continue;
    const localOpacity=messageFocusOpacity(point,messagePoints,Number.isFinite(effectTime)?effectTime:time);
    point.messageOpacity=localOpacity;
    const first=point.curve[0], last=point.curve[3];
    const [outer,inner]=point.exchange.from.direction==='up' ? [first,last] : [last,first];
    const ink=serviceInk(ctx,point.service,outer.x,outer.y,inner.x,inner.y);
    const opacity=point.alpha*localOpacity*(point.active?1:.16);
    if(ctx.sceneRaster!==false){
      ctx.sceneSuspend=true;
      const path=scenePath(ctx);
      addTaperedCurve(path,point.curve,point.widths);
      ctx.globalAlpha=point.alpha*localOpacity*(point.active?1:.18);ctx.stroke(path);
      ctx.globalAlpha=opacity;ctx.fillStyle=ink;ctx.fill(path);ctx.sceneSuspend=false;
    }
    ctx.sceneCurve?.({...point,ink,opacity});
  }
  ctx.globalAlpha=1;
  ctx.sceneDepth=4;
  ctx.sceneGroup=3;
  const traceOptions={...options,time:options.traceTime??options.time};
  const calls=drawCallTraces(ctx,{...traceOptions,callTraces:options.visibleCallTraces??options.callTraces});
  drawMapsPanTrace(ctx,traceOptions);
  drawInstagramScrollTrace(ctx,traceOptions);
  ctx.sceneGroup=4;
  const voiceTrails=drawVoiceTrails(ctx,options,groups,radius,voiceLabels);
  ctx.sceneGroup=null;
  ctx.sceneDepth=5;
  paintDirection('up');
  ctx.sceneDepth=6;
  // All leaders and traffic are painted before network titles. The title's
  // reservation is shared with cue labels and belongs to its first source packet.
  const pointsByLink=new Map(curvePoints.map(point=>[point.exchange,point]));
  const captionPoints=grouped?cueMatches.flatMap(({action,matches})=>[...matches].flatMap(([link,match])=>{
    const point=pointsByLink.get(link);return point?[{...point,emphasis:{...match,action}}]:[];
  })):curvePoints.filter(p=>actions.some(a=>a.key===p.emphasis?.action?.key));
  const curveLabels=placeCurveLabels(ctx,captionPoints,layout,options.face,options.motion,options.frameNow,grouped);
  drawCueAnchors(ctx,actions,sources,options.showEvidence);
  drawVoiceLeaders(ctx,voiceLabels,sources);
  drawCurveLeaders(ctx,curveLabels.labels,sources);
  const represented=new Set([...curveLabels.represented,...voiceLabels.map(l=>l.action.key)]);
  const marks=drawActionMarks(ctx,actions,groups,radians,radius,focus,layout,options.face,represented,options.motion,options.frameNow,sources,options.whiteCueLabels);
  ctx.font=dialFont(options.face,11);
  ctx.textAlign='center';ctx.textBaseline='middle';
  const seen=new Set(),sections=Array(8).fill(0),perSection=options.whiteLabelsPerSection??Infinity;
  function label(key,owner,text,t,r,burst,caption=null) {
    const section=labelSection(t,period);
    if (seen.has(key)||sections[section]>=perSection) return;
    const reserved=layout.labels.get(key);
    if (reserved && reserved.owner!==owner) return;
    const domain=key.startsWith('server/');
    if(domain&&!policy.domains)return;
    ctx.font=domain?'400 9px system-ui, sans-serif':'500 10px system-ui, sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';
    const max=domain?37:27;
    const title=text.length>max ? text.slice(0,domain?17:12)+'…'+text.slice(domain?-19:-14) : text;
    const width=reserved?.width ?? (caption?policy.connectionSize:ctx.measureText(title).width+8);
    const anchor=position(radians(t),r), height=domain?13:policy.connectionSize;
    // In an ensemble, twelve o'clock belongs to the lane's number.
    if(domain&&options.performance?.count>1&&anchor.y<450&&Math.abs(anchor.x-450)<width/2+32)return;
    const candidates=caption?[24,42,60].flatMap(offset=>[0,-.055,.055].map(da=>{
      const p=position(radians(t)+da,Math.min((options.trafficRange?.outer??425)-14,Math.max(178,r+offset)));
      return {x:Math.max(4,Math.min(896-width,p.x-width/2)),y:p.y-height/2,width,height};
    })).filter(b=>!(b.x<546&&b.x+b.width>354&&b.y<517&&b.y+b.height>383)):[{x:Math.max(4,Math.min(896-width,anchor.x-width/2)),y:anchor.y-height/2,width,height}];
    const box=layout.label(key,owner,'network',policy.count>1?6:16,candidates);
    if (!box) return;
    seen.add(key);sections[section]++;
    ctx.globalAlpha=(options.motion?.sample('network/'+key,[],options.frameNow).alpha??1)*(domain?(detail?.domains??1):(detail?.network??1));
    if(caption){
      ctx.save();ctx.strokeStyle='#a9b6ca';ctx.lineWidth=.65;ctx.setLineDash([]);
      ctx.beginPath();ctx.moveTo(anchor.x,anchor.y);
      ctx.lineTo(Math.max(box.x,Math.min(box.x+box.width,anchor.x)),Math.max(box.y,Math.min(box.y+box.height,anchor.y)));ctx.stroke();ctx.restore();
    }
    if(caption)drawConnectionIcon(ctx,box,caption.flag);
    else{ctx.beginSceneLabel?.(box);ctx.fillStyle='#06090f';ctx.fillRect(box.x,box.y,box.width,box.height);
      ctx.fillStyle='#b6becb';ctx.fillText(title,box.x+box.width/2,box.y+box.height/2);ctx.endSceneLabel?.();}
    ctx.globalAlpha=1;
    points.unshift({x:box.x+box.width/2,y:box.y+box.height/2,half:box.width/2,burst,connectionEvent:caption});
  }
  const captionsForTurn=options.showConnectionEvents===true?(options.connectionCaptions??connectionCaptions(options.events,time,period)):[];
  for(const caption of captionsForTurn){
    const burst=groups.owners.get(groups.packetIds.get(caption.packet[1]));
    if(!burst||hiddenAcks.has(burst))continue;
    label(caption.key,caption.packet[1],connectionTitle(caption),caption.time,radius(burst),burst,caption);
  }
  for (const burst of policy.domains&&options.showOtherContacts===undefined?groups.bursts:[]) {
    if(hiddenAcks.has(burst))continue;
    if (burst.server) label('server/'+burst.server,burst.id,burst.server,burst.start,domainLabelRadius(options.trafficRange,options.trafficReach??1),burst);
    if (seen.size>=24) break;
  }
  const packetEvidence=options.showEvidence?drawPacketEvidence(ctx,actions,sources,layout):[];
  const captions=drawCurveLabels(ctx,curveLabels.labels,options.face,options.whiteCueLabels);
  const voiceCaptions=drawVoiceLabels(ctx,voiceLabels,options.face,options.motion,options.frameNow,options.whiteCueLabels),badges=drawAppStarts(ctx,appBadges,options.motion,options.frameNow);
  const privacy=options.showOtherContacts?drawContactLabels(ctx,contactRows,layout,radians,options.trafficRange,{memory,...options.contactSettings,time:options.contactTime??time,period,reduceMotion:options.contactReducedMotion}):[];
  return {step:1, calls, voiceTrails, captionActions:actions, points:privacy.concat(packetEvidence,badges,voiceCaptions,captions,marks,points,curvePoints.reverse()), links:{total:groups.links.length, drawn, named:drawn, counts,hiddenQuiet,hiddenAcks:hiddenAcks.size}};
}

export function renderDial(canvas, options) {
  // Clarified 17 November: two or more phones show only app/instrument/action
  // captions. Hide even pinned contact panels without erasing their history or
  // saved switches; single-phone rendering restores them in their fixed places.
  const compact=interactionLabelPolicy(options.performance).count>1;
  if(compact)options={...options,showConnectionEvents:false,showOtherContacts:false,
    showAnalyticsContacts:false,showLocalDetails:false,connectionCaptions:[],contactRows:[],
    appStarts:(options.appStarts||[]).map(a=>a.traffic?{...a,traffic:undefined}:a)};
  if(options.layout){
    const evidenceLayout=options.showEvidence?'marks-only-v2':'off';
    if(options.layout.evidenceOn!==evidenceLayout){for(const [k,b]of options.layout.labels)if(['cue','curve','voice','evidence','app-start'].includes(b.group))options.layout.labels.delete(k);options.layout.evidenceOn=evidenceLayout;}
    for(const [key,box]of options.layout.labels){
      if((compact&&(box.group==='privacy'||box.group==='network'||/^(name|server|connection)\//.test(key)))||
        (options.layout.appBadgeCount!==(options.performance?.count??1)&&box.group==='app-start'))options.layout.labels.delete(key);
    }
    options.layout.compactNetworkLabels=compact;options.layout.appBadgeCount=options.performance?.count??1;
  }
  const {events, annotations, time, period, metric, selected, markSize, automatic, limit, bursts} = options;
  // Switching off connection icons releases only their reserved space.
  // Activity labels and their fixed positions are independent of this setting.
  if(options.showConnectionEvents!==true&&options.layout)
    for(const key of options.layout.labels.keys())if(key.startsWith('connection/'))options.layout.labels.delete(key);
  const native = canvas.getContext('2d');
  const ctx = options.scene ? options.scene.reset().wrap(native) : native;
  const size = options.captureOnly?1:Math.round(canvas.getBoundingClientRect().width * Math.min(devicePixelRatio || 1, 2));
  if (canvas.width !== size) canvas.width = canvas.height = size;
  ctx.setTransform(size / 900, 0, 0, size / 900, 0, 0);
  ctx.clearRect(0, 0, 900, 900);
  ctx.sceneDepth=-6;
  if(options.rim!==false)drawRim(ctx, options);
  ctx.sceneDepth=0;
  if (bursts) {
    const result=renderBursts(ctx,bursts,options);
    result.siteLabels=drawLinkedInSites(ctx,options);return result;
  }
  const cache = new Map();
  function geometry(event) {
    if (!cache.has(event)) {
      const radians = angle(event[0], period);
      const outgoing = event[3] === 'up';
      const length = 15 + 50 * strength(event, metric);
      const base = outgoing ? 296 : 254;
      cache.set(event, {...position(radians, base + (outgoing ? length : -length)), start: position(radians, base)});
    }
    return cache.get(event);
  }
  const links = drawLinks(ctx, events, selected, automatic, geometry, limit,options.hideAcknowledgements);
  links.hiddenAcks=options.hideAcknowledgements?events.filter(isAcknowledgement).length:0;
  const step = Math.max(1, Math.ceil(events.length / limit));
  const paths = new Map(), points = [];
  for (let i = 0; i < events.length; i += step) {
    const event = events[i];if(options.hideAcknowledgements&&isAcknowledgement(event))continue;
    const dir = event[3], point = geometry(event);
    const emphasis = selected && selected !== event && (selected[2] == null || event[2] !== selected[2]) ? .23 : 1;
    const alpha = emphasis * (1 - .28 * Math.floor(3 * (time - event[0]) / period) / 3);
    const key = dir + alpha;
    if (!paths.has(key)) paths.set(key, {dir, alpha, path: scenePath(ctx)});
    const path = paths.get(key).path;
    path.moveTo(point.start.x, point.start.y);
    path.lineTo(point.x, point.y);
    points.push({...point, e: event});
  }
  for (const {dir, alpha, path} of paths.values()) {
    ctx.sceneKey='packet-strokes/'+dir+'/';
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = trafficInk[dir];
    ctx.lineWidth = 1.9 * (markSize==='auto'?1.6:markSize);
    ctx.lineCap = dir === 'up' ? 'round' : 'butt';
    ctx.setLineDash(dir === 'up' ? [.2, ctx.lineWidth * 1.9] : []);
    ctx.stroke(path);
  }
  ctx.sceneKey=null;ctx.lineCap = 'butt';
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  if(!compact)drawTags(ctx, annotations.length ? annotations : events, period, points,options.face,options.layout,options.whiteLabelsPerSection??Infinity,options.showConnectionEvents===true);
  return {step, links, points,siteLabels:drawLinkedInSites(ctx,options)};
}

// The smooth hand is a separate layer beneath the beat-stepped evidence marks.
export function renderRim(canvas,options) {
  const size=Math.round(canvas.getBoundingClientRect().width*Math.min(devicePixelRatio||1,2));
  if(canvas.width!==size)canvas.width=canvas.height=size;
  const native=canvas.getContext('2d'),ctx=options.scene?options.scene.reset().wrap(native):native;
  ctx.setTransform(size/900,0,0,size/900,0,0);ctx.clearRect(0,0,900,900);
  drawRim(ctx,options);
}

export function distanceToMark(x, y, point) {
  let barDistance=Infinity;
  if(point.bar){
    const {start,end,width}=point.bar,dx=end.x-start.x,dy=end.y-start.y;
    const t=Math.max(0,Math.min(1,((x-start.x)*dx+(y-start.y)*dy)/(dx*dx+dy*dy||1)));
    barDistance=Math.max(0,Math.hypot(x-start.x-t*dx,y-start.y-t*dy)-width/2);
    if(point.arc?.hidden)return barDistance;
  }
  if (point.curve) {
    const [a,b,c,d] = point.curve;
    let px=a.x, py=a.y, nearest=Infinity;
    // A dozen short chords are sufficient inside the 12-unit click tolerance.
    for (let step=1; step<=12; step++) {
      const t=step/12, u=1-t;
      const nx=u*u*u*a.x + 3*u*u*t*b.x + 3*u*t*t*c.x + t*t*t*d.x;
      const ny=u*u*u*a.y + 3*u*u*t*b.y + 3*u*t*t*c.y + t*t*t*d.y;
      const dx=nx-px, dy=ny-py, length2=dx*dx+dy*dy;
      const at=length2 ? Math.max(0,Math.min(1,((x-px)*dx+(y-py)*dy)/length2)) : 0;
      const atCurve=(step-1+at)/12;
      const halfWidth=(point.widths[0]*(1-atCurve)+point.widths[1]*atCurve)/2;
      nearest=Math.min(nearest,Math.max(0,Math.hypot(x-px-at*dx,y-py-at*dy)-halfWidth));
      px=nx;py=ny;
    }
    return nearest;
  }
  if (point.arc) {
    const {radius, start, end, width} = point.arc;
    let a = Math.atan2(y - 450, x - 450);
    if (a < -Math.PI / 2) a += TAU;
    if (a >= start && a <= end) return Math.min(barDistance,Math.max(0, Math.abs(Math.hypot(x - 450, y - 450) - radius) - width / 2));
    const lo = position(start, radius), hi = position(end, radius);
    return Math.min(barDistance,Math.max(0, Math.min(Math.hypot(x - lo.x, y - lo.y), Math.hypot(x - hi.x, y - hi.y)) - width / 2));
  }
  if (!point.start) return Math.hypot(Math.max(0, Math.abs(x - point.x) - (point.half || 0)), y - point.y);
  const dx = point.x - point.start.x, dy = point.y - point.start.y;
  const t = Math.max(0, Math.min(1, ((x - point.start.x) * dx + (y - point.start.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - point.start.x - t * dx, y - point.start.y - t * dy);
}
