import {RecoveryState} from './recovery-state.js';
export class RecoveryNotice{
 constructor(stage){
  this.stage=stage;this.state=new RecoveryState();this.lastPulse=-Infinity;
  this.root=document.createElement('div');this.root.className='circle-recovery';
  this.message=document.createElement('span');this.message.className='circle-recovery-message';this.message.setAttribute('role','status');this.message.setAttribute('aria-live','polite');
  this.watchdog=document.createElement('span');this.watchdog.className='circle-recovery-watchdog';this.watchdog.textContent='Refreshing the display…';this.watchdog.setAttribute('aria-hidden','true');
  this.root.append(this.message,this.watchdog);stage.append(this.root);
 }
 frame(now,reason=''){
  if(this.lastFrame!==undefined&&now-this.lastFrame>1500){
   this.resumingUntil=now+1800;
   if(!reason)this.state.show('Resuming…',now);
  }
  this.lastFrame=now;
  const text=this.state.update(reason||(now<this.resumingUntil?'Resuming…':''),now);
  if(text!==this.text){this.text=text;this.message.textContent=text;this.root.dataset.visible=String(!!text);this.stage.dataset.recovery=text;}
  // Arm an opacity-only compositor animation ahead of time. It can reveal
  // the notice if JS stops responding; no worker or competing render loop.
  if(now-this.lastPulse>=400){this.lastPulse=now;this.animation?.cancel();this.animation=this.watchdog.animate?.([{opacity:0},{opacity:0,offset:.85},{opacity:1}],{duration:2000,fill:'forwards'});}
 }
 destroy(){this.animation?.cancel();this.root.remove();delete this.stage.dataset.recovery;}
}
