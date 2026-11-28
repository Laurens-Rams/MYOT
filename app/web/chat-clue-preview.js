import {el} from './dom.js';
import {ChatCluePreview,clueValue} from './chat-clue-model.js';
import {InstagramDMPanel} from './instagram-dm-preview.js';

const names={text_send:'Text send',typing_pulse:'Typing pulse',voice_note:'Voice note',photo_like_send:'Photo-like send',media_upload:'Media upload',send_candidate:'Send-like exchange'};
const amount=n=>n>=1000?(n/1000).toFixed(1)+' kB':Math.round(n)+' B';
const age=t=>t<1?'now':t<60?Math.floor(t)+'s ago':Math.floor(t/60)+'m ago';
const textEstimate=v=>v.characters===null?'—':`≈${v.characters} chars`;
const textDetail=v=>v.status==='outside_range'?'Character estimate unavailable: exchange outside the tested range':
 v.status==='missing'?'Character estimate unavailable: missing exchange size':
 `Estimated ${v.characters} character${v.characters===1?'':'s'}${v.rawCharacters===0?' (display minimum 1; rule rounds to 0)':''}`;
export class ChatCluePanel{
 constructor(){
  this.model=new ChatCluePreview();this.rows=new Map();
  this.status=el('small',{class:'chat-clue-status'},'PREVIEW · NO SOUND');
  this.root=el('section',{class:'chat-clue-preview','aria-label':'Chat trigger preview'},this.status);
  for(const [kind,label]of Object.entries(names)){
   const dot=el('span',{class:'chat-clue-dot','aria-hidden':'true'}),title=el('span',{class:'chat-clue-name'},label),
    value=el('strong',{class:'chat-clue-value'},'—'),bar=el('span',{class:'chat-clue-level'}),
    rail=el('span',{class:'chat-clue-rail','aria-hidden':'true'},bar),when=el('span',{class:'chat-clue-when'},'Listening');
   const row=el('div',{class:'chat-clue-row','data-kind':kind,role:'group','aria-label':label},dot,title,value,rail,when);
   this.rows.set(kind,{row,title,value,bar,rail,when});this.root.append(row);
   if(kind==='typing_pulse'){
    this.typingReason=el('small',{},'Input unavailable');
    this.typingSummary=el('small',{class:'typing-pulse-summary'},'');
    this.typingTrail=el('span',{class:'typing-pulse-trail',role:'img','aria-label':'Actual typing clues in the last 30 seconds'});
    this.typingInfo=el('div',{class:'typing-evidence'},this.typingReason,this.typingTrail);
    this.root.append(this.typingInfo,this.typingSummary);
   }
   if(kind==='voice_note'){
    this.voiceReason=el('small',{},'Waiting for voice-note evidence');
    this.voiceTrail=el('span',{class:'typing-pulse-trail voice-note-trail',role:'img','aria-label':'Actual voice-note clues in the last 30 seconds'});
    this.voiceInfo=el('div',{class:'typing-evidence voice-note-evidence'},this.voiceReason,this.voiceTrail);
    this.root.append(this.voiceInfo);
   }
  }
  this.explanation=el('p',{class:'chat-clue-explanation'},'Characters are an estimate from encrypted traffic. Tested with 1–200 plain lowercase letters on one phone and chat; very short lengths overlap. Typing pulses are occasional, not per key. Voice-note marks: solid = recording-like, hollow = pause/stop-like. This is a tentative pattern from one phone/chat, not a microphone sensor; discard, send and final ending are not identified. Photo-like means a media upload; its contents are unknown.');
  this.history=el('ol',{class:'chat-clue-history','aria-label':'Recent chat clues'});
  this.filtered=el('p',{class:'chat-clue-filtered'});
  this.typingRecords=el('p',{class:'chat-clue-explanation'});
  this.root.append(this.explanation,this.history,this.filtered,this.typingRecords);
  this.whatsappRoot=el('div',{},...this.root.childNodes);
  this.instagram=new InstagramDMPanel();
  this.root.replaceChildren(this.whatsappRoot,this.instagram.root);
 }
 update(data,running,p){
  this.root.hidden=!p.showChatClues;
  const instagram=this.instagram.update(data,running,p);
  this.whatsappRoot.hidden=instagram.visible;
  const v=this.model.update(data,running,p);
  this.status.textContent=v.live?'TRIGGER PREVIEW · NO SOUND':'PREVIEW · '+v.reason.toUpperCase();
  this.root.dataset.live=String(v.live);
  for(const lane of v.lanes){
   const r=this.rows.get(lane.kind),e=lane.event;
   r.row.hidden=lane.kind==='voice_note'&&p.showVoiceNotes===false;
   r.row.dataset.flash=String(lane.flash);r.row.dataset.seen=String(!!e);
   r.row.dataset.recent=String(lane.kind==='typing_pulse'&&v.live&&v.typing.level>0);
   r.title.textContent=names[lane.kind];
   r.when.textContent=lane.flash?'Would trigger':e?age(lane.age):v.live?'Listening':'—';
   if(lane.kind==='typing_pulse'&&!lane.flash&&v.live&&v.typing.level>0)r.when.textContent='Recent';
   r.rail.hidden=!e||lane.value===null;
   r.value.textContent=lane.kind==='voice_note'?v.voice.label:e?(lane.kind==='text_send'?textEstimate(lane):lane.kind==='send_candidate'?amount(e.exchange_bytes):lane.kind==='typing_pulse'?'#'+lane.count:Math.round(lane.value)+' / 100'):'—';
   r.bar.style.width=(lane.value??0)+'%';
   if(lane.kind==='typing_pulse'){
    r.rail.hidden=!v.live;r.bar.style.width=(v.typing.level*100)+'%';
    r.rail.title='Recent typing evidence · inferred fade, not confidence or measured typing duration';
   }
   if(lane.kind==='voice_note'){
    r.rail.hidden=!v.live;r.bar.style.width=(v.voice.level*100)+'%';
    r.rail.title='Recent recording-like evidence · inferred fade, not recording duration or confidence';
   }
   const detail=e?lane.kind==='text_send'?`${textDetail(lane)} · ${Number.isFinite(e.exchange_bytes)?e.exchange_bytes+' encrypted outgoing bytes':'size unknown'} · tested on 1–200 lowercase letters in one phone/chat session; not an exact count. Bar reaches full at 200 estimated characters.`:
    lane.kind==='send_candidate'?`${amount(e.exchange_bytes)} encrypted outgoing exchange on an identified WhatsApp connection. Send-like, not a confirmed text send; no character estimate.`:
    lane.kind==='media_upload'?`${amount(e.upload_bytes)} outgoing on an observed WhatsApp media connection · file type unknown; not proof of delivery or a Send tap`:
    lane.kind==='typing_pulse'?`Possible recent typing · pulse ${lane.count} · not one pulse per letter or an exact typing start/stop`:
    lane.kind==='voice_note'?`${e.bytes} B encrypted control · ${v.voice.reason}. Same-connection context; start versus resume and pause versus final end are not decoded.`:
     `${amount(e.upload_bytes)} observed outgoing media traffic · strength ${lane.value.toFixed(1)} / 100 · ${amount(e.exchange_bytes)} send exchange · image type and original file size unknown`:
     lane.kind==='typing_pulse'?v.typing.reason:lane.kind==='voice_note'?v.voice.reason:`Waiting for a ${names[lane.kind].toLowerCase()} clue.`;
   r.row.title=detail;r.row.setAttribute('aria-label',`${names[lane.kind]}: ${r.when.textContent}. ${detail}`);
   if(lane.kind==='text_send')r.title.textContent=e&&lane.status!=='estimate'?'Text · uncalibrated':'Text · est.';
  }
  this.typingReason.textContent=v.typing.reason;
  this.typingSummary.textContent=!v.live?'No usable input · typing unknown':
   `${v.typing.pulses.length} pulse${v.typing.pulses.length===1?'':'s'} / 30 s · ${v.typing.age===null?'no clue yet':'last '+age(v.typing.age)} · not key presses`;
  this.typingInfo.title=v.typing.reason+(v.typing.age===null?'':` · last actual clue ${age(v.typing.age)}`);
  this.typingTrail.hidden=!p.showTypingPulses;
  this.typingTrail.replaceChildren(...v.typing.pulses.map(e=>el('i',{style:`left:${100*(1-e.age/30)}%`,title:`Actual clue ${age(e.age)}`})));
  this.typingTrail.setAttribute('aria-label',`${v.typing.pulses.length} actual typing clues in the last 30 seconds; newest at the right. These are not key presses.`);
  this.voiceInfo.hidden=p.showVoiceNotes===false;
  this.voiceReason.textContent=v.voice.reason;
  this.voiceInfo.title=v.voice.reason+' · solid marks: 43 B recording-like; hollow marks: 41 B pause/stop-like; newest at right';
  this.voiceTrail.hidden=p.showVoiceNotePulses===false;
  this.voiceTrail.replaceChildren(...v.voice.pulses.map(e=>el('i',{'data-kind':e.kind,style:`left:${100*(1-e.age/30)}%`,title:`${e.bytes} B ${e.kind==='recording'?'recording-like':'pause/stop-like'} clue ${age(e.age)}`})));
  this.voiceTrail.setAttribute('aria-label',`${v.voice.pulses.length} actual voice-note clues in the last 30 seconds, newest at right. Solid recording-like; hollow pause/stop-like. Not measured microphone start or end.`);
  this.typingRecords.textContent=v.typing.records.length?'Recent encrypted control records · '+v.typing.records.map(e=>`${e.direction==='up'?'↑':'↓'} ${e.bytes} B`).join(' · ')+'. Sizes only; typing, pause and voice-recording meanings are not decoded.':'';
  this.history.replaceChildren(...v.history.map(e=>{
   const estimate=e.kind==='text_send'?clueValue(e,p):null;
   return el('li',{title:estimate?textDetail(estimate):''},
    el('span',{},estimate?'Text · estimate':names[e.kind]),el('span',{},estimate?
     (estimate.characters===null?'Uncalibrated':textEstimate(estimate))+(Number.isFinite(e.exchange_bytes)?` · ${e.exchange_bytes} B`:''):
     (e.kind==='photo_like_send'||e.kind==='media_upload')?amount(e.upload_bytes)+' uploaded':e.kind==='send_candidate'?amount(e.exchange_bytes)+' · no character estimate':e.kind==='voice_note'?`${e.bytes} B · ${e.voice_kind==='voice_note_recording_pulse'?'recording-like':'pause/stop-like'}`:'Possible typing'),
    el('small',{},age((data.now_ms-e.emitted_ms)/1000)));
  }));
  this.history.hidden=!v.history.length;
  const c=v.counts;
  this.filtered.textContent=`${c.background||0} background pairs filtered · ${c.unconfirmed_typing||0} small writes without app confirmation · ${c.unconfirmed_media||0} larger exchanges without a matching upload.`;
 }
}
