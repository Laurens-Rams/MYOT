// Presentation health, independent of packet volume or inferred phone actions.
export const RECOVERY_DELAY_MS=900;
export const RECOVERY_CLEAR_MS=700;
export const SOURCE_STALE_MS=2500;
export class RecoveryState{
 constructor(){this.pending='';this.since=0;this.visible='';}
 show(reason,now){this.pending=this.visible=reason;this.since=now-RECOVERY_DELAY_MS;}
 update(reason,now){
  if(reason!==this.pending){this.pending=reason;this.since=now;}
  if(now-this.since>=(reason?RECOVERY_DELAY_MS:RECOVERY_CLEAR_MS))this.visible=reason;
  return this.visible;
 }
}
export function recoveryReason({feedUnavailable=false,phones=[]}={}){
 if(feedUnavailable)return 'Reconnecting…';
 if(phones.some(p=>p.graphics))return 'Restoring the display…';
 if(phones.some(p=>p.state==='waiting'||p.stale))return 'Waiting for the live feed…';
 if(phones.some(p=>p.state==='catching up'))return 'Catching up…';
 return '';
}
// Retries share the existing frame loop. Backoff prevents a bad driver from
// allocating new contexts every frame; a healthy run resets the delay.
export class SceneRetry{
 constructor(){this.at=0;this.failures=0;this.failed=false;this.healthyAt=null;}
 fail(now){this.failed=true;this.healthyAt=null;this.at=now+Math.min(30000,1500*2**Math.min(5,this.failures++));}
 due(now){return this.failed&&now>=this.at;}
 success(now){this.failed=false;if(this.healthyAt===null)this.healthyAt=now;if(now-this.healthyAt>10000)this.failures=0;}
}
