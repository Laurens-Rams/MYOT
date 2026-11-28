import {TraceInk,drawFlatActivityTraces} from './activity-trace.js';
import {TurnExitClock,remainingInk} from './turn-exit.js';
import {SceneRetry,SOURCE_STALE_MS} from './recovery-state.js';
import {LinkedInSites} from './linkedin-sites.js';
import {evidenceDescription} from './evidence-text.js';
import {CompletedTurns} from './gallery-model.js';
import {captureCompletedDrawing} from './gallery-capture.js';
import {freezeCircle,incomingOpacity} from './gallery-handoff.js';
import {centreRenderStyle} from './centre-look.js';
import {packetMarkAnchor} from './exchange-overlay.js';
import {ArrivalSweep} from './join-focus.js';
import {IndicatorClock} from './indicator.js';
import {trafficRimOptions} from './rim.js';
import {pickProjected} from './hit-test.js';
import {MusicTimeline,drawMusicTimeline} from './music-timeline.js';
import {SceneCapture} from './scene-capture.js';
import {bandPoint,drawBandCapture,bandPhrases} from './radial-band.js';
import {performanceVisuals} from './performance-model.js';
import {InstrumentHistory,pairedAppLabels} from './instrument-history.js';
import {AppAmountMemory} from './app-amount-memory.js';
import {instrumentSelection} from './instrument-title.js';
import {PianoSparks,drawPianoSparks,releasePianoFinish} from './piano-sparks.js';
import {connectionCaptions} from './network-captions.js';
import {isInstagramMessage} from './message-priority.js';
import {groupActionCues,cueTitle} from './cue-groups.js';
import {appStarts,appTrafficLabels} from './app-starts.js';
import {currentContactService,ContactMemory,contactAnimationActive,contactExpiryDue} from './contact-labels.js';
import {payloadSlot,payloadSlotLabel,payloadScale,PAYLOAD_SLOT_FLOORS} from './burst-slots.js';
import {BurstScaleMemory} from './burst-scale.js';
import {callBurstMask} from './call-traces.js';
import {TrafficMotion} from './traffic-motion.js';
import {normalizeVisuals} from './visual-settings.js';
import {activityEmphasis} from './activity-emphasis.js';
import {burstActivityPeak} from './quiet-links.js';
import {CentreGlyphs} from './centre-glyph.js';
import {shakeGrains,shakePoint,drawShakeCentre} from './centre-shake.js';
import {CentreNumber} from './centre-number.js';
import {CircleBeat} from './beat-link.js';
import {TurnLayout} from './turn-layout.js';
import {actionPackets} from './actions.js';
import{windowEvents,formatTime}from'./model.js';
import{LiveClock,AirfieldHistory}from'./live-timeline.js';
import{PacketHistory}from'./packet-history.js';
import{serviceStyle,SERVICE_STYLES,cueColour,serviceId}from'./flow-lines.js';
import {PianoCueAmounts} from './cue-amount.js';
import {renderDial,renderRim,observationText} from './dial.js';
import {BurstWindow} from './bursts.js';
import {PatchRecognition} from './recognition.js';

// Native per-phone renderer. Mind Your Own Traffic owns polling, note delivery and one animation loop.
export function createPhoneRenderer({root,phone,bridge:performanceChild,onStatus=()=>{},onCompleted=null,onGalleryError=()=>{},shouldSave=()=>true,shouldPreview=()=>false}){
let disposed=false,viewKey='',viewObject=null,trafficDirty=true,allowHeavy=true;
let lastSceneOptions=null,turnFadeStart=null,paintedEpoch=null,paintedPhoneEpoch=null;
const exchangeAnchors=new Map();
const completedTurns=new CompletedTurns(),exitClock=new TurnExitClock();
let turnExit=0,flatExitSource=null,lastFlatExit=-1,flatExitAt=-Infinity;
root.classList.add('circle-phone');
const nodes=new Map();
for(const name of ['dialHand','dial','activityTraces','pianoSparksLayer','circle3d','proximity']){const c=document.createElement('canvas');c.dataset.circleLayer=name;c.width=c.height=900;nodes.set(name,c);root.append(c);}
const canvas=nodes.get('dial');canvas.className='circle-hit';canvas.setAttribute('aria-label','Live traffic and musical events. Click a burst or label for details.');
root.classList.add('dial-wrap');
const detail=document.createElement('div');detail.className='circle-packet-content';nodes.set('detail',detail);
const $=id=>nodes.get(id);
let centreNumber,joinGlyphs,previousCentreMode;
let visuals=normalizeVisuals(performanceChild.config.view.visuals);
const recognition=new PatchRecognition(),instrumentHistory=new InstrumentHistory(),visualBeat=new CircleBeat();let instrumentContext=null;
const contactMemory=new ContactMemory();
const linkedInSites=new LinkedInSites();
const traceInk={calls:new TraceInk(),maps:new TraceInk(),instagram:new TraceInk()};
const appAmountMemory=new AppAmountMemory();
function liveDisplayRows() {
  if (!burstMode()) return [...liveBuffer.values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const rows = packetHistory.orderedRows();
  const enriched = recognition.apply(rows,packetHistory.coverage,packetHistory.epoch);
  if (recognition.revised) {
    burstWindow.reset();
    recentBurstKey = null;
  }
  data.instrumentEvents = instrumentHistory.read();
  data.appSamples = recognition.samples.slice();
  data.callTraces = recognition.calls.read();
  data.mapsPanTrace = recognition.mapsPan.read();
  data.instagramScrollTrace = recognition.instagramScroll.read();
  data.actions = recognition.actions.events;
  data.hasActionInput = Boolean(recognition.data);
  return enriched;
}
let lineSummary = {total: 0, drawn: 0, named: 0, counts: {}};
let proximitySample = null;
let displayedProximity = null;
const serviceCounts = new Map();
const packetHistory=new PacketHistory();let packetMode=false;
const liveClock=new LiveClock(0),indicatorClock=new IndicatorClock(),arrivalSweep=new ArrivalSweep(),airfieldHistory=new AirfieldHistory();
const bandCapture=new SceneCapture();bandCapture.raster=false;
function presentationBand(presentation=performanceChild?.presentation()){
 return presentation?.layout==='concentric'&&presentation.band?{...presentation.band,sourceInner:Math.max(1,visuals.innerEdge-18),sourceOuter:Math.max(visuals.innerEdge+1,visuals.outerEdge+20)}:null;
}
let scene3d=null,sceneLoading=null,sceneFailed=false,currentPhrases=[];
const sceneRetry=new SceneRetry();let sourceAdvancedAt=performance.now(),sourceStamp=null;
function sceneFailure(message){sceneRetry.fail(performance.now());sceneFailed=true;$('circle3d').hidden=true;root.classList.remove('circle-depth','circle-composite');root.dataset.fallback=message;refresh(true);}
const depthEnabled=()=>visuals.sceneMode==='3d'&&scene3d&&!scene3d.lost&&!sceneFailed;
async function prepareScene(){
 if(disposed)return;
 if(scene3d||sceneLoading||sceneFailed||visuals.sceneMode!=='3d')return;
 sceneFailed=false;
 sceneLoading=import('./circle-scene.js').then(({CircleScene})=>{
  if(disposed||visuals.sceneMode!=='3d')return;scene3d=new CircleScene($('circle3d'),{onFailure:message=>{
   sceneFailure(message);
  },onRestored:()=>{sceneFailed=false;sceneRetry.success(performance.now());delete root.dataset.fallback;refresh(true);}});refresh(true);
 }).catch(error=>{sceneFailure('Restoring 3D');console.warn('Circle 3D fallback',error);}).finally(()=>{sceneLoading=null;});
}

let data=null,time=0,playing=true,period=60000,speed=1,metric='5',selected=null,points=[],frame=0,last=performance.now(),lastUi=0,renderMs=0,slow=0,loadVersion=0;
const airfield=true;
let pianoPhone=null;
let pianoFrame=-Infinity;
let pianoNeedsTraffic=false;
let pianoNoteState='';
const pianoSparks=new PianoSparks();
const musicTimeline=new MusicTimeline();
const pianoCueAmounts=new PianoCueAmounts();
const pianoContext=()=>({active:airfield&&playing&&visuals.pianoSparks&&liveState==='observing'&&!document.hidden,
  identity:pianoPhone?`${pianoPhone.id}/${pianoPhone.epoch}`:'',track:(pianoPhone?.recognition?.track??-2)+1,
  points:paintedEpoch===packetHistory.epoch?points:[],bursts:paintOptions?.bursts,actions:paintOptions?.evidenceActions||[],time,period,emphasis:visuals.pianoStrength,range:{inner:visuals.innerEdge,outer:visuals.outerEdge}});
const musicCallbacks={onNote:note=>{
  
  const context=pianoContext(),result=pianoSparks.observe(note,context);musicTimeline.note(note,context);
  if(result==='queued')pianoCueAmounts.observe(note);
  const kind={send:'Send',typing:'Typing',photo:'Photo',audio:'Call audio',video:'Call video',recording:'Voice note',musical:'Accompaniment',drum:'Drum',guitar:'Guitar',kinetic:'Kinetic'}[note.kind];
  pianoNoteState=result==='other-source'||result==='other-track'?'Notes belong to a different phone or source':result==='paused'?'Circle paused or hidden':result==='accompaniment'?'Accompaniment · no separate source burst':kind+' notes received';
  if(context.active){time=liveClock.follow(performance.now());pianoNeedsTraffic=false;}
 },onState:event=>{musicTimeline.observe(event,pianoContext());},onClear:(track,instrument='piano')=>{if(track===null||track===pianoContext().track){pianoSparks.clearInstrument(instrument);musicTimeline.finish(instrument,time);if(instrument!=='neutral')scene3d?.clearNoteParticles();}}};

const pianoLink=performanceChild.music(musicCallbacks);
const live=true;let liveBuffer=new Map(),liveState='waiting',markSize='auto';
const LIMIT=12000,fmt=n=>n.toLocaleString('en-GB'),bytes=n=>n>=1e6?(n/1e6).toFixed(2)+' MB':n>=1000?(n/1000).toFixed(1)+' kB':n+' B';
function txt(tag,text){const e=document.createElement(tag);e.textContent=text;return e;}
function setPlaying(value){if(!value)prepareRows();playing=value;last=performance.now();}
function emptyLive(){return {id:phone,title:'Live Mind Your Own Traffic traffic',events:[],annotations:[],blocks:[],duration:Infinity};}
let rowsPending=false;
function prepareRows(){
 if(rowsPending&&playing){
  data.events=liveDisplayRows();
  data.annotations=packetMode?[]:[...airfieldHistory.annotations.values()].sort((a,b)=>a[0]-b[0]);
  rowsPending=false;
 }
}
function selectedEvents(){
 prepareRows();
 return data?windowEvents(data.events,time,period):[];
}
const burstWindow = new BurstWindow();
const burstScales = new BurstScaleMemory();
let inspectedBurst = null;
let packetPage = 0;
let recentBurstKey = null;
const PACKETS_PER_PAGE = 20;
const burstMode = () => airfield && packetMode;

function snapshotBurst(burst,packet=null,exchange=null) {
  // Cue inspection keeps following live. Keep the byte totals from the moment of selection.
  const exchanges=burstWindow.links.filter(link=>link.from===burst || link.to===burst);
  const selectedIndex=exchanges.indexOf(exchange);
  const accents=activityEmphasis(burstWindow,data.actions||[],time);
  const captured=exchanges.map(link=>({...link,emphasis:accents.get(link),
    from:{direction:link.from.direction,payload:link.from.payload},
    to:{direction:link.to.direction,payload:link.to.payload}}));
  return {...burst, packets:burst.packets.slice(), flags:new Set(burst.flags),
    exchanges:captured, exchange:captured[selectedIndex], targetPacket:packet};
}
function chooseBurst(burst, packet = null, exchange = null) {
  setPlaying(false);
  selected = burst.packets[0];
  inspectedBurst = snapshotBurst(burst,packet,exchange);
  packetPage = packet ? Math.max(0, Math.floor(burst.packets.indexOf(packet) / PACKETS_PER_PAGE)) : 0;
  showDetail();
  refresh(true);

}

function showBurstPackets(box, burst) {
  const direction = burst.direction === 'up' ? 'From phone' : 'To phone';
  const service = burst.service ? SERVICE_STYLES[burst.service].label : 'Unidentified';
  box.append(txt('strong', direction + ' · ' + service),
    txt('p', 'Server · ' + (burst.server || 'Name unavailable')),
    txt('p', formatTime(burst.start,true) + ' – ' + formatTime(burst.end,true) + ' · ' +
      (burst.end - burst.start).toFixed(1) + ' ms'),
    txt('p', fmt(burst.packets.length) + ' packets · ' + bytes(burst.captured) +
      ' captured · ' + bytes(burst.payload) + ' payload'),
    txt('p','Data slot '+(payloadSlot(burst.payload,burst.service,burst.scaleMultiplier)+1)+' / '+PAYLOAD_SLOT_FLOORS.length+' · '+payloadSlotLabel(burst.payload,burst.service,burst.scaleMultiplier)+' · '+payloadScale(burst.service).name+' scale · '+(burst.scaleMultiplier??1)+'× ceiling, retained from first appearance'),
    txt('p', burst.protocol.toUpperCase() + ' · ' + burst.flow));
  if(burst.direction==='down')box.append(txt('p','Blue width and shade follow total incoming payload, using this burst’s retained app range. Larger arrivals keep more size variation. Minimum span follows peak '+bytes(burstActivityPeak(burst))+' payload in a one-second window; observed duration is '+Math.max(0,burst.end-burst.start)+' ms.'),txt('p','The rounded tip ends the drawn group, not a completed download or action. Short groups are extended for visibility, and the round cap adds padding. Automatic range can split sustained traffic into one-second groups. Exact first and last packet times are shown above; connections attach at their observed packet times. The brighter tip helps show the direction of the mark.'));
  if (burst.evidence) box.append(txt('p','Colour evidence · '+burst.evidence));
  if (burst.exchanges?.length) {
    const detail = txt('details','');
    const shown = burst.exchange ? [burst.exchange] : burst.exchanges;
    detail.open = Boolean(burst.exchange);
    detail.append(txt('summary',burst.exchange ? 'Selected curve' : 'Connected exchanges (' + shown.length + ')'));
    for (const link of shown) {
      const order = link.from.direction === 'up' ? 'Sent → received' : 'Received → sent';
      const gap = link.entry[0] - link.exit[0];
      const timing = gap === 0 ? 'same decoder timestamp' : (gap < .1 ? 'under 0.1' : gap.toFixed(1)) + ' ms on the decoder clock';
      const sent = link.from.direction === 'up' ? link.from : link.to;
      const received = link.from.direction === 'down' ? link.from : link.to;
      detail.append(txt('p',fmt(sent.payload)+' B sent · '+fmt(received.payload)+' B received'),
        txt('p','First turn · '+order+' · '+timing+' · #'+link.exit[1]+' → #'+link.entry[1]),
        txt('p',link.turns+' observed direction '+(link.turns === 1 ? 'change' : 'changes')+' between these bursts.'));
      if(received.service==='instagram')detail.append(txt('p','Download-rate emphasis · peak '+bytes(burstActivityPeak(received))+' of incoming payload in one second. A faster observed arrival thickens the blue end of this connection; it does not measure scrolling speed.'));
      if(link.emphasis){
        const {action,basis,packet}=link.emphasis;
        detail.append(txt('p','Activity emphasis · '+action.label+'. '+(basis==='packet'
          ? 'A connected burst contains supporting packet #'+packet+'.'
          : 'Same-app traffic during the detected call period. Exact call packets are unavailable.')));
      }
    }
    box.append(detail);
  }
  const evidence = burst.packets[0][17];
  if (burst.server && evidence) {
    box.append(txt('p', 'Server name observed on packet #' + evidence.packet + ' at ' + formatTime(evidence.at,true) + '.'));
  }
  const start = packetPage * PACKETS_PER_PAGE;
  const end = Math.min(start + PACKETS_PER_PAGE, burst.packets.length);
  box.append(txt('strong', 'Packets ' + (start + 1) + '–' + end + ' of ' + fmt(burst.packets.length)));
  const rows = document.createElement('div');
  rows.className = 'burst-packets';
  for (const packet of burst.packets.slice(start, end)) {
    const row = document.createElement('details');
    row.open = packet === burst.targetPacket;
    row.append(txt('summary', '#' + packet[1] + '  +' + (packet[0] - burst.start).toFixed(2) +
      ' ms  ·  ' + bytes(packet[5])),
      txt('p', formatTime(packet[0],true) + ' · ' + direction + ' · ' + packet[6] + ' payload bytes'),
      txt('p', 'Flags · ' + (packet[8].join(' / ') || 'none')));
    if (packet[10].length) row.append(txt('p', observationText(packet)));
    row.append(txt('p', 'Router ns · ' + packet[13]), txt('p', 'Decoder ns · ' + packet[14]));
    rows.append(row);
  }
  box.append(rows);
  if (burst.packets.length > PACKETS_PER_PAGE) {
    const nav = document.createElement('div');
    nav.className = 'packet-pages';
    for (const [label, delta, disabled] of [['Previous packets',-1,start===0],['Next packets',1,end===burst.packets.length]]) {
      const button = txt('button', label);
      button.disabled = disabled;
      button.onclick = () => { packetPage += delta; showDetail(); };
      nav.append(button);
    }
    box.append(nav);
  }
}

let turnLayout=new TurnLayout(), layoutKey='', layoutTime=0, face='pixel';
let studyCaptions=[];
let trafficMotion=new TrafficMotion(),paintOptions=null,lastPaint=0,lastBandPaint=null;
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');

let displayedActions=[];
function chooseAction(action) {
  setPlaying(false);
  const packets=actionPackets(action,burstWindow).map(packet=>snapshotBurst(burstWindow.owners.get(packet),packet));
  inspectedBurst=null;
  selected={action,packets,proof:evidenceDescription(action,actionPackets(action,burstWindow))};
  showDetail();
  refresh(true);
}
function actionDetail(box,{action,packets,proof:capturedProof}) {
  const style=SERVICE_STYLES[action.service], title=txt('strong',style.label+' · '+cueTitle(action));
  title.style.color=cueColour(action);box.append(title,txt('p',(action.started==null?'First seen on the circle at ':'Recognised at ')+formatTime(action.time,true)+' · decoder clock'));
  const proof=capturedProof??evidenceDescription(action,actionPackets(action,burstWindow));
  for(const line of proof.lines)box.append(txt('p',line));
  box.append(txt('p',proof.exact?'Solid links: packets referenced by the detector.':'Dashed links: related service traffic; exact supporting packets were not supplied.'));
  if(proof.rule)box.append(txt('p','Rule: '+proof.rule));
  const original=txt('details','');original.append(txt('summary','Recorded decision and evidence'));
  original.append(txt('pre',JSON.stringify((action.members||[action]).map(a=>({kind:a.kind,evidence:a.evidence,source:a.rawEvidence})),null,2)));box.append(original);
  if (action.started!=null) box.append(txt('p','Traffic pattern began at '+formatTime(action.started,true)+'. The router infers the activity from encrypted traffic.'));
  if(action.members?.length>1){
    box.append(txt('p',action.members.length+' detector cues grouped from '+formatTime(action.time,true)+' to '+formatTime(action.lastTime,true)+'. This is not a count of confirmed photos, messages or gestures.'));
    const readings=txt('details','');readings.append(txt('summary','Individual cues ('+action.members.length+')'));
    for(const member of action.members){
      const row=txt('div','');row.append(txt('strong',member.label+' · '+formatTime(member.time,true)));
      if(member.detail)row.append(txt('p',member.detail));
      for(const [label,amount]of member.amounts||[])row.append(txt('p',label+' · '+fmt(amount)+' B'));
      row.append(txt('p',member.packetIds.length?'Supporting packets · '+member.packetIds.map(id=>'#'+id).join(', '):'No exact supporting packets supplied.'));readings.append(row);
    }
    box.append(readings);
  }else{
    if (action.detail) box.append(txt('p',action.detail));
    for (const [label,amount] of action.amounts) box.append(txt('p',label+' · '+fmt(amount)+' B'));
  }
  for (const burst of packets) {
    const p=burst.targetPacket;
    const button=txt('button','Inspect packet #'+p[1]+' · '+fmt(p[6])+' B payload');
    button.onclick=()=>{
      inspectedBurst=burst;
      packetPage=Math.floor(burst.packets.indexOf(p)/PACKETS_PER_PAGE);
      showDetail();refresh(true);
    };
    box.append(button);
  }
  if (!packets.length && (action.members||[action]).some(a=>a.packetIds.length)) box.append(txt('p','Supporting packet outside the matched packets in this turn.'));
}
function draw(events, annotations = [], archive=false,paint=true) {
  const start=Math.floor(time/period)*period;
  const scope=[data.packetEpoch || data.id,airfieldHistory.phoneId,period,start,visuals.innerEdge,visuals.outerEdge,visuals.whiteInward].join('/');
  if (scope!==layoutKey || time<layoutTime) {layoutKey=scope;turnLayout=new TurnLayout();trafficMotion=new TrafficMotion();}
  layoutTime=time;
  const captionActions=[...(data.actions||[]).filter(a=>a.kind!=='feed'||a.service!=='instagram'),...recognition.instagramScroll.captions(data.actions||[])];
  displayedActions=burstMode() ? groupActionCues(captionActions,time,period) : [];
  displayedActions=pianoCueAmounts.annotate(displayedActions,pianoContext().identity);
  burstWindow.maxDuration=visuals.autoBurstRange?1000:Infinity;
  const groups=burstMode()?burstWindow.update(events):null;
  if(groups)burstScales.apply(groups.bursts,visuals.strengthCeiling,JSON.stringify([data.packetEpoch||data.id,airfieldHistory.phoneId]),time,visuals.autoBurstRange,callBurstMask(data.callTraces||[],time,period));

  const starts=burstMode()?appStarts(data.appSamples||[],time,period):[];
  const contactRows=groups&&(performanceChild.config?.count??1)===1?contactMemory.update(groups,data.appSamples,recognition.data?.router_evidence,time,period,{...visuals,epoch:JSON.stringify([data.packetEpoch||data.id,airfieldHistory.phoneId]),analytics:visuals.showAnalyticsContacts,local:visuals.showLocalDetails}):[];
  paintOptions={
    events, annotations, time, period, metric, selected:selected?.action ? null : selected, markSize,
    revealedAt:performance.now(),
    messageUntil:Math.max(0,...(data.actions||[]).filter(a=>isInstagramMessage(a)&&a.time<=time).map(a=>a.time+1000)),
    showEvidence:visuals.showEvidence,showConnectionEvents:visuals.showConnectionEvents,
    showOtherContacts:visuals.showOtherContacts,showAnalyticsContacts:visuals.showAnalyticsContacts,showLocalDetails:visuals.showLocalDetails,
    contactSamples:data.appSamples||[],routerEvidence:recognition.data?.router_evidence,
    contactRows,contactMemory,contactSettings:visuals,linkedInTimeline:linkedInSites.turn(time,period),
    connectionCaptions:visuals.showConnectionEvents?connectionCaptions(data.events,time,period):[],
    callTraces:data.callTraces||[],mapsPanTrace:data.mapsPanTrace||[],actions:displayedActions,cueGroups:displayedActions,evidenceActions:(data.actions||[]).map(a=>({...a})),layout:turnLayout,face,rim:!beatRunning(),
    trafficRange:{inner:visuals.innerEdge,outer:visuals.outerEdge},sectorTint:visuals.sectorTint,showRing:visuals.showRing,
    hideAcknowledgements:visuals.hideAcknowledgements,whiteLabelsPerSection:visuals.whiteLabelsPerSection,
    blueBurstSize:visuals.blueBurstSize,whiteBurstSize:visuals.whiteBurstSize,strongBurstBoost:visuals.strongBurstBoost,
    whiteInward:visuals.whiteInward,whiteCueLabels:visuals.whiteCueLabels,
    motion:!depthEnabled()&&beatRunning()&&burstMode()&&!reduceMotion.matches?trafficMotion:null,
    // Retain this beat's collections if a background recognition update resets
    // the live window before the next beat. Only this revealed frame animates.
    automatic: burstMode(), limit: LIMIT, bursts: groups ? {...groups} : null,
    estimateSpans: burstMode() ? recognition.spans(time,period,data.appSamples || []) : [],
    appStarts: appAmountMemory.apply(pairedAppLabels((groups&&visuals.showAppAmounts?appTrafficLabels(starts,groups,time,period):starts).filter(a=>!visuals.showOtherContacts||a.kind!=='app_traffic'||!currentContactService(data.appSamples,time)||a.service===currentContactService(data.appSamples,time)),data.instrumentEvents||[],time,period),groups,time,period,JSON.stringify([data.packetEpoch||data.id,airfieldHistory.phoneId]),{visible:visuals.showAppAmounts})
  };
  const hand=archive?time:indicatorClock.read(performance.now()),epoch=data.packetEpoch||data.id;
  paintOptions.traceTime=hand;
  paintOptions.visibleCallTraces=traceInk.calls.reveal(data.callTraces||[],hand,epoch,time);
  paintOptions.mapsPanTrace=traceInk.maps.reveal(data.mapsPanTrace||[],hand,epoch,time);
  paintOptions.instagramScrollTrace=traceInk.instagram.reveal(data.instagramScrollTrace||[],hand,epoch,time);
  if(!paint)return;
  const result=paintTraffic(performance.now(),false,archive?0:turnExit);
  if(archive){lastFlatExit=-1;if(!depthEnabled())drawFlatActivityTraces($('activityTraces'),paintOptions,performance.now(),presentationBand(),true);}
  return result.step;
}
function paintTraffic(now,needFlatCapture=false,phase=turnExit){
  const before=performance.now();
  const presentation=performanceChild?.presentation();
  const band=presentationBand(presentation),depth=depthEnabled();
  const remap=band||(presentation?.labelScale??1)!==1;
  const capture=depth?scene3d.capture:remap||phase>0||needFlatCapture?bandCapture:null;
  const result=renderDial(canvas,{...trafficRimOptions(paintOptions,band,depth),indicatorFraction:presentation?.indicatorFraction??1,indicatorWidth:visuals.indicatorWidth,performance:presentation,liveTrafficBudget:true,skipActivityTraces:!depth,appStarts:presentation?.hideAppBadges?[]:paintOptions.appStarts,frameNow:now,contactTime:time,contactReducedMotion:reduceMotion.matches,scene:capture,captureOnly:!!depth});
  studyCaptions=result.captionActions||[];
  root.dataset.linkedinLabels=String(result.siteLabels?.length??0);
  const dialDone=performance.now();
  const timeline=musicTimeline.frame(Date.now(),pianoContext());
  drawMusicTimeline(capture?capture.wrap(canvas.getContext('2d')):canvas.getContext('2d'),timeline,{...paintOptions,time,period,points:result.points,performance:presentation,captionActions:result.captionActions});
  if(depthEnabled())scene3d.update(scene3d.capture,result.points,JSON.stringify([data.packetEpoch||data.id,airfieldHistory.phoneId]),presentation?.count>=4?.45:presentation?.count>1?.7:1,presentation?.count??1);
  else if(capture)drawBandCapture(canvas.getContext('2d'),capture,band,{labelScale:presentation?.labelScale??1,turnExit:phase,reduced:reduceMotion.matches});
  flatExitSource=!depth&&capture?paintOptions:null;lastFlatExit=phase;flatExitAt=now;
  points=result.points;paintedPhoneEpoch=airfieldHistory.epoch;paintedEpoch=packetHistory.epoch;exchangeAnchors.clear();lineSummary=result.links;lastPaint=now;lastBandPaint=band;

  root.dataset.drawCount=String((+root.dataset.drawCount||0)+1);renderMs=performance.now()-before;root.dataset.dialMs=(dialDone-before).toFixed(2);root.dataset.geometryMs=(performance.now()-dialDone).toFixed(2);root.dataset.drawMs=renderMs.toFixed(2);root.dataset.drawPeakMs=Math.max(Number(root.dataset.drawPeakMs)||0,renderMs).toFixed(2);if(renderMs>33)slow++;root.dataset.slowDraws=String(slow);
  return result;
}

function showDetail(){const box=$('detail');box.replaceChildren();
 if (burstMode() && selected?.action) {
   if (inspectedBurst) showBurstPackets(box,inspectedBurst);
   else actionDetail(box,selected);
   return;
 }
 if (burstMode() && inspectedBurst && selected === inspectedBurst.packets[0]) {
   showBurstPackets(box, inspectedBurst);
   return;
 }
 inspectedBurst = null;
 if (burstMode() && !selected) {box.textContent='Select a burst to see its packets.';return;}
 if(!selected){box.textContent=airfield&&!packetMode?'No payload bin selected.':'No packet selected.';return}const e=selected;if(e[15]==='annotation'){
 box.append(txt('strong',`${e[4].toUpperCase()} network event · ${e[3]==='up'?'outgoing':'incoming'}`),txt('p',`${formatTime(e[0],true)} · decoder availability · source packet ${e[16]}.`));
 if(e[8].length)box.append(txt('p','Flags: '+e[8].join(' · ')));
 for(const [kind,name,outer]of e[10])box.append(txt('p',`${kind}: ${name}${outer?' (possible outer name)':''}`));
 box.append(txt('p','Observed on this packet. DNS is a queried name; SNI is an exposed handshake name. Neither establishes a screen action.'),txt('p',`Router ns: ${e[13]}; decoder ns: ${e[14]}. Receipt-to-decoder delay: ${e[12]} ms. Separate clocks; do not subtract them.`));return;
 }if(e[15]==='bin'){box.append(txt('strong',`1 ms payload bin · ${e[3]==='up'?'outgoing':'incoming'}`),txt('p',`${formatTime(e[0],true)} on the decoder-availability clock · ${bytes(e[7])} unique transport payload.`),txt('p','This mark can contain several packets. Packet count, captured bytes, transport, connection identity, names and router timestamp are unavailable in this feed. It cannot establish exact phone-action timing.'));return}box.append(txt('strong',`Packet ${fmt(e[1])} · Flow ${e[2]} · ${e[3]==='up'?'outgoing':'incoming'}`));const dl=document.createElement('dl');for(const[k,v]of[[airfield?'Decoder availability':'Observed',formatTime(e[0],true)],['Transport',e[4].toUpperCase()],['Captured',bytes(e[5])],['Transport payload',e[6]===null?'unavailable':bytes(e[6])],['New payload',e[7]===null?'unavailable':bytes(e[7])],['Receipt → decoder',e[12]===null?(live?'pending / unavailable':'unavailable'):`${e[12].toFixed(2)} ms`],['Flags / tags',[...e[8],...e[9]].join(' · ')||'none']]){dl.append(txt('dt',k),txt('dd',v))}box.append(dl);if(airfield&&packetMode){const hint=e[17];box.append(txt('p',hint?.service?`Line colour: ${serviceStyle(e).label} service evidence. Handshake name ${hint.name} was observed on packet ${fmt(hint.packet)} at ${formatTime(hint.at,true)}. This does not show whether the app is open.`:hint?.ambiguous?'This packet has ambiguous handshake evidence.':'Service unidentified. The stroke shows the packet’s timing, direction and size.'));if(hint?.validated)box.append(txt('p',hint.basis+': the receiver checked this packet against the named connection. This establishes service traffic, not a message, media type or recipient.'));else if(hint?.transport==='udp')box.append(txt('p','This name was seen on the same UDP endpoints. No validated connection-ID proof is supplied for this packet.'));}box.append(txt('p',e[10].length?'Name observed here: '+e[10].map(n=>`${n[0]} ${n[1]}${n[2]?' (possible outer name)':''}`).join('; '):e[11]?'Remembered handshake name: '+e[11]:'No observed name available for this flow.'));const same=data.events.filter(p=>p[2]===e[2]);let idx=same.findIndex(p=>p[1]===e[1]);if(idx>0)box.append(txt('p',`Previous packet on this flow: ${(e[0]-same[idx-1][0]).toFixed(3)} ms earlier. This gap is not measured RTT.`));box.append(txt('p','Lines join successive retained packets on the same transport flow; they do not identify a reply, app action or measured round-trip time.'));const raw=txt('details','');raw.append(txt('summary','Original timestamps'));raw.append(txt('p',`Router ns: ${e[13]}; decoder monotonic ns: ${e[14]??'unavailable'}. Different clocks; do not subtract them.`));box.append(raw)}

const beatRunning=()=>playing&&liveState==='observing';
function refresh(force=false){
 if(!data||disposed)return;
 const beat=beatRunning();$('dialHand').hidden=!beat;
 if(beat&&!force&&!visualBeat.take())return;
 if(beat){canvas.dataset.visualStep=String(visualBeat.gate.read(visualBeat.clock()).step);canvas.dataset.visualUpdated=String(Date.now());}
 trafficDirty=true;
}
function updateProximity(now,mode,shake){
 if(mode!==previousCentreMode){root.classList.toggle('circle-shake-centre',mode==='shake');if(centreNumber)centreNumber.key=null;previousCentreMode=mode;}
 if(mode==='shake'){if(!depthEnabled()&&shake)drawShakeCentre($('proximity'),shake,visuals.centreColour,visuals);return;}
 if(mode!=='distance')return;
 centreNumber??=new CentreNumber($('proximity'));centreNumber.draw(displayedProximity?.percent??null,{now,animate:playing&&liveState==='observing',style:centreRenderStyle(visuals),motion:visuals.grainMotion,movingShare:visuals.centreMovingGrains,edgeGrains:visuals.centreEdgeGrains,looseGrains:visuals.centreLooseGrains,wander:visuals.centreWander,colour:visuals.centreColour});}
function tick(now,clock,heavy=true){
 allowHeavy=heavy;
 if(clock){visualBeat.remote=clock;visualBeat.received=Date.now();}
 if(disposed)return;
 const delta=now-last;last=now;
 if(!document.hidden&&data){
  // The host rotates this slot between phones, including on simultaneous joins.
  if(heavy&&visuals.sceneMode==='3d'&&!sceneLoading&&sceneRetry.due(now)){
   scene3d?.dispose();scene3d=null;sceneFailed=false;lastSceneOptions=null;
   const old=$('circle3d'),fresh=old.cloneNode(false);fresh.hidden=true;delete fresh.dataset.sceneStats;old.replaceWith(fresh);nodes.set('circle3d',fresh);refresh(true);
  }
  if(heavy && visuals.sceneMode==='3d' && !scene3d && !sceneLoading && !sceneFailed)void prepareScene();
  const presentation=performanceChild?.presentation();
  const band=presentationBand(presentation);
  const shake=presentation?.hideCentre?null:presentation?.shake;
  const centreMode=(!presentation?.hideCentre&&visuals.centreMode==='distance')?'distance':shake?'shake':'none';
  root.style.setProperty('--perform-number-scale',presentation?.centreScale??1);
  root.classList.toggle('performance-no-centre',centreMode==='none');
  root.style.setProperty('--circle-centre-reveal',presentation?.centreOpacity??1);
  if(playing){
   if(live)time=liveClock.read(now);
   else{time=Math.min(data.duration,time+delta*speed);if(time>=data.duration)setPlaying(false);}
  }
  if(onCompleted&&allowHeavy){
   const completed=completedTurns.observe({epoch:data.packetEpoch||airfieldHistory.epoch,time,period,now,active:shouldSave()&&playing&&liveState==='observing'});
   if(completed){
    const nextTime=time;
    try{
     time=completed.end-.001;
     const preview=shouldPreview();
     draw(selectedEvents(),packetMode?[]:windowEvents(data.annotations||[],time,period),true,preview);
     let frozen=null;
     if(preview){
      try{
       // One final rendered view, copied synchronously before WebGL discards
       // its buffer. No snapshot renderer survives in the history strip.
       if(depthEnabled()&&lastSceneOptions)scene3d.render(now,{...lastSceneOptions,refreshRim:true,trafficOpacity:1,turnExit:0,rimOptions:lastSceneOptions.rimOptions?{...lastSceneOptions.rimOptions,time}:null});
       if(!depthEnabled()||lastSceneOptions)frozen=freezeCircle(root,depthEnabled());
      }catch(error){console.warn('Circle freeze unavailable',error);}
      turnFadeStart=now;
     }
     onCompleted({...captureCompletedDrawing(paintOptions,visuals,completed),frozen,band:band?{...band}:null,completed,source:phone,completedAt:Date.now()-Math.max(0,nextTime-completed.end)});
    }catch(error){onGalleryError(error);}
    finally{time=nextTime;trafficDirty=true;allowHeavy=false;}
   }
  }
  const end=paintOptions?(Math.floor(paintOptions.time/period)+1)*period:0;
  const sameSource=paintedPhoneEpoch===airfieldHistory.epoch&&paintedEpoch===packetHistory.epoch&&paintOptions?.period===period;
  turnExit=exitClock.sample(now,time,paintOptions?.time,period,beatRunning()&&sameSource,visuals.resetDuration);
  const holdOldTurn=beatRunning()&&sameSource&&time>=end&&turnExit<1;
  const sweepTime=indicatorClock.read(now),arrivalHandTime=arrivalSweep.read(sweepTime,period,presentation?.joinSweep??1);
  if(visuals.showOtherContacts&&contactExpiryDue(time,contactMemory))trafficDirty=true;
  // The value and its living grains are independent of the traffic beat gate.
  updateProximity(now,centreMode,shake);
  if(beatRunning()){
   // A completed turn can hand off independently of the musical beat gate.
   if(paintOptions&&Math.floor(paintOptions.time/period)!==Math.floor(time/period))trafficDirty=true;
   refresh();
   if(allowHeavy&&trafficDirty&&!holdOldTurn){
    if(time>=end)turnExit=0;
    draw(selectedEvents(),packetMode?[]:windowEvents(data.annotations||[],time,period));trafficDirty=false;

   }
   if(now-frame>=33){
    const bandMoving=band&&!depthEnabled()&&(!lastBandPaint||['inner','outer','sourceInner','sourceOuter'].some(k=>Math.abs(band[k]-lastBandPaint[k])>.08));
    const contactAnimating=visuals.showOtherContacts&&(presentation?.count??1)===1&&!reduceMotion.matches&&contactAnimationActive(time,period,contactMemory);
    if(!holdOldTurn&&allowHeavy&&(paintOptions?.motion&&(trafficMotion.active(now)||paintOptions.messageUntil>time)||bandMoving||contactAnimating)&&now-lastPaint>=25)paintTraffic(now);
    frame=now;
   }
   if(!depthEnabled()&&(turnExit>0||holdOldTurn)&&allowHeavy&&paintOptions&&
      ((now-flatExitAt>=32&&lastFlatExit!==turnExit)||lastFlatExit<0)){
    if(flatExitSource!==paintOptions)paintTraffic(now,true);
    else drawBandCapture(canvas.getContext('2d'),bandCapture,band,{labelScale:presentation?.labelScale??1,turnExit,reduced:reduceMotion.matches});
    lastFlatExit=turnExit;flatExitAt=now;
   }
   if(!depthEnabled())renderRim($('dialHand'),{time:sweepTime,handTime:arrivalHandTime,period,indicatorWidth:visuals.indicatorWidth,joinHighlight:presentation?.joinHighlight??0,indicatorFraction:presentation?.indicatorFraction??1,handInner:band?.sourceInner??0,band,trafficRange:{inner:visuals.innerEdge,outer:visuals.outerEdge},sectorTint:visuals.sectorTint,showRing:visuals.showRing,sectorOpacity:remainingInk(turnExit),beatPulse:reduceMotion.matches?0:visualBeat.pulse(visuals.indicatorBeatLength),
      estimateSpans:burstMode()?recognition.spans(sweepTime,period,data.appSamples||[]):[]});
  }else if(allowHeavy&&trafficDirty&&now-frame>=33){
    draw(selectedEvents(),packetMode?[]:windowEvents(data.annotations||[],time,period));trafficDirty=false;
    frame=now;
  }
  if(!depthEnabled())drawFlatActivityTraces($('activityTraces'),paintOptions,now,band,reduceMotion.matches||!playing,remainingInk(turnExit));
  if(now-pianoFrame>=30){
   pianoFrame=now;
   // Several accepted notes in a chord share one traffic refresh, never one
   // expensive reconstruction per note. Their individual attack times remain.
   if(pianoNeedsTraffic){pianoNeedsTraffic=false;refresh(true);}
   currentPhrases=pianoSparks.frame(Date.now(),pianoContext());
  }
   const frameVisuals=performanceVisuals(visuals,presentation);
   if(!depthEnabled())drawPianoSparks($('pianoSparksLayer'),bandPhrases(currentPhrases,band),Date.now(),{particleFrameLimit:frameVisuals.particleFrameLimit,particleAmount:frameVisuals.particleAmount,particleSpread:frameVisuals.particleSpread,musicalParticleSize:frameVisuals.musicalParticleSize,guitarVisualSize:frameVisuals.guitarVisualSize,drumVisualSize:frameVisuals.drumVisualSize,drumParticleAmount:frameVisuals.drumParticleAmount,musicScale:frameVisuals.performanceMusicScale??1,strength:frameVisuals.pianoStrength,bloom:visuals.pianoBloom,grain:visuals.pianoGrain,grainSpeed:visuals.pianoGrainSpeed,threshold:visuals.pianoBloomThreshold,radius:visuals.pianoBloomRadius,layers:visuals.sceneMode==='3d'?[]:centreMode==='none'||(presentation?.centreOpacity??1)<1?[$('dialHand'),canvas,$('activityTraces')]:[$('dialHand'),canvas,$('activityTraces'),$('proximity')],reduceMotion:reduceMotion.matches});

  const depth=depthEnabled();$('circle3d').hidden=!depth;root.classList.toggle('circle-depth',Boolean(depth));
  if(depth){
   try{
    lastSceneOptions={turnExit,refreshRim:beatRunning()&&(presentation?.refreshRim??true),visuals:frameVisuals,trafficOpacity:incomingOpacity(now,shouldPreview()&&!holdOldTurn?turnFadeStart:null,reduceMotion.matches),motionTilt:presentation?.motionTilt??0,motionPan:presentation?.motionPan??0,shake,orbitSeconds:band?now/1000:undefined,band,phrases:currentPhrases,centre:centreMode==='distance'?$('proximity'):null,centreField:centreMode==='distance'?centreNumber?.particleField:null,centreOpacity:presentation?.centreOpacity??1,animate:playing,reduceMotion:reduceMotion.matches,
     rimOptions:indicatorClock.source!==null?{time:sweepTime,handTime:arrivalHandTime,period,indicatorWidth:visuals.indicatorWidth,joinHighlight:presentation?.joinHighlight??0,indicatorFraction:presentation?.indicatorFraction??1,handInner:band?.sourceInner??0,trafficRange:{inner:visuals.innerEdge,outer:visuals.outerEdge},sectorTint:visuals.sectorTint,showRing:visuals.showRing,beatPulse:reduceMotion.matches?0:visualBeat.pulse(visuals.indicatorBeatLength),estimateSpans:burstMode()?recognition.spans(sweepTime,period,data.appSamples||[]):[]}:null};
    scene3d.render(now,lastSceneOptions);sceneRetry.success(now);delete root.dataset.fallback;

   }catch(error){sceneFailure('Restoring 3D');console.warn('Circle scene fallback',error);}
  }
 }
}


function configure(view,config){
 performanceChild.config=config;
 // The host replaces this view when controls change; avoid serialising every frame.
 if(view===viewObject)return;viewObject=view;
 const key=JSON.stringify(view);if(key===viewKey)return;viewKey=key;
 const mode=visuals?.sceneMode;
 visuals=normalizeVisuals(view.visuals);period=view.period||60000;
 if(mode!==visuals.sceneMode)configureLayers();
 refresh(true);
}
function configureLayers(){
 const old=releasePianoFinish($('pianoSparksLayer'));
 const replacement=old.cloneNode(false);
 replacement.dataset.pianoFinish=visuals.sceneMode==='3d'?'plain':'auto';
 old.replaceWith(replacement);nodes.set('pianoSparksLayer',replacement);
 root.classList.remove('circle-composite');
 if(visuals.sceneMode==='2d'){
  // A deliberate mode switch also allows another attempt after a driver failure.
  scene3d?.dispose();scene3d=null;sceneFailed=false;lastSceneOptions=null;
  const canvas=$('circle3d'),fresh=canvas.cloneNode(false);
  fresh.hidden=true;delete fresh.dataset.sceneStats;
  canvas.replaceWith(fresh);nodes.set('circle3d',fresh);
  delete root.dataset.fallback;
 }
}
function update(snapshot,packetResult){
 if(disposed)return;
 const received=performance.now();
 visualBeat.observeTempo(snapshot.tempo);
 const {phone:p,available,reset}=airfieldHistory.update(snapshot);
 const priorTraceTime=recognition.now;
 pianoPhone=p??pianoPhone;recognition.observe(available?p:null,snapshot.instruments?.guitarMemoryMs);
 instrumentContext={config:snapshot.instruments,phone:p?.recognition,available};
 const priorInstrument=instrumentHistory.current;
 instrumentHistory.observe(instrumentContext,recognition.view,p?.now_ms,p?JSON.stringify([p.id,p.epoch]):null);
 const instrumentChanged=priorInstrument!==instrumentHistory.current;
 const app=recognition.view?.primary||'',choice=instrumentSelection(instrumentContext,recognition.view);
 const status={app,service:serviceId(app)||'',instrument:app&&choice&&!['neutral','none'].includes(choice.id)?choice.name:'',state:available?'live':'waiting',placed:pianoSparks.matched};onStatus(status);
 proximitySample=snapshot.state==='connected'&&p?.associated?p.proximity||null:null;if(playing)displayedProximity=proximitySample;
 if(!available){liveState='waiting';liveClock.hold(performance.now());indicatorClock.hold(performance.now());return;}
 const trace=packetResult?packetHistory.update(packetResult):{available:false};
 if(trace.revised){burstWindow.reset();recentBurstKey=null;}
 packetMode=!!packetHistory.epoch;metric=packetMode?'5':'7';
 if(packetMode&&(!trace.available||packetResult.epoch!==p.epoch)){liveState='waiting';liveClock.hold(performance.now());indicatorClock.hold(performance.now());return;}
 liveBuffer=packetMode?packetHistory.events:airfieldHistory.events;
 if(packetMode?trace.reset:reset){liveClock.reset();indicatorClock.reset();if(playing){data=emptyLive();selected=null;}}
 liveState=trace.behind?'catching up':'observing';
 const sourceTime=packetMode?packetResult.now_ms:p.now_ms,stamp=p.epoch+'/'+sourceTime;
 if(stamp!==sourceStamp){sourceStamp=stamp;sourceAdvancedAt=received;}
 if(trace.behind){
  // Display the received part of an initial backlog instead of a blank time 0.
  // Never advance past a page we have actually received.
  let covered=0;for(const [,row]of packetResult.updates||[])covered=Math.max(covered,row[0]);
  if(covered>0){
   const confirmed=Math.min(covered,sourceTime);
   liveClock.observe(confirmed,received);indicatorClock.observe(confirmed,received,false);
  }else{liveClock.hold(received);indicatorClock.hold(received);}
 }else{liveClock.observe(sourceTime,received);indicatorClock.observe(sourceTime,received);}
 const added=linkedInSites.update(playing&&liveState==='observing'&&!document.hidden?p?.recognition?.data:null,app,packetResult,period,packetHistory.events);
 root.dataset.linkedinContext=linkedInSites.context;
 if(added.length)trafficDirty=true;
 if(added.length||linkedInSites.pulse!==null){
  const sites=added.map(site=>site.domain);
  root.dataset.linkedinSite=sites.at(-1)??'';
  globalThis.dispatchEvent(new CustomEvent('airfield-linkedin-site',{detail:{phone,track:pianoContext().track,sites}}));
 }
 // Keep accepting pages and evidence as they arrive. Materialise one display
 // snapshot when this phone next paints, even if several pages arrived together.
 if(playing){if(packetMode)data.packetEpoch=packetHistory.epoch;rowsPending=true;time=liveClock.read(performance.now());}
 root.dataset.packets=String(playing?liveBuffer.size:data.events.length);root.dataset.placed=String(pianoSparks.matched);const recentTrace=recognition.mapsPan.samples.at(-1)?.normalized>0||recognition.instagramScroll.session||recognition.calls.read().some(p=>p.valid&&p.t>=sourceTime-500);
 refresh(instrumentChanged||trace.revised||!!recentTrace&&recognition.now!==priorTraceTime);
}
function probe(clientX,clientY){
 const r=canvas.getBoundingClientRect(),x=(clientX-r.left)/r.width*900,y=(clientY-r.top)/r.height*900;
 const band=presentationBand();
 const hit=depthEnabled()?scene3d.pick(x,y):pickProjected(points,(x,y)=>bandPoint({x,y},band),x,y);
 const nearest=hit?.point,distance=hit?.distance;
 return nearest?{distance,inspect(){if(nearest.action)chooseAction(nearest.action);else if(nearest.burst)chooseBurst(nearest.burst,nearest.exchange?.entry,nearest.exchange);else{selected=nearest.e;setPlaying(false);showDetail();refresh(true);}return detail;}}:null;
}
airfieldHistory.reset(phone);data=emptyLive();
$('pianoSparksLayer').dataset.pianoFinish=visuals.sceneMode==='3d'?'plain':'auto';
return {root,canvas,detail,configure,update,tick,probe,
 joinTargets(readout=null){
  // An empty centre hands the entrance QR to the rim. Shake joins its actual grains.
  if(!readout&&visuals.centreMode!=='distance'){
   const shake=performanceChild.config?.shake;
   if(shake)return shakeGrains.map((grain,id)=>{const p=shakePoint(grain,shake);return {id,x:450+p.x,y:450-p.y,size:p.size};});
   const radius=visuals.outerEdge,band=presentationBand();
   return shakeGrains.map((_,id)=>{
    const angle=id*Math.PI*2/shakeGrains.length,p={x:450+Math.cos(angle)*radius,y:450+Math.sin(angle)*radius};
    return {id,size:1.5,...(depthEnabled()?scene3d.project(p.x,p.y):bandPoint(p,band))};
   });
  }
  if(displayedProximity?.percent==null)return [];
  if(!readout&&depthEnabled()&&centreNumber?.particleField&&visuals.particlesCentre){
   return centreNumber.field.points.flatMap((p,id)=>p.visibleSeed&&p.owner?[{id,...scene3d.project(p.x-350+p.size*.5,p.y+p.size*.5,0,false),size:p.size*1.3*(visuals.centreGrainSize??.75),onStroke:p.light>.3&&Math.hypot(p.x-p.anchorX,p.y-p.anchorY)<3}]:[]);
  }
  joinGlyphs??=centreNumber?.glyphs??new CentreGlyphs();
  return joinGlyphs.glyph(displayedProximity.percent).map(([x,y],id)=>({id,size:2.2,...(readout?{x:readout.x+x*readout.scale,y:readout.y+y*readout.scale}:depthEnabled()?scene3d.project(450+x,450+y,0,false):{x:450+x,y:450+y})}));
 },
 projectReadout(centre=false){const b=presentationBand();return depthEnabled()?(centre?scene3d.project(450,450,0,false):b?scene3d.project(450,450-(b.sourceInner+b.sourceOuter)/2,0):null):null;},
 projectPacket(packet,epoch){
  if(!playing||liveState!=='observing'||epoch!==packetHistory.epoch||epoch!==paintedEpoch)return null;
  if(!exchangeAnchors.has(packet))exchangeAnchors.set(packet,packetMarkAnchor(points,packet,period));
  const p=exchangeAnchors.get(packet);if(!p)return null;
  return depthEnabled()?scene3d.project(p.x,p.y,p.z):bandPoint(p,presentationBand());
 },
 studyReading(){
  return {app:recognition.view?.primary||null,sourceTime:recognition.now,epoch:packetHistory.epoch,
   routeView:recognition.view,receiverApp:recognition.data?.selected,specificCheck:recognition.reader.specificCheck,
   available:playing&&liveState==='observing'&&recognition.actions.available&&performance.now()-sourceAdvancedAt<SOURCE_STALE_MS,
   captions:paintedEpoch===packetHistory.epoch?studyCaptions:[]};
 },
 guideReading(){
  const app=recognition.view?.primary,choice=instrumentSelection(instrumentContext,recognition.view);
  return {app,service:serviceId(app),instrument:choice,sourceTime:recognition.now,
   available:playing&&liveState==='observing'&&recognition.actions.available&&performance.now()-sourceAdvancedAt<SOURCE_STALE_MS,
   actions:recognition.actions.events,activity:recognition.mapsPan.activity()};
 },
 guideAnchor(){
  const angle=(indicatorClock.value%period)/period*Math.PI*2-Math.PI/2,radius=visuals.outerEdge+18;
  const band=presentationBand(),project=p=>depthEnabled()?scene3d.project(p.x,p.y,0):bandPoint(p,band);
  const at=a=>project({x:450+Math.cos(a)*radius,y:450+Math.sin(a)*radius});
  const p=at(angle),t=at(angle+.001),centre=project({x:450,y:450});
  // Use the projected rim normal so a tilted 3D circle still gets an outside tip.
  let nx=t.y-p.y,ny=p.x-t.x;
  if(nx*(p.x-centre.x)+ny*(p.y-centre.y)<0){nx=-nx;ny=-ny;}
  const length=Math.hypot(nx,ny)||1;
  return {...p,outward:{x:nx/length,y:ny/length}};
 },
 get turnExit(){return turnExit;},
 get recovery(){return {state:playing?liveState:'paused',graphics:visuals.sceneMode==='3d'&&(sceneFailed||!!scene3d?.lost),stale:playing&&liveState==='observing'&&performance.now()-sourceAdvancedAt>SOURCE_STALE_MS};},
 get health(){return {clockState:liveState,playing:String(playing),retainedPackets:String(packetHistory.events.size)};},
 get cursor(){return packetHistory.cursor;},get evidenceCursor(){return packetHistory.evidenceCursor;},get epoch(){return packetHistory.epoch;},
 get archiveProgress(){
  const last=completedTurns.last,ready=playing&&liveState==='observing';
  return {ready,seconds:last?Math.ceil(((last.complete?1:2)*last.period-(last.time-last.turn*last.period))/1000):null};
 },
 get archiveEpoch(){return data.packetEpoch||airfieldHistory.epoch;},resetArchive(){completedTurns.reset();turnFadeStart=null;},
 note(event){if(event.type==='state')musicCallbacks.onState(event);else{performanceChild.lastNote=Date.now();musicCallbacks.onNote(event);for(const id of event.packetIds||[])performanceChild.noteIds.set(id,Date.now()+6000);}},
 clear:(track,instrument)=>musicCallbacks.onClear(track,instrument),
 resume(){setPlaying(true);selected=null;inspectedBurst=null;rowsPending=true;prepareRows();displayedProximity=proximitySample;time=liveClock.follow(performance.now());refresh(true);},
 destroy(){disposed=true;releasePianoFinish($('pianoSparksLayer'));scene3d?.dispose();pianoSparks.clear();root.remove();detail.remove();}
};
}
