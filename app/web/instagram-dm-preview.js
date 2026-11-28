import {el} from './dom.js';
import {InstagramDMPreview} from './instagram-dm-model.js';
import {InstagramReactionPreview,REACTION_NOTE} from './instagram-reaction-model.js';
import {instagramCueNotes, instagramTrafficCues, metaCallCues} from './instagram-activity-model.js';
const names={send:'Text send',typing:'Typing pulse',receive:'Text receive'};
const age=t=>t<1?'now':t<60?Math.floor(t)+'s ago':Math.floor(t/60)+'m ago';
const amount=n=>Number.isFinite(n)?n>=1000?(n/1000).toFixed(1)+' kB':Math.round(n)+' B':'—';
export class InstagramDMPanel{
 constructor(){
  this.model=new InstagramDMPreview();this.rows=new Map();
  this.reactionModel=new InstagramReactionPreview();
  this.status=el('small',{class:'chat-clue-status'},'TRIGGER PREVIEW · INSTAGRAM');
  this.root=el('section',{class:'instagram-dm-clues',hidden:'','aria-label':'Experimental Instagram DM clues'},this.status);
  for(const kind of ['send','typing','receive']){
   const value=el('strong',{class:'chat-clue-value'},'—'),when=el('span',{class:'chat-clue-when'},'Listening');
   const bar=el('span',{class:'chat-clue-level'}),rail=el('span',{class:'chat-clue-rail','aria-hidden':'true'},bar);
   const row=el('div',{class:'chat-clue-row','data-kind':kind==='typing'?'typing_pulse':'instagram_'+kind,role:'group','aria-label':names[kind]},
    el('span',{class:'chat-clue-dot','aria-hidden':'true'}),el('span',{class:'chat-clue-name'},names[kind]),value,rail,when);
   this.rows.set(kind,{row,value,when,rail,bar});this.root.append(row);
   if(kind==='typing'){
    this.reason=el('small',{},'Waiting for evidence');
    this.trail=el('span',{class:'typing-pulse-trail',role:'img','aria-label':'Actual Instagram typing clues over 30 seconds'});
    this.info=el('div',{class:'typing-evidence'},this.reason,this.trail);
    this.summary=el('small',{class:'typing-pulse-summary'});
    this.root.append(this.info,this.summary);
   }
  }
  this.reactionValue=el('strong',{class:'chat-clue-value'},'Waiting');
  this.reactionRow=el('div',{class:'chat-clue-row',role:'group',title:REACTION_NOTE,'aria-label':'Possible Like'},
   el('span',{class:'chat-clue-dot','aria-hidden':'true'}),el('span',{class:'chat-clue-name'},'Like?'),this.reactionValue);
  this.root.append(this.reactionRow,el('p',{class:'chat-clue-explanation'},'Share · preview only. Sharing has no separate automatic cue yet.'));
  this.root.append(el('p',{class:'chat-clue-explanation'},
   el('strong',{},'Voice-note recording is unavailable.'),
   ' In three tests, the router showed no consistent change when the mic was held.'));
  this.trafficRows={};
  for(const [kind,label] of [['call','Call-like'],['audio','Audio'],['video','Video'],['media','Media contact'],['downloads','Download burst']]){
   const value=el('strong',{class:'chat-clue-value'},'—'),when=el('span',{class:'chat-clue-when'},'');
   const row=el('div',{class:'chat-clue-row',role:'group',title:instagramCueNotes[kind]},
    el('span',{class:'chat-clue-dot','aria-hidden':'true'}),el('span',{class:'chat-clue-name'},label),value,el('span',{'aria-hidden':'true'}),when);
   this.root.append(row);this.trafficRows[kind]={row,value,when,label};
  }
  this.pending=el('p',{class:'chat-clue-explanation'},'Call-like distinguishes setup, path contact and media. Media likely means the call connection is visible and its app is uncertain. ↑ is from this phone and ↓ is to it.');
  this.explanation=el('p',{class:'chat-clue-explanation'},'Typing and message direction are inferred from traffic. A fresh chat connection needs typing and a send to establish direction.');
  this.history=el('ol',{class:'chat-clue-history','aria-label':'Recent Instagram DM clues'});
  this.root.append(this.pending,this.explanation,this.history);
 }
 update(data,running,p){
  const v=this.model.update(data,running,p);this.root.hidden=!v.visible||!p.showChatClues;
  const reaction=this.reactionModel.update(data,running,p);this.reactionValue.textContent=reaction.detail;
  this.reactionRow.dataset.flash=String(reaction.on);this.reactionRow.setAttribute('aria-label','Possible Like · '+reaction.detail);
  this.status.textContent=v.live?'TRIGGER PREVIEW · INSTAGRAM':'PREVIEW · '+v.reason.toUpperCase();
  for(const [kind,lane] of Object.entries({...instagramTrafficCues(data,running),...metaCallCues(data,running,p)})){
   const item=this.trafficRows[kind];
   item.row.hidden=kind==='audio'?!p.audioOverlay:kind==='video'?!p.overlay:!p.showClues;
   item.row.dataset.flash=String(lane.on);
   item.value.textContent=lane.detail||'';
   item.when.textContent=lane.available?(lane.on?(kind==='media'?'Server contacted':'Present'):'Listening'):'Unavailable';
   item.row.setAttribute('aria-label',item.label+' · '+item.when.textContent+'. '+lane.title);
  }
  for(const lane of v.lanes){
   const r=this.rows.get(lane.kind);r.row.dataset.flash=String(lane.flash);r.row.dataset.seen=String(!!lane.event);
   r.row.dataset.recent=String(lane.kind==='typing'&&v.live&&v.level>0);
   r.value.textContent=!lane.event?'—':lane.kind==='typing'?'#'+lane.count:amount(lane.kind==='send'?lane.event.outgoing_bytes:lane.event.incoming_bytes);
   r.when.textContent=lane.flash?'Would trigger':lane.kind==='typing'&&v.level>0?'Recent':lane.event?age(lane.age):v.live?'Listening':'—';
   r.rail.hidden=lane.kind!=='typing'||!v.live;r.bar.style.width=(v.level*100)+'%';
   const detail=lane.kind==='typing'?'Recent typing clue; fading is inferred, not a measured stop':lane.event?
    `${lane.event.outgoing_bytes} outgoing UDP bytes; ${lane.event.incoming_bytes} incoming bytes; ${lane.kind==='send'?'outgoing first':'incoming first'}. Not text content or a character estimate.`:'Waiting for an associated message-order pattern';
   r.row.title=detail;r.row.setAttribute('aria-label',`${names[lane.kind]}: ${r.when.textContent}. ${detail}`);
  }
  this.reason.textContent=v.reason;this.info.title=v.reason;
  this.summary.textContent=!v.live?'No usable input · typing unknown':v.typingAge===null?
   'No typing pulses in the last 30 seconds':`${v.pulses.length} typing pulse${v.pulses.length===1?'':'s'} / 30 s · last ${age(v.typingAge)}`;
  this.trail.hidden=!p.showTypingPulses;this.trail.replaceChildren(...v.pulses.map(e=>el('i',{style:`left:${100*(1-e.age/30)}%`,title:`Typing clue ${age(e.age)}`})));
  this.trail.setAttribute('aria-label',`${v.pulses.length} actual typing clues in the last 30 seconds; newest at the right. These are not key presses.`);
  this.history.hidden=!v.history.length;this.history.replaceChildren(...v.history.map(e=>el('li',{},el('span',{},names[e.kind]),el('span',{},e.kind==='typing'?'Recent typing':e.kind==='send'?'Outgoing first':'Incoming first'),el('small',{},age((data.now_ms-e.emitted_ms)/1000)))));
  return v;
 }
}
