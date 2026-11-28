import {EXHIBITION_PHONE_LIMIT} from '../exhibition-capacity.js';
import {qrModules,joinEase,qrJoinGrain,qrReturnGrain} from './join-qr-model.js';
import {CircleJoinInvite} from './join-invite.js';
import {paintJoinQR} from './join-qr-paint.js';
import {JoinScan,joinPassword} from './join-scan.js';
import {JoinTextMotion} from './join-text-motion.js';

// One small canvas on the existing frame loop. Dormant once a phone is present.
export class CircleJoinQR{
 constructor(field,readCode,onJoin){
  this.field=field;this.readCode=readCode;this.generation=0;this.nextTry=0;
  this.canvas=document.createElement('canvas');this.canvas.className='circle-join-grains';this.canvas.hidden=true;this.canvas.setAttribute('role','img');this.canvas.setAttribute('aria-label','Scan to join the exhibition Wi-Fi');
  this.caption=document.createElement('p');this.caption.className='circle-join-caption';this.caption.hidden=true;
  this.notice=document.createElement('section');this.notice.className='circle-join-notice';this.notice.hidden=true;this.notice.setAttribute('aria-label','Before you join');
  this.notice.innerHTML=`<h2>Before you join</h2><div class="circle-join-copy">
   <p>Your phone’s network activity becomes sound and visuals. App and activity labels are estimates, visible to everyone.</p>
   <p>Information visible to the Wi-Fi router is used. Encrypted messages, searches, passwords and media can’t be read. If the room microphone is enabled, a voice-note cue briefly plays filtered room sound. No traffic, audio or video recordings are saved.</p>
   </div>`;
  const toggle=()=>{this.scan.setStatic(!this.scan.still);this.invite.setStatic(this.scan.still);};
  this.scan=new JoinScan(toggle);
  this.control=document.createElement('div');this.control.className='circle-scan-centre';this.control.hidden=true;
  this.control.append(this.scan.button,this.scan.details);
  field.append(this.canvas,this.caption,this.notice,this.control);
  this.invite=new CircleJoinInvite(field.parentElement,this.notice.innerHTML,onJoin,toggle);
  this.textMotion=new JoinTextMotion(this.notice,field.parentElement);
 }
 async sync(sample,count,visuals){
  if(this.disposed)return;
  this.lastSync={sample,count,visuals};
  const network=sample.state==='connected'?sample.joinNetwork:null;
  // Take the departing text before reserving the sidebar changes the field size.
  if(count&&(this.shown||this.returning))this.textMotion?.setVisible(false,performance.now(),globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false);
  this.invite?.sync(sample,count,visuals,this.code);
  if((visuals.joinQR===false&&visuals.joinQRAfterJoin!==true)||!network){this.generation++;this.pending=false;this.network=null;this.code=null;this.model=null;this.shown=false;this.transition=this.returning=null;this.hide();return;}
  if(this.network!==network){this.generation++;this.pending=false;this.network=network;this.code=null;this.model=null;this.nextTry=0;this.hide();}
  if(visuals.joinQR===false){this.shown=false;this.transition=this.returning=null;this.hide();}
  if(count){
   if((this.shown||this.returning)&&!this.transition){this.transition={at:performance.now(),origins:this.drawn||this.origins||[],layout:this.layout};this.returning=null;this.shown=false;}
   if(visuals.joinQRAfterJoin!==true||count>=EXHIBITION_PHONE_LIMIT)return;
  }else{this.transition=null;if(visuals.joinQR===false)return;}
  if(this.model||this.pending||!this.readCode||performance.now()<this.nextTry)return;
  this.pending=true;const generation=++this.generation;
  try{
   const result=await this.readCode();if(generation!==this.generation||this.disposed)return;
   if(result.network!==network||!result.png)throw Error('Wi-Fi join code changed.');
   const image=new Image();image.src='data:image/png;base64,'+result.png;await image.decode();
   if(generation!==this.generation||this.disposed)return;
   const scratch=document.createElement('canvas');scratch.width=image.width;scratch.height=image.height;
   try{
    const ctx=scratch.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);this.model=qrModules(ctx.getImageData(0,0,image.width,image.height));
    this.code={network,model:this.model,src:image.src,password:joinPassword(result.png,network)};
    this.scan.setCode(this.code);this.layout=null;
    const latest=this.lastSync;this.invite?.sync(latest.sample,latest.count,latest.visuals,this.code);
   }finally{scratch.width=scratch.height=0;}
  }catch{if(generation===this.generation){this.model=null;this.nextTry=performance.now()+5000;}}
  finally{if(generation===this.generation)this.pending=false;}
 }
 hide(){this.control.hidden=true;if(!this.code)this.scan.setCode(null);this.canvas.hidden=this.caption.hidden=this.notice.hidden=true;}
 returnToQR(points,now){
  const origins=this.transition&&this.drawn?.length?this.drawn:points;
  this.transition=null;this.shown=false;
  this.returning={origins:origins||[],requestedAt:now,at:null};
 }
 numberOpacity(now,visuals,reducedMotion=false){
  if(!this.transition||visuals.joinQR===false||reducedMotion)return 1;
  if(this.transition.readyAt==null)return 0;
  return joinEase(((now-this.transition.readyAt)/1000-(visuals.qrJoinDuration??1.6))/.18);
 }
 frame(now,visuals,targets=null,reducedMotion=false){
  if(this.disposed)return;
  this.invite?.frame(now,reducedMotion);
  this.textMotion?.frame(now,reducedMotion);
  if(!this.model||visuals.joinQR===false){this.textMotion?.reset();this.hide();return;}
  const transition=this.transition;
  let returning=this.returning;
  if(targets&&!transition&&!returning){this.hide();return;}
  if(returning){returning.at??=now;if(reducedMotion||now-returning.at>=(visuals.qrJoinDuration??1.6)*1000){this.returning=returning=null;}}
  // Wait for a real number destination; never collapse modules into empty space.
  if(transition&&targets?.length&&transition.readyAt==null)transition.readyAt=now;
  const waiting=transition&&transition.readyAt==null;
  const age=transition&&!waiting?(now-transition.readyAt)/1000:0,duration=visuals.qrJoinDuration??1.6;
  if(transition&&(reducedMotion||age>=duration+.18)){this.transition=null;this.hide();return;}
  const rect=this.field.getBoundingClientRect(),width=rect.width,height=rect.height;
  if(width<1||height<1)return;
  const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(3000000/(width*height)));
  const w=Math.round(width*ratio),h=Math.round(height*ratio);if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}
  if(this.textMotion)this.textMotion.setVisible(!transition&&!returning,now,reducedMotion);
  else this.notice.hidden=!!transition||!!returning;
  const side=Math.min(visuals.qrSize??220,width*.75,height*.7);
  const layoutKey=[width,height,side].join(':');
  if(!transition&&(!this.layout||this.layout.key!==layoutKey)){
   const left=(width-side)/2,top=(height-side)/2,right=left+side+32,available=width-right-24;
   // The QR stays exactly centred. On narrow views the copy goes below it.
   const beside=available>=210,noticeWidth=beside?Math.min(560,available):Math.min(560,width-36);
   Object.assign(this.control.style,{left:left+'px',top:top+'px',width:side+'px'});
   this.control.hidden=!!returning;
   const detailsHeight=this.scan.details.offsetHeight||32;
   const noticeTop=beside?top+side*this.model.quiet/this.model.total:top+side+detailsHeight+14;
   Object.assign(this.notice.style,{left:(beside?right:(width-noticeWidth)/2)+'px',top:noticeTop+'px',width:noticeWidth+'px',maxHeight:Math.max(80,height-noticeTop-18)+'px'});
   this.notice.dataset.columns=noticeWidth>=460?'2':'1';
   this.layout={key:layoutKey,side,left,top};
  }
  const layout=transition?.layout||this.layout||{side,left:(width-side)/2,top:(height-side)/2};
  this.control.hidden=!!transition||!!returning;
  if(!this.control.hidden&&this.scan.still){
   this.shown=true;this.caption.hidden=this.canvas.hidden=true;return;
  }
  const ctx=this.canvas.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);this.canvas.hidden=false;
  const {left,top}=layout;
  const t=transition?joinEase(age/duration):0;
  ctx.globalAlpha=returning?joinEase((now-returning.at)/1000/duration):1-joinEase(Math.min(1,t*2));ctx.fillStyle='#06090f';ctx.fillRect(left,top,layout.side,layout.side);ctx.globalAlpha=1;
  this.caption.hidden=!waiting;this.caption.textContent=waiting?'Phone joined · waiting for signal':'';this.caption.style.top=(top+layout.side+6)+'px';

  const byId=new Map((targets||[]).map((p,i)=>[p.id??i,p]));
  if(transition&&targets?.length&&!transition.targetIds){
   const strokes=targets.filter(p=>p.onStroke!==false),destinations=strokes.length?strokes:targets;
   transition.targetIds=this.model.cells.map((_,i)=>{const p=destinations[Math.floor(i*destinations.length/this.model.cells.length)%destinations.length];return p.id??targets.indexOf(p);});
  }
  const {origins,drawn}=paintJoinQR(ctx,this.model,{left,top,side:layout.side,now,visuals,reducedMotion,settled:!transition&&!returning,record:true,
   mapPoint:transition||returning?(origin,i,cell)=>{
    const from=transition?.origins[i]||origin,dest=byId.get(transition?.targetIds?.[i])||(targets?.length?targets[i%targets.length]:origin);
    const backFrom=returning?.origins.length?returning.origins[Math.floor(i*returning.origins.length/this.model.cells.length)]:{x:width/2,y:height/2,size:1};
    return returning?qrReturnGrain(backFrom,origin,(now-returning.at)/1000,duration,cell.seed):!waiting?qrJoinGrain(from,dest,age,duration,cell.seed):null;
   }:null});
  this.drawn=drawn;
  if(!transition&&!returning){this.shown=true;this.origins=origins;}
  ctx.globalAlpha=1;
 }
 destroy(){this.disposed=true;this.generation++;this.invite?.destroy();this.textMotion?.destroy();this.control.remove();this.canvas.remove();this.caption.remove();this.notice.remove();this.model=null;this.code=null;}
}
