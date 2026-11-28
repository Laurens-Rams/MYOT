// Display-only: a possible reaction is not an observed Like or a sound receipt.
import {applyAppOpeningGuard} from './app-opening-policy.js';
export const REACTION_NOTE='Experimental Like-like exchange. It matched two of three development attempts; Like, Unlike and other actions are not independently distinguished.';
export class InstagramReactionPreview {
 constructor(){this.live=false;this.cursor=0;this.until=-Infinity;}
 update(data,running,p={}){
  data=applyAppOpeningGuard(data);
  const source=data?.chat_clues?.instagram_reaction_evidence,now=data?.now_ms;
  const live=!!(running&&data?.stream_id&&data.chat_clues?.usable&&source?.usable&&Number.isFinite(now)&&['active','held','waiting'].includes(data.state)&&data.capture_health?.capture_ready!==false&&data.reader_recovery?.state!=='recovering');
  const epoch=`${data?.stream_id}|${data?.chat_clues?.resets}|${source?.resets}`;
  const continuous=live&&this.live&&epoch===this.epoch&&now>=this.now&&now-this.now<=1500;
  const events=(source?.events||[]).filter(e=>e.kind==='reaction_candidate'&&Number.isInteger(e.id)&&Number.isFinite(e.emitted_ms)&&e.emitted_ms<=now);
  const fresh=events.filter(e=>continuous&&e.id>this.cursor&&now-e.emitted_ms<=1500).at(-1);
  if(!continuous)this.until=-Infinity;
  if(fresh){this.flashId=fresh.id;this.until=fresh.emitted_ms+(p.chatFlashSeconds||1.2)*1000;}
  this.cursor=Math.max(0,source?.sequence||0,...events.map(e=>e.id));this.live=live;this.epoch=epoch;this.now=now;
  const event=live?events.filter(e=>now-e.emitted_ms<=(p.chatHistorySeconds||60)*1000).at(-1):null;
  const on=!!(event&&event.id===this.flashId&&now<this.until),age=event?(now-event.emitted_ms)/1000:null;
  return {available:live,on,event,age,count:source?.sequence||0,title:REACTION_NOTE,
   detail:!live?'Waiting':on?'Possible':event?Math.floor(age)+'s ago':'No match'};
 }
}
