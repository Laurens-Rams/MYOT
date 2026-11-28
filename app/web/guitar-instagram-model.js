import {transformVoicing} from './guitar-transform-model.js';
import {applyAppOpeningGuard} from './app-opening-policy.js';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const GUITAR_INSTAGRAM_KEY='airfield-guitar-instagram-v1';
export const INSTAGRAM_GUITAR_ACTIONS=['typing','send','receive','like','share'];
export function guitarInstagramSettings(value={}){return {enabled:value.enabled!==false,reaction:value.reaction===true,level:Number.isFinite(value.level)?clamp(value.level,0,2):.75,packets:value.packets!==false,packetLevel:Number.isFinite(value.packetLevel)?clamp(value.packetLevel,0,2):.65};}
export function loadGuitarInstagram(){try{return guitarInstagramSettings(JSON.parse(localStorage.getItem(GUITAR_INSTAGRAM_KEY)||'{}'));}catch{return guitarInstagramSettings();}}
export function saveGuitarInstagram(patch){const value=guitarInstagramSettings({...loadGuitarInstagram(),...patch});localStorage.setItem(GUITAR_INSTAGRAM_KEY,JSON.stringify(value));return value;}

// Text and the opt-in social candidate have independent cursors. A generic
// exchange is never promoted to Like or Share by this musical consumer.
export class InstagramGuitarGate {
 constructor(source='instagram_dm_evidence',kinds=['typing','send','receive']){this.source=source;this.kinds=kinds;this.identity=null;this.cursor=0;this.clock=-Infinity;this.changed=-Infinity;this.live=false;this.lastTyping=-Infinity;}
 update(data,active,identity,now){
  data=applyAppOpeningGuard(data);
  const source=data?.chat_clues?.[this.source],t=data?.now_ms,key=`${identity}|${data?.stream_id}|${this.source}|${source?.resets}`;
  if(t!==this.clock||key!==this.identity)this.changed=now;
  const live=!!(active&&data?.stream_id&&data.chat_clues?.usable&&source?.usable&&data.capture_health?.capture_ready!==false&&data.reader_recovery?.state!=='recovering'&&Number.isFinite(t)&&now-this.changed<.9&&['active','held','waiting'].includes(data.state));
  const reset=!this.live||!live||key!==this.identity||t<this.clock||t-this.clock>1500;
  const all=(source?.events||[]).filter(e=>Number.isInteger(e.id)&&Number.isFinite(e.emitted_ms)&&e.emitted_ms<=t);
  const events=live&&!reset?all.filter(e=>e.id>this.cursor&&t-e.emitted_ms<=1500&&this.kinds.includes(e.kind)):[];
  this.cursor=live?Math.max(reset?0:this.cursor,source.sequence||0,...all.map(e=>e.id)):0;
  if(reset)this.lastTyping=-Infinity;
  this.identity=key;this.clock=t;this.live=live;
  const rank=e=>e.kind==='send'?3:e.kind==='receive'?2:1;
  const event=events.sort((a,b)=>rank(a)-rank(b)||a.emitted_ms-b.emitted_ms||a.id-b.id).at(-1);
  if(!event||event.kind==='typing'&&now-this.lastTyping<.45)return {live,reset,cue:null};
  if(event.kind==='typing')this.lastTyping=now;
  return {live,reset,cue:{type:event.kind,id:`${key}:${event.id}`,sourceMs:event.emitted_ms,sourceAgeMs:t-event.emitted_ms}};
 }
}

export class InstagramReactionGate extends InstagramGuitarGate {
 constructor(){super('instagram_reaction_evidence',['reaction_candidate']);}
 update(...args){const result=super.update(...args);if(result.cue)result.cue={...result.cue,type:'like',experimental:true};return result;}
}

// Short finite phrases, all in the shared chord. No scheduler, scrolling credit,
// character estimate or activity inferred from the duration of these notes.
export function instagramGuitarPhrase(type,music={},harmony=null,position=.5,variation=0){
 if(!INSTAGRAM_GUITAR_ACTIONS.includes(type))return [];
 const chord=transformVoicing(music,harmony),shift=position<.2?-12:position>.85?12:0;
 const n=(i,octave=0)=>clamp(chord[i%chord.length]+shift+octave,28,88);
 const note=(slot,delay,duration,gain,pan=0,octave=0)=>({note:n(slot,octave),delay,duration,gain,pan});
 const turn=Math.abs(variation)%3;
 // Keep action gestures above the broad scroll brush, including far/heavy.
 // Octave transposition retains the shared chord instead of adding a melody.
 const upper=12-shift;
 if(type==='typing')return [note(2+turn,0,.20,.44,-.24,upper),note(3+turn,.105,.24,.36,.24,upper),note(2+(turn+1)%3,.24,.43,.46,0,upper)];
 if(type==='send')return [note(1,0,1.45,.42,-.55,upper),note(2,.07,1.6,.42,-.3,upper),note(3,.15,1.8,.44,0,upper),note(4,.24,2.1,.44,.3,upper),note(5,.35,2.5,.48,.55,upper),note(3,.39,2.45,.36,-.18,upper)];
 if(type==='receive')return [note(5,0,1.3,.25,.3),note(3,.24,1.8,.28,-.2),note(2,.44,2,.23,0)];
 if(type==='like')return [note(4,0,1.6,.62,-.28,upper),note(5,.055,2.15,.56,.28,upper)];
 return [note(1,0,1.6,.25,-.6),note(2,.075,1.7,.27,-.35),note(3,.15,1.8,.29,0),note(4,.225,2.2,.28,.35),note(5,.30,2.6,.28,.6),note(3,.7,1.8,.20,.25),note(5,.86,2,.22,-.25)];
}
