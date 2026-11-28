import {EXHIBITION_PHONE_LIMIT} from '../exhibition-capacity.js';
import {el} from '../dom.js';
import {paintJoinQR} from './join-qr-paint.js';
import {joinEase} from './join-qr-model.js';
import {JoinScan} from './join-scan.js';
import {WaitingPhones} from './waiting-phones.js';

export const JOIN_INVITE_DELAY=10000;
export const JOIN_INVITE_FADE=600;
export const JOIN_INVITE_FPS=30;
// One small canvas, driven by the existing Circle frame loop. No extra timers.
export class CircleJoinInvite{
 constructor(stage,noticeHTML,onJoin,toggle){
  this.stage=stage;this.host=stage.parentElement||stage;this.dirty=true;this.frames=0;
  this.waiting=new WaitingPhones(onJoin);
  this.scan=new JoinScan(toggle||(()=>this.setStatic(!this.scan.still)));
  this.root=el('aside',{class:'circle-join-side',hidden:true,'aria-label':'Join with another phone'},
   this.intro=el('div',{class:'circle-join-side-intro'},
    this.count=el('p',{class:'circle-join-side-count'}),this.waiting.root),
   this.canvas=el('canvas',{role:'img','aria-label':'Scan to join the exhibition Wi-Fi'}),
   this.scan.button,this.notice=el('div',{class:'circle-join-side-notice'},this.scan.details));
  const copy=el('div');copy.innerHTML=noticeHTML;this.notice.append(copy);stage.append(this.root);
  if(globalThis.ResizeObserver){this.resize=new ResizeObserver(()=>{this.side=0;this.dirty=true;});this.resize.observe(this.root);}
 }
 sync(sample,count,visuals,code,now=performance.now()){
  const network=sample.state==='connected'?sample.joinNetwork:null;
  const waiting=sample.waitingPhones||[];
  this.waiting.sync(waiting,count>=EXHIBITION_PHONE_LIMIT,sample.state==='connected');
  this.hasWaiting=waiting.length>0;
  if(!count){this.joinedAt=null;this.joinedNetwork=null;}
  else if(this.joinedAt==null||network&&network!==this.joinedNetwork){this.joinedAt=now;this.joinedNetwork=network;}
  const available=!!network&&code?.network===network&&!!code?.model;
  const sidebarEnabled=visuals.showJoinSidebar!==false;
  const full=count>=EXHIBITION_PHONE_LIMIT,showQR=sidebarEnabled&&visuals.joinQRAfterJoin===true&&count>0&&!!network&&(available||full),eligible=sidebarEnabled&&(showQR||this.hasWaiting);
  const model=showQR&&!full?code.model:null;
  const background=this.host.style.getPropertyValue?.('--cg-circle-background')?.trim()||'#06090f';
  if(this.model!==model||this.visuals!==visuals||this.background!==background)this.dirty=true;
  this.model=model;this.visuals=visuals;this.background=background;this.eligible=eligible;
  // Reserve the column during the entrance, so the later fade never resizes it.
  if(eligible){this.stage.dataset.joinSidebar='true';this.host.dataset.circleJoinSidebar='true';}
  else{delete this.stage.dataset.joinSidebar;delete this.host.dataset.circleJoinSidebar;this.root.hidden=true;this.revealAt=null;}
  this.scan.setCode(model?code:null);this.scan.button.hidden=!model;
  this.canvas.hidden=!model||!!this.scan.still;
  if(!model)this.canvas.width=this.canvas.height=0;
  if(!eligible)return;
  if(model)this.root.style.setProperty('--circle-join-inset',`${100*model.quiet/model.total}%`);
  this.notice.hidden=!showQR;this.root.dataset.waitingOnly=String(!showQR);
  this.count.textContent=`${Math.min(EXHIBITION_PHONE_LIMIT,count)} of ${EXHIBITION_PHONE_LIMIT} phones joined`;
 }
 setStatic(on){
  this.scan.setStatic(on);this.canvas.hidden=!this.model||on;this.dirty=true;
 }
 frame(now,reducedMotion=false){
  if(this.disposed||!this.eligible||document.hidden||!this.hasWaiting&&now-this.joinedAt<JOIN_INVITE_DELAY)return;
  if(this.revealAt==null){this.revealAt=now;this.root.hidden=false;this.side=0;this.dirty=true;}
  const opacity=reducedMotion?1:joinEase((now-this.revealAt)/JOIN_INVITE_FADE);
  if(this.opacity!==opacity){this.root.style.opacity=opacity;this.opacity=opacity;}
  if(!this.model||this.scan.still)return;
  if(this.pixelRatio!==(globalThis.devicePixelRatio||1)){this.pixelRatio=globalThis.devicePixelRatio||1;this.dirty=true;}
  if(this.reduced!==reducedMotion){this.reduced=reducedMotion;this.dirty=true;}
  if(!this.dirty&&(reducedMotion||now+.1<this.nextFrame))return;
  this.side ||= this.root.getBoundingClientRect().width;
  if(this.side<1)return;
  const pixels=Math.min(384,Math.ceil(this.side*Math.min(globalThis.devicePixelRatio||1,2)));
  if(this.canvas.width!==pixels||this.canvas.height!==pixels)this.canvas.width=this.canvas.height=pixels;
  const ctx=this.canvas.getContext('2d');ctx.setTransform(pixels/this.side,0,0,pixels/this.side,0,0);ctx.clearRect(0,0,this.side,this.side);
  paintJoinQR(ctx,this.model,{side:this.side,now,visuals:this.visuals,reducedMotion,background:this.background});
  this.nextFrame=now+1000/JOIN_INVITE_FPS;this.dirty=false;this.frames++;
 }
 destroy(){this.disposed=true;this.resize?.disconnect();delete this.stage.dataset.joinSidebar;delete this.host.dataset.circleJoinSidebar;this.canvas.width=this.canvas.height=0;this.model=null;this.root.remove();}
}
