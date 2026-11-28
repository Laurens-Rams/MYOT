import {videoCandidate} from './piano-video.js';
import {WhatsAppActionGuard} from './whatsapp-action-guard.js';
import {VoiceNotePreview,voiceKey} from './voice-note-model.js';
import {CHAT_DEFAULTS} from './chat-clue-model.js';
import {contextualWhatsAppSend,observedWhatsAppMedia} from './whatsapp-handover.js';
import {estimateTextCharacters} from './text-length-estimate.js';

// Receiver-owned inferred events only. Packet volume never manufactures typing.
export class WhatsAppCueGate {
 constructor(){this.guard=new WhatsAppActionGuard();this.voice=new VoiceNotePreview();this.cursor=0;this.live=false;this.clock=-Infinity;this.changed=-Infinity;this.identity=null;}
 update(data,active,identity,now,options={}){
  data=this.guard.update(data);
  const source=data?.chat_clues,t=data?.now_ms;
  const key=`${identity}|${data?.stream_id}|${source?.resets}`;
  if(t!==this.clock||key!==this.identity)this.changed=now;
  const live=!!(active&&data?.stream_id&&source?.usable&&Number.isFinite(t)&&now-this.changed<.9&&['active','held','waiting'].includes(data.state));
  const reset=!this.live||!live||key!==this.identity||t<this.clock||t-this.clock>1500;
  const voice=this.voice.update(data,live,CHAT_DEFAULTS);
  const all=(source?.events||[]).filter(e=>Number.isFinite(e.id));
  const events=live&&!reset?all.filter(e=>e.id>this.cursor&&Number.isFinite(e.emitted_ms)&&e.emitted_ms<=t&&t-e.emitted_ms<=1500&&
   (e.kind==='text_send'||e.kind==='photo_like_send'||observedWhatsAppMedia(e)||contextualWhatsAppSend(e)||e.kind==='typing_pulse'&&!voice.typingKeys.has(voiceKey(e)))):[];
  this.cursor=live?Math.max(reset?0:this.cursor,source.sequence||0,...all.map(e=>e.id)):0;
  this.identity=key;this.clock=t;this.live=live;
  // A delivered batch is one response, never a catch-up cascade. A send/photo
  // wins over an accompanying typing pulse from the same delivery.
  const rank=e=>e.kind==='photo_like_send'||observedWhatsAppMedia(e)?3:e.kind==='typing_pulse'?1:2;
  const e=events.sort((a,b)=>rank(a)-rank(b)||a.emitted_ms-b.emitted_ms||a.id-b.id).at(-1);
  return {live,reset,cue:e?{id:`${key}:${e.id}`,type:e.kind==='typing_pulse'?'typing':(e.kind==='photo_like_send'||observedWhatsAppMedia(e))?(videoCandidate(e,options)?'video':'photo'):'send',
   bytes:e.kind==='send_candidate'?undefined:(e.kind==='photo_like_send'||observedWhatsAppMedia(e))?e.upload_bytes:e.exchange_bytes,
   characters:e.kind==='text_send'&&e.character_estimate_eligible!==false?estimateTextCharacters(e.exchange_bytes).characters:null,
   sourceKind:e.kind,sourceMs:e.emitted_ms,sourceAgeMs:t-e.emitted_ms}:null};
 }
}
