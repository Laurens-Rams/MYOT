// Display-only values. Nothing in this module emits an instrument event.
import {estimateTextCharacters,TEXT_LENGTH_MODEL} from './text-length-estimate.js';
import {VoiceNotePreview,voiceKey} from './voice-note-model.js';
import {VOICE_NOTE_TIMEOUT_MS} from './whatsapp-action-guard.js';
import {contextualWhatsAppSend,observedWhatsAppMedia} from './whatsapp-handover.js';
// Legacy text references remain readable so existing saved settings need no migration.
export const CHAT_DEFAULTS=Object.freeze({showChatClues:true,chatFlashSeconds:1.2,chatHistorySeconds:60,
 textLowBytes:480,textHighBytes:1280,photoHighKB:256,typingFadeSeconds:12,showTypingPulses:true,
 showVoiceNotes:true,showVoiceNotePulses:true,voiceFadeSeconds:VOICE_NOTE_TIMEOUT_MS/1000});
export const CHAT_KINDS=['text_send','typing_pulse','photo_like_send','send_candidate','media_upload'];
const clamp=x=>Math.max(0,Math.min(1,x));
export function clueValue(event,p=CHAT_DEFAULTS){
 if(event?.kind==='text_send'){
  const estimate=estimateTextCharacters(event.exchange_bytes);
  return {...estimate,value:estimate.characters===null?null:clamp(estimate.characters/TEXT_LENGTH_MODEL.maxCharacters)*100,bytes:event.exchange_bytes};
 }
 if(event?.kind==='photo_like_send'||observedWhatsAppMedia(event))return {value:clamp(event.upload_bytes/(p.photoHighKB*1000))*100,bytes:event.upload_bytes};
 if(event?.kind==='send_candidate')return {value:null,bytes:event.exchange_bytes,characters:null,rawCharacters:null,status:'not_calibrated'};
 return {value:null,bytes:event?.exchange_bytes||0};
}
export class ChatCluePreview{
 constructor(){this.stream=null;this.resets=null;this.cursor=0;this.live=false;this.lastNow=-Infinity;this.flashes=new Map();this.voice=new VoiceNotePreview();}
 update(data,running,p){
  const clues=data?.chat_clues,now=data?.now_ms;
  const live=!!(running&&data?.stream_id&&['active','held','waiting'].includes(data.state)&&clues?.usable&&Number.isFinite(now));
  const seed=!this.live||data?.stream_id!==this.stream||clues?.resets!==this.resets||now<this.lastNow;
  if(seed||!live)this.flashes.clear();
  const voice=this.voice.update(data,live,p);
  const events=(clues?.events||[]).filter(e=>CHAT_KINDS.includes(e.kind)&&Number.isFinite(e.emitted_ms)&&e.emitted_ms<=now&&Number.isFinite(e.id)
   &&(e.kind!=='send_candidate'||contextualWhatsAppSend(e))
   &&(e.kind!=='media_upload'||observedWhatsAppMedia(e))
   &&!(e.kind==='typing_pulse'&&voice.typingKeys.has(voiceKey(e))));
  if(live&&!seed)for(const e of events){
   if(e.id>this.cursor&&now-e.emitted_ms<=1500)this.flashes.set(e.kind,{id:e.id,until:e.emitted_ms+p.chatFlashSeconds*1000});
  }
  this.cursor=live?Math.max(seed?0:this.cursor,clues.sequence||0,...events.map(e=>e.id)):0;
  this.stream=data?.stream_id;this.resets=clues?.resets;this.live=live;this.lastNow=now;
  const recent=live?events.filter(e=>now-e.emitted_ms<=p.chatHistorySeconds*1000):[];
  const typingEvents=live?events.filter(e=>e.kind==='typing_pulse'):[],lastTyping=typingEvents.at(-1);
  const typingAge=lastTyping?(now-lastTyping.emitted_ms)/1000:null;
  const typingLevel=typingAge===null?0:clamp(1-typingAge/(p.typingFadeSeconds||12));
  const evidence=clues?.typing_evidence,filter=evidence?.last_filter;
  const filteredRecently=live&&filter&&now>=filter.emitted_ms&&now-filter.emitted_ms<3000;
  const typingReason=!live?'Input unavailable':typingLevel>0?'Recent typing evidence · inferred':
   evidence?.broken_connections?'Record gap · evidence withheld':
   evidence&&evidence.associated_connections===0?'Connection not yet identified':
   filteredRecently?filter.reason:'No recent typing clue';
  const pulseTrail=typingEvents.filter(e=>now-e.emitted_ms<=30000).map(e=>({id:e.id,age:(now-e.emitted_ms)/1000}));
  return {live,reason:!running?'Reception stopped':!clues?'Waiting for updated receiver':!live?'Waiting for usable input':'Preview only · no sound',
   typing:{level:typingLevel,age:typingAge,reason:typingReason,pulses:pulseTrail,
    records:(evidence?.records||[]).filter(e=>live&&now>=e.emitted_ms&&now-e.emitted_ms<30000).slice(-8)},
   voice,counts:clues?.counts||{},history:[...recent,...(p.showVoiceNotes===false?[]:voice.history)].sort((a,b)=>a.emitted_ms-b.emitted_ms).slice(-8).reverse(),
   lanes:CHAT_KINDS.map(kind=>{
    const e=recent.filter(e=>e.kind===kind).at(-1),flash=this.flashes.get(kind);
    return {kind,event:e||null,age:e?(now-e.emitted_ms)/1000:null,
     flash:!!(live&&e&&flash?.id===e.id&&now<flash.until),count:Math.max(0,(clues?.counts?.[kind]||0)-(kind==='typing_pulse'?(voice.counts.pause_pulses||0):0)),
     ...clueValue(e,p)};
   }).concat(voice.lane)};
 }
}
