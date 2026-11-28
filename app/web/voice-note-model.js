// Display only. The shared receiver supplies the interpretation; no audio route.
import {WhatsAppActionGuard,VOICE_NOTE_TIMEOUT_MS} from './whatsapp-action-guard.js';
const kinds=new Set(['voice_note_recording_pulse','voice_note_pause_pulse']);
export const voiceKey=e=>`${e.message_flow}|${e.packet}|${e.start_ms}`;
export class VoiceNotePreview{
 constructor(){this.guard=new WhatsAppActionGuard();this.stream=null;this.resets=null;this.cursor=0;this.live=false;this.now=-Infinity;this.flash=null;}
 update(data,live,p){
  data=this.guard.update(data);
  const source=data?.chat_clues?.voice_note_evidence,now=data?.now_ms;
  const ready=!!(live&&source?.schema==='voice-note-clues-v1');
  const seed=!this.live||this.stream!==data?.stream_id||this.resets!==data?.chat_clues?.resets||now<this.now;
  if(seed||!ready)this.flash=null;
  const all=(source?.events||[]).filter(e=>kinds.has(e.kind)&&Number.isFinite(e.id)&&Number.isFinite(e.start_ms)&&Number.isFinite(e.emitted_ms)&&e.emitted_ms<=now);
  if(ready&&!seed)for(const e of all)if(e.id>this.cursor&&now-e.emitted_ms<=1500&&!Number.isFinite(e.interrupted_ms))
   this.flash={id:e.id,until:e.emitted_ms+p.chatFlashSeconds*1000};
  this.cursor=ready?Math.max(seed?0:this.cursor,source.sequence||0,...all.map(e=>e.id)):0;
  this.stream=data?.stream_id;this.resets=data?.chat_clues?.resets;this.now=now;this.live=ready;
  const recent=ready?all.filter(e=>now-e.emitted_ms<=p.chatHistorySeconds*1000):[],last=recent.at(-1);
  const active=source?.last,age=active?(now-active.emitted_ms)/1000:null;
  const state=ready&&active&&age>=0&&now>=active.start_ms&&now-active.start_ms<VOICE_NOTE_TIMEOUT_MS?source.state:ready&&source.state==='ambiguous'?'ambiguous':'unknown';
  const level=state==='recording_like'&&age!==null?Math.max(0,1-age/Math.min(VOICE_NOTE_TIMEOUT_MS/1000,p.voiceFadeSeconds||15)):0;
  const reason=!live?'Input unavailable':!source?'Waiting for updated receiver':state==='recording_like'?'Recent recording-like evidence · inferred':
   state==='pause_like'?'Pause / stop-like clue · final ending unknown':state==='ambiguous'?'Several chat connections · state uncertain':
   !source.aligned_connections?'Connection not yet identified':'No recent voice-note evidence · ending unknown';
  return {state,reason,level,label:state==='recording_like'?'Recording?':state==='pause_like'?'Pause/stop?':state==='ambiguous'?'Uncertain':'—',
   counts:source?.counts||{},history:recent.map(e=>({...e,voice_kind:e.kind,kind:'voice_note'})),
   typingKeys:new Set(ready?(source.reclassified_typing||[]).map(voiceKey):[]),
   pulses:ready?all.filter(e=>now-e.emitted_ms<=30000).map(e=>({id:e.id,age:(now-e.emitted_ms)/1000,
    kind:e.kind==='voice_note_recording_pulse'?'recording':'pause',bytes:e.bytes})):[],
   lane:{kind:'voice_note',event:last?{...last,voice_kind:last.kind,kind:'voice_note'}:null,
    age:last?(now-last.emitted_ms)/1000:null,value:level*100,
    flash:!!(ready&&last&&this.flash?.id===last.id&&now<this.flash.until)}};
 }
}
