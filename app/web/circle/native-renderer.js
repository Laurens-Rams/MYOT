import {RecoveryNotice} from './recovery-notice.js';
import {recoveryReason} from './recovery-state.js';
import {AIRFIELD_POLL_MS,livePollWait} from './live-response.js';
import {FrameHealth} from './frame-health.js';
import {SinglePhoneMotion} from './single-phone-motion.js';
import {CompletedComposition} from './gallery-composition.js';
import {captureCompositionLinks} from './gallery-links.js';
import {PossibleExchanges} from './paired-exchanges.js';
import {ExchangeOverlay} from './exchange-overlay.js';
import {JoinFocus} from './join-focus.js';
import {CircleJoinQR} from './join-qr.js';
import {createPhoneRenderer} from './phone-renderer.js';
import {AutomaticPhones,departureMotion} from './main-concentric-model.js';
import {ConcentricLanes} from './concentric-lanes.js';
import {performanceReadability,PerformanceMotion} from './performance-model.js';
import {validMusicEvent,validPianoNote} from './piano-link.js';
import {circleViewScale,bandReadout,phoneNamePlacement} from './viewport-layout.js';
import {departureName} from '../phone-departure.js';
import {CircleFramePacer,nextBackgroundLevel} from './frame-budget.js';
class PhonePresentation{
 constructor(config){this.config=config;this.noteIds=new Map();this.lastNote=0;}
 music(callbacks){Object.assign(this,callbacks);return this;}
 connected(){return true;}
 presentation(){const now=Date.now();for(const [id,until]of this.noteIds)if(until<now)this.noteIds.delete(id);const c={...this.config,packetIds:[...this.noteIds.keys()]},b=c.bandMotion;if(b){let t=Math.min(1,Math.max(0,(now-b.startAt)/b.duration));t=t*t*(3-2*t);c.band={inner:b.from.inner+(b.to.inner-b.from.inner)*t,outer:b.from.outer+(b.to.outer-b.from.outer)*t,margin:b.to.margin};}return c;}
}
export class NativeCircleRenderer{
 constructor({stage,view,readShake,readFeed,readPackets,onDetail,onStatus,onHealth=null,readClock,readJoinCode,onJoinPhone,onGuide=null,wantsGuide=()=>false,onCompleted=null,onGalleryError,shouldSave=()=>true,shouldPreview=()=>false}){
  this.onHealth=onHealth;
  Object.assign(this,{stage,view,readShake,readFeed,readPackets,onDetail,onStatus,readClock,readJoinCode,onGuide,wantsGuide,onCompleted,onGalleryError,shouldSave,shouldPreview});this.archive=new CompletedComposition();this.cards=new Map();this.departures=new Map();this.automatic=new AutomaticPhones();this.lanes=new ConcentricLanes();this.sample={state:'waiting',phones:[]};this.disposed=false;this.errors=0;this.frames=0;this.times=[];Object.assign(stage.dataset,{frames:'0',fps:'0',frameP95:'0',stalls:'0',errors:'0',placed:'0'});
  this.field=document.createElement('div');this.field.className='circle-native-field';stage.prepend(this.field);this.joinQR=new CircleJoinQR(this.field,readJoinCode,onJoinPhone);
  this.exchanges=new PossibleExchanges();this.exchangeOverlay=new ExchangeOverlay(this.field);
  this.joinFocus=new JoinFocus();
  this.click=e=>{const candidates=[...this.cards.values()].map(c=>({card:c,hit:c.renderer.probe(e.clientX,e.clientY)})).filter(x=>x.hit).sort((a,b)=>a.hit.distance-b.hit.distance);if(candidates.length){const {card,hit}=candidates[0];this.onDetail(card.name,hit.inspect(),()=>card.renderer.resume());}};this.field.addEventListener('click',this.click);
  this.notice=new RecoveryNotice(stage);this.feedUnavailable=false;this.lastFeedAt=performance.now();this.backgroundLevel=1;this.focusCount=1;this.pacer=new CircleFramePacer();this.health=new FrameHealth();this.workTimes=[];this.callbackTimes=[];this.poll();this.raf=requestAnimationFrame(t=>this.frame(t));
 }
 get archiveProgress(){
  const states=[...this.cards].map(([id,card])=>({...card.renderer.archiveProgress,collected:this.archive.pending.has(id)}));
  const remaining=states.filter(state=>!state.collected).map(state=>state.seconds);
  return {phones:states.length,waiting:states.filter(state=>!state.ready).length,seconds:remaining.length&&remaining.every(Number.isFinite)?Math.max(...remaining):null};
 }
 configure(view){this.view=view;void this.joinQR.sync(this.sample,this.cards.size,view.visuals);}
 resetArchive(){this.archive.reset();for(const card of this.cards.values())card.renderer.resetArchive();}
 config(){return {view:this.view,count:Math.max(1,this.cards.size),ensemble:Math.max(1,this.cards.size),backgroundLevel:this.cards.size>1?this.backgroundLevel:1,layout:this.view.settings.enabled?'concentric':'beside',detail:this.view.settings.detail,readability:0,hideCentre:this.cards.size>1||this.view.visuals.centreMode==='none',hideAppBadges:false,centreScale:1,labelScale:1,musicScale:1};}
 reconcile(){
  const now=performance.now();let ids=this.automatic.update(this.sample,now);if(!this.view.settings.enabled)ids=ids.slice(0,1);
  if(!ids.length&&this.cards.size)this.joinQR.returnToQR([...this.cards.values()].flatMap(c=>this.qrTargets(c,this.cards.size)),now);
  for(const[id,c]of this.cards)if(!ids.includes(id)){
   c.leaveAt=now;c.leaveOpacity=Number(c.root.style.opacity||1);this.departures.set(id,c);this.cards.delete(id);
   // Capture the final image once, then fade it without polling or rebuilding it.
   if(!ids.length){c.renderer.configure(this.view,{...c.bridge.config,centreOpacity:0});c.renderer.tick(now,this.readClock?.(),false);c.valueNode.style.opacity=c.nameNode.style.opacity=0;}
  }
  for(const id of ids)if(this.departures.has(id)){const c=this.departures.get(id);this.departures.delete(id);c.root.style.transform='';this.cards.set(id,c);}
  while(this.departures.size>5){const[id,c]=this.departures.entries().next().value;c.renderer.destroy();this.departures.delete(id);}
  for(const id of ids)if(!this.cards.has(id)){
   const root=document.createElement('section');root.dataset.phone=id;this.field.append(root);
   const name=document.createElement('span');name.className='circle-phone-name';
   const card={id,root,nameNode:name,motion:new PerformanceMotion(),position:new SinglePhoneMotion(),bridge:new PhonePresentation(this.config())};this.cards.set(id,card);
   card.renderer=createPhoneRenderer({root,phone:id,bridge:card.bridge,shouldPreview:()=>this.shouldPreview(),shouldSave:()=>!!this.onCompleted&&this.shouldSave(),onCompleted:this.onCompleted?drawing=>{const composition=this.archive.add(drawing);if(composition){composition.links=captureCompositionLinks(composition,this.exchanges.active(performance.now()));this.onCompleted(composition);}}:null,onGalleryError:this.onGalleryError,onStatus:s=>{card.status=s;}});
   card.valueNode=document.createElement('span');card.valueNode.className='circle-band-value';card.valueNode.hidden=true;root.append(card.valueNode,name);
  }
  this.stage.dataset.phones=String(ids.length);
  this.joinFocus.sync(ids,now);
 }
 qrTargets(card,count){
  if(!card)return [];const rect=this.field.getBoundingClientRect(),size=parseFloat(card.root.style.width)||Math.min(rect.width,rect.height)*.98;
  const left=parseFloat(card.root.style.left),top=parseFloat(card.root.style.top);
  const readout=count>1?{x:parseFloat(card.valueNode.style.left)*9,y:parseFloat(card.valueNode.style.top)*9,scale:parseFloat(card.valueNode.style.fontSize)*900/size/94}:null;
  return card.renderer.joinTargets(readout).map(p=>({...p,x:p.x*size/900+(Number.isFinite(left)?left:(rect.width-size)/2),y:p.y*size/900+(Number.isFinite(top)?top:(rect.height-size)/2),size:(p.size??2.2)*size/900})).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
 }
 async poll(){
  if(this.disposed)return;
  const started=performance.now();
  let timeout,behind=false;
  try{
   const sample=await this.readFeed();
   if(this.disposed)return;
   this.feedUnavailable=sample.state!=='connected';this.lastFeedAt=performance.now();delete this.stage.dataset.feedError;this.sample=sample;this.reconcile();void this.joinQR.sync(sample,this.cards.size,this.view.visuals);
   const traces=new Map();
   let wakeForBacklog;
   const pageReady=new Promise(resolve=>{wakeForBacklog=resolve;});
   const reads=[...this.cards.values()].map(async card=>{
    const phone=sample.phones.find(p=>p.id===card.id);
    card.name=phone?.name||card.name||'Phone';
    card.nameNode.textContent=departureName(card.name,phone?.departureCountdown,sample.state==='connected');
    if(card.reading)return;
    card.reading=true;card.readStarted=performance.now();
    try{
     let packets;
     try{packets=await this.readPackets(card.id,card.renderer.cursor,card.renderer.epoch,card.renderer.evidenceCursor);}
     catch{packets={state:'unavailable',updates:[]};}
     if(this.disposed||this.cards.get(card.id)!==card)return;
     const latest=this.sample.phones.find(p=>p.id===card.id);
     if(sample.state!==this.sample.state||phone?.epoch!==latest?.epoch||phone?.associated!==latest?.associated)return;
     traces.set(card.id,packets);
     this.onStudyPackets?.(card.id,packets,card.readStarted,performance.now(),latest?.recognition?.data);
     card.backlog=Math.max(0,(packets.latest_cursor??0)-(packets.cursor??0));
     if(packets.state==='observing'&&packets.latest_cursor>packets.cursor&&packets.cursor>card.renderer.cursor){
      behind=true;wakeForBacklog();
     }
     card.renderer.update({...this.sample,phones:latest?[latest]:[]},packets);
     card.feedFailed=false;
     Object.assign(card.root.dataset,card.renderer.health);
    }catch(error){
     if(!this.disposed&&this.cards.get(card.id)===card){
      card.feedFailed=true;traces.delete(card.id);this.errors++;
      if(this.errors<4)console.warn('Circle phone update failed',error);
     }
    }finally{card.reading=false;}
   });
   // A slow request keeps its own cursor. Other phones and admissions can
   // advance again while it is in flight. Exchange matching gets one round only.
   await Promise.race([Promise.all(reads),pageReady,new Promise(resolve=>{timeout=setTimeout(resolve,2*AIRFIELD_POLL_MS);})]);
   if(this.disposed)return;
   this.exchanges.update(sample,traces,performance.now(),new Map([...this.cards].map(([id,c])=>[id,c.status])));
   this.notifyGuide();
   this.onStatus(this.cards.size?`${this.cards.size} ${this.cards.size===1?'phone':'phones'}`:sample.state==='connected'?'Waiting for Mind Your Own Traffic phones':'Mind Your Own Traffic feed unavailable');
  }catch(error){if(!this.disposed){this.feedUnavailable=true;for(const card of this.cards.values()){card.nameNode.textContent=card.name||'Phone';card.renderer.update({state:'unavailable',phones:[]},{state:'unavailable',updates:[]});}this.exchanges.clear();this.notifyGuide([]);this.onStatus('Mind Your Own Traffic feed unavailable · reconnecting');void this.joinQR.sync({state:'unavailable'},this.cards.size,this.view.visuals);this.stage.dataset.feedError='true';}}
  finally{
   clearTimeout(timeout);
   const elapsed=performance.now()-started;this.health.poll(elapsed);
   if(!this.disposed)this.timer=setTimeout(()=>this.poll(),behind?25:livePollWait(AIRFIELD_POLL_MS,elapsed));
  }
 }
 frame(now){
  if(this.disposed)return;this.raf=requestAnimationFrame(t=>this.frame(t));
  try{this.drawFrame(now);}catch(error){this.frameFailed=true;this.errors++;this.stage.dataset.errors=String(this.errors);if(this.errors<4)console.error('Circle frame failed',error);}
 }
 drawFrame(now){
  this.notice.frame(now,recoveryReason({feedUnavailable:this.feedUnavailable||now-this.lastFeedAt>2500,phones:[{graphics:this.frameFailed},...[...this.cards.values()].map(c=>{const health=c.renderer.recovery;return {...health,graphics:c.drawFailed||health.graphics,stale:c.feedFailed||health.stale||(c.reading&&now-c.readStarted>2500)};})]}));
  if(this.callbackAt)this.callbackTimes.push(now-this.callbackAt);this.callbackAt=now;if(this.callbackTimes.length>240)this.callbackTimes.shift();
  if(!this.pacer.take(now))return;
  const workStarted=performance.now();let backlog=0;
  for(const card of this.cards.values())backlog+=card.backlog||0;
  this.health.frame(now,backlog);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  for(const[id,c]of this.departures){const exit=departureMotion(now,c.leaveAt,reduced);if(exit.done){c.renderer.destroy();this.departures.delete(id);}else{c.root.style.opacity=exit.opacity*c.leaveOpacity;c.root.style.transform=`translateY(${exit.drop}px) scale(${exit.scale})`;}}
  this.stage.dataset.departures=String(this.departures.size);
  const elapsed=this.last?now-this.last:16.67;if(this.last)this.times.push(elapsed);this.last=now;if(this.times.length>240)this.times.shift();this.frames++;
  const rect=this.field.getBoundingClientRect(),settings={...this.view.settings,layout:'concentric'};
  for(const card of this.cards.values()){const p=this.sample.phones.find(p=>p.id===card.id),near=p?.proximity;card.motion.update(card.id+'/'+(p?.epoch||''),{closeness:near&&!near.held?near.percent/100:null,fresh:!!p?.associated},now,settings.distanceReadable);}
  const readability=Math.max(0,...[...this.cards.values()].map(c=>c.motion.readability)),fitSize=Math.min(rect.width,rect.height)*.98,size=fitSize*(this.view.visuals.sceneMode==='2d'?(this.view.visuals.circleSize??1):1);
  const ids=[...this.cards.keys()],bands=this.lanes.update(ids,ids,true,settings,now,matchMedia('(prefers-reduced-motion: reduce)').matches);
  const n=this.cards.size;this.focusCount+=(Math.max(1,n)-this.focusCount)*(1-Math.exp(-Math.min(100,elapsed)/500));
  const presentation=performanceReadability({layout:'concentric',count:n},{size:fitSize},rect.width,rect.height,this.focusCount);
  const viewScale=circleViewScale(this.view.visuals);
  const centreOpacity=this.joinQR.numberOpacity(now,this.view.visuals,matchMedia('(prefers-reduced-motion: reduce)').matches);
  this.archive.configure([...this.cards].map(([id,c])=>[id,c.renderer.archiveEpoch]),!!this.onCompleted&&this.shouldSave());
  const arrivals=new Map(this.joinFocus.active(now,reduced).map(e=>[e.id,e]));
  this.stage.dataset.joinFocus=String(arrivals.size);
  let nextIndex=0;for(const [id,card]of this.cards){const index=nextIndex++;try{
   const phone=this.sample.phones.find(p=>p.id===id),single=n===1&&this.sample.phones.filter(p=>p.associated).length===1;
   const position=card.position.update(phone,{shakeSignal:this.readShake?.(now)?.find(s=>s.id===phone?.id),single,live:this.sample.state==='connected'&&!this.feedUnavailable,flipped:this.sample.instruments?.flipped?.[phone?.recognition?.track??0]===true,reduced,visuals:this.view.visuals},now);
   const band=bands.get(id),a=this.lanes.entries.get(id);card.root.style.width=card.root.style.height=size+'px';card.root.style.left=((rect.width-size)/2+position.shift*size)+'px';card.root.style.top=(rect.height-size)/2+'px';card.root.style.opacity=band?.opacity??1;
   const arrival=arrivals.get(id);
   const cfg={...this.config(),...presentation,joinHighlight:arrival?.light??0,joinSweep:arrival?.sweep??1,refreshRim:(this.frames+index)%Math.min(n,3)===0,labelLaneIndex:band?.index??0,labelLaneRadius:a?.to?(a.to.inner+a.to.outer)/2:null,viewScale,centreOpacity,motionTilt:position.tilt,motionPan:position.pan,shake:position.shake,indicatorFraction:position.indicatorFraction,readability:card.motion.readability,labelScale:presentation.labelScale*(1+readability*.18),bandMotion:this.view.settings.enabled&&band&&a?{from:a.from,to:a.to,startAt:Date.now()-(now-a.start),duration:a.duration}:null};
   card.renderer.configure(this.view,cfg);card.renderer.tick(now,this.readClock?.(),this.frames%Math.max(1,n)===index);card.drawFailed=false;
   card.valueNode.hidden=n<=1;
   card.valueNode.style.opacity=centreOpacity;
   let readout=null;
   if(n>1&&band){
    const value=this.sample.phones.find(p=>p.id===id)?.proximity?.percent,text=Number.isFinite(value)?String(Math.round(value)):'–',projected=card.renderer.projectReadout();readout=bandReadout(band,size,viewScale);
    if(projected){readout.left=Math.max(2,Math.min(98,projected.x/9));readout.top=Math.max(3,Math.min(97,projected.y/9));}
    const key=[text,card.name,readout.left,readout.top,readout.fontSize].join('/');
    if(card.valueKey!==key){card.valueKey=key;card.valueNode.textContent=text;card.valueNode.setAttribute('aria-label',`${card.name||'Phone'} proximity ${text}`);Object.assign(card.valueNode.style,{left:readout.left+'%',top:readout.top+'%',fontSize:readout.fontSize+'px'});}
   }
   const namePlace=phoneNamePlacement({readout,size,viewScale,centreScale:presentation.centreScale,centre:card.renderer.projectReadout(true)});
   Object.assign(card.nameNode.style,{left:namePlace.left+'%',top:namePlace.top+'%',fontSize:namePlace.fontSize+'px',opacity:centreOpacity,transform:`translateX(-50%) scale(${arrival?.nameScale??1})`,transformOrigin:'center top'});
   card.nameNode.title=phone?.nameInferred ? card.name+' · inferred from announced hostname' : card.name||'Phone';
  }catch(error){card.drawFailed=true;this.errors++;if(this.errors<4)console.error('Circle drawing failed',error);}}
  const shownLinks=this.exchangeOverlay.draw(this.exchanges.active(now),now,rect,(id,packet,epoch)=>{
   const c=this.cards.get(id),p=c?.renderer.projectPacket(packet,epoch);if(!p)return null;
   const side=parseFloat(c.root.style.width),left=parseFloat(c.root.style.left),top=parseFloat(c.root.style.top);
   return {x:left+p.x*side/900,y:top+p.y*side/900,turnExit:c.renderer.turnExit};
  },reduced);
  this.stage.dataset.possibleExchanges=String(shownLinks);
  const first=this.cards.values().next().value;
  const targets=first?(this.joinQR.transition?this.qrTargets(first,n):[]):null;
  this.joinQR.frame(now,this.view.visuals,targets,matchMedia('(prefers-reduced-motion: reduce)').matches);
  this.studyFrame?.(now,this);
  this.frameFailed=false;
  const workMs=performance.now()-workStarted;this.health.work(workMs);this.workTimes.push(workMs);if(this.workTimes.length>240)this.workTimes.shift();
  if(now-(this.healthAt||0)>1000){this.healthAt=now;const t=this.times.slice().sort((a,b)=>a-b),mean=this.times.reduce((a,b)=>a+b,0)/this.times.length,work=this.workTimes.reduce((a,b)=>a+b,0)/this.workTimes.length,callback=this.callbackTimes.reduce((a,b)=>a+b,0)/this.callbackTimes.length;
   // Spend less on ordinary traffic first. Accepted notes, their timing and
   // the user's saved visual/audio settings are never changed by this budget.
   if(n<=1)this.backgroundLevel=1;
   else if(this.frames>180&&now-(this.qualityAt||0)>3000){this.qualityAt=now;const callbacks=this.callbackTimes.slice().sort((a,b)=>a-b);this.backgroundLevel=nextBackgroundLevel(this.backgroundLevel,{phones:n,frameMs:mean,workMs:work,callbackMs:callbacks[Math.floor(callbacks.length*.1)]});}
   Object.assign(this.stage.dataset,this.health.read(now));
   Object.assign(this.stage.dataset,{workMs:work.toFixed(2),callbackFps:(1000/callback).toFixed(1)});
   Object.assign(this.stage.dataset,{backgroundLevel:this.backgroundLevel.toFixed(2),musicScale:presentation.musicScale.toFixed(2),frames:String(this.frames),fps:(1000/mean).toFixed(1),frameP95:(t[Math.floor(t.length*.95)]||0).toFixed(1),stalls:String(t.filter(v=>v>250).length),errors:String(this.errors),placed:String([...this.cards.values()].reduce((n,c)=>n+(+c.root.dataset.placed||0),0))});
   this.onHealth?.(this.stage.dataset);
  }
 }
 notifyGuide(readings){
  if(!this.wantsGuide())return;
  try{this.onGuide?.(readings??this.guideReadings(),performance.now());}
  catch(error){if(!this.guideFailed)console.warn('Live guide unavailable',error);this.guideFailed=true;}
 }
 guideReadings(){
  return [...this.cards].map(([id,c])=>{const reading=c.renderer.guideReading();return {id,name:c.name,epoch:c.renderer.epoch,...reading,available:!this.feedUnavailable&&reading.available};});
 }
 guideAnchor(id){
  const card=this.cards.get(id);if(!card)return null;
  const p=card.renderer.guideAnchor(),r=card.root.getBoundingClientRect(),stage=this.stage.getBoundingClientRect();
  const sx=r.width/900,sy=r.height/900,nx=(p.outward?.x??0)/Math.max(.001,sx),ny=(p.outward?.y??0)/Math.max(.001,sy),length=Math.hypot(nx,ny)||1;
  return {x:r.left-stage.left+p.x*sx,y:r.top-stage.top+p.y*sy,outward:{x:nx/length,y:ny/length}};
 }
 note(event){if(validMusicEvent(event,Date.now())||validPianoNote(event,Date.now()))this.cards.get(event.phone)?.renderer.note(event);}
 clear(track,instrument){for(const c of this.cards.values())c.renderer.clear(track,instrument);}
 destroy(){this.disposed=true;clearTimeout(this.timer);cancelAnimationFrame(this.raf);this.notice.destroy();this.joinQR.destroy();this.joinFocus.entries.clear();this.exchanges.clear();this.exchangeOverlay.destroy();for(const c of [...this.cards.values(),...this.departures.values()])c.renderer.destroy();this.cards.clear();this.departures.clear();this.field.removeEventListener('click',this.click);this.field.remove();}
}
