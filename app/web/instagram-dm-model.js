// Instagram-only display state; never calls sound or instrument APIs.
import {instagramCallContext,metaCallCues} from './instagram-activity-model.js';
import {applyAppOpeningGuard} from './app-opening-policy.js';
export const INSTAGRAM_DM_KINDS=['typing','send','receive'];
export class InstagramDMPreview{
 constructor(){this.stream=null;this.resets=null;this.cursor=0;this.now=-Infinity;this.live=false;this.flashes=new Map();this.visible=false;}
 update(data,running,p={}){
  data=applyAppOpeningGuard(data);
  const source=data?.chat_clues?.instagram_dm_evidence,now=data?.now_ms;
  const live=!!(running&&data?.stream_id&&['active','held','waiting'].includes(data.state)&&data?.chat_clues?.usable&&source?.usable&&Number.isFinite(now));
  const seed=!this.live||this.stream!==data?.stream_id||this.resets!==source?.resets||now<this.now;
  if(seed||!live)this.flashes.clear();
  const events=(source?.events||[]).filter(e=>INSTAGRAM_DM_KINDS.includes(e.kind)&&Number.isFinite(e.id)&&Number.isFinite(e.emitted_ms)&&e.emitted_ms<=now);
  if(live&&!seed)for(const e of events)if(e.id>this.cursor&&now-e.emitted_ms<=1500)this.flashes.set(e.kind,{id:e.id,until:e.emitted_ms+(p.chatFlashSeconds||1.2)*1000});
  this.cursor=live?Math.max(seed?0:this.cursor,source.sequence||0,...events.map(e=>e.id)):0;
  this.stream=data?.stream_id;this.resets=source?.resets;this.now=now;this.live=live;
  const recent=live?events.filter(e=>now-e.emitted_ms<=(p.chatHistorySeconds||60)*1000):[];
  const last=recent.at(-1),waLast=Math.max(-Infinity,...(data?.chat_clues?.events||[]).filter(e=>Number.isFinite(e.emitted_ms)&&e.emitted_ms<=now).map(e=>e.emitted_ms));
  const idle=data?.inactivity||data?.bins?.at(-1)?.inactivity;
  const instagramContext=data?.selected==='instagram'||(data?.selected==='neutral'&&idle?.service==='instagram')||
    (metaCallCues(data,running).call.on && instagramCallContext(data,this.visible?'Instagram':null));
  if(live||data?.selected)this.visible=instagramContext||!!(last&&now-last.emitted_ms<30000&&last.emitted_ms>=waLast);
  const pulses=recent.filter(e=>e.kind==='typing'&&now-e.emitted_ms<30000);
  const typing=recent.filter(e=>e.kind==='typing').at(-1);
  const level=typing?Math.max(0,1-(now-typing.emitted_ms)/((p.typingFadeSeconds||12)*1000)):0;
  return {live,visible:this.visible,level,typingAge:typing?(now-typing.emitted_ms)/1000:null,pulses:pulses.map(e=>({id:e.id,age:(now-e.emitted_ms)/1000})),
   reason:!running?'Reception stopped':!data?.stream_id?(data?.reason||'Join this phone to start its activity view.'):!source?'Waiting for updated receiver':!live?'Input unavailable · activity unknown':source.reason,
   history:recent.slice(-6).reverse(),lanes:INSTAGRAM_DM_KINDS.map(kind=>{
    const event=recent.filter(e=>e.kind===kind).at(-1),flash=this.flashes.get(kind);
    return {kind,event:event||null,count:source?.counts?.[kind]||0,age:event?(now-event.emitted_ms)/1000:null,
     flash:!!(live&&event&&flash?.id===event.id&&now<flash.until)};
   })};
 }
}
