// A conservative presentation/music policy over router inferences. Screen
// opening and recording endings are not directly observed. Raw clues stay intact.
import {APP_OPENING_MS,appService,applyAppOpeningGuard} from './app-opening-policy.js';
import {observedWhatsAppMedia} from './whatsapp-handover.js';
import {WhatsAppCallOutcomes} from './whatsapp-call-outcomes.js';
export const WHATSAPP_SETTLE_MS=APP_OPENING_MS.whatsapp;
// Renewed by a new recording-like cue, never by rereading an old snapshot.
export const VOICE_NOTE_TIMEOUT_MS=12000;
const recording='voice_note_recording_pulse';
const localActions=new Set(['typing_pulse','text_send','send_candidate','photo_like_send','media_upload']);
const stamp=e=>Number.isFinite(e?.start_ms)?e.start_ms:e?.emitted_ms;
const key=e=>`${e.message_flow}|${e.packet}|${e.start_ms}`;
const inside=(t,w)=>Number.isFinite(t)&&t>=w.from&&t<w.until;
export const suppressedWhatsAppAction=(e,policy)=>!!policy?.windows?.some(w=>inside(stamp(e),w)||inside(e?.emitted_ms,w));
export const voiceInterruption=(e,policy)=>policy?.stops?.find(s=>s.at>=stamp(e));

function guardedChatEvent(e,policy){
 if(e.kind==='send_candidate'&&policy.callOutcomes?.withheld?.includes(e.id))return null;
 const windows=policy.windows||[];
 if(!observedWhatsAppMedia(e))return suppressedWhatsAppAction(e,policy)?null:e;
 const end=e.measured_to_ms;
 const overlap=windows.filter(w=>e.start_ms<w.until&&end>=w.from);
 if(!overlap.length)return suppressedWhatsAppAction(e,policy)?null:e;
 // Never release opening bytes later. A continuing upload can qualify using
 // only complete, checked payload buckets after the opening window ends.
 if(windows.some(w=>inside(e.emitted_ms,w))||!Number.isFinite(end)||
   e.start_ms>end||end>e.emitted_ms||!Array.isArray(e.upload_buckets)||!e.upload_buckets.length||e.upload_buckets.length>64)return null;
 const floor=Math.max(...overlap.map(w=>w.until));
 let previous=-Infinity,allUp=0,allDown=0;
 for(const r of e.upload_buckets){
  if(!Array.isArray(r)||r.length!==4||!r.every(Number.isFinite)||r[0]<previous||r[1]-r[0]!==100||r[0]>e.emitted_ms||
    !Number.isSafeInteger(r[2])||!Number.isSafeInteger(r[3])||r[2]<0||r[3]<0)return null;
  previous=r[1];allUp+=r[2];allDown+=r[3];
 }
 if(allUp>e.upload_bytes||!Number.isFinite(e.download_bytes)||allDown>e.download_bytes)return null;
 const rows=e.upload_buckets.filter(r=>r[0]>=floor&&r[0]<=end);
 const up=rows.reduce((n,r)=>n+r[2],0),down=rows.reduce((n,r)=>n+r[3],0);
 const busy=rows.reduce((n,r)=>n+(r[2]>=600?r[2]:0),0);
 if(up<16384||busy<8192||up<3*Math.max(1,down))return null;
 const from=Math.max(e.start_ms,rows.find(r=>r[2]>0)[0]);
 return {...e,start_ms:from,original_start_ms:e.original_start_ms??e.start_ms,measured_from_ms:from,
  upload_bytes:up,download_bytes:down,upload_buckets:rows,opening_bytes_excluded:true};
}

export function applyWhatsAppGuard(data,policy=data?.whatsapp_guard){
 if(!data||!policy||policy.epoch!==`${data.stream_id}/${data.chat_clues?.resets??0}`)return data;
 const clues=data.chat_clues,voice=clues?.voice_note_evidence;
 const keep=e=>!suppressedWhatsAppAction(e,policy);
 const events=(voice?.events||[]).filter(keep).map(e=>{
  const stop=e.kind===recording&&voiceInterruption(e,policy);
  return stop?{...e,interrupted_ms:stop.at,interruption_reason:stop.reason}:e;
 });
 const last=voice?.last,ended=last?.kind===recording&&voiceInterruption(last,policy);
 const validLast=last&&keep(last)&&!ended;
 const protocol=data.protocol_evidence;
 return applyAppOpeningGuard({...data,whatsapp_guard:policy,chat_clues:clues&&{...clues,events:(clues.events||[]).map(e=>guardedChatEvent(e,policy)).filter(Boolean),
  voice_note_evidence:voice&&{...voice,events,last:validLast?last:null,
   state:validLast?voice.state:voice.state==='ambiguous'?'ambiguous':'unknown'}},
  // Opening chatter cannot trigger call lamps or their musical layers either.
  protocol_evidence:protocol&&{...protocol,recent:(protocol.recent||[]).filter(e=>
   !policy.windows.some(w=>inside(e.t,w)))},
  bins:data.bins?.map(b=>policy.windows.some(w=>inside(b.t,w))?{...b,
   audio:b.audio&&{...b.audio,valid:false},video:b.video&&{...b.video,valid:false}}:b)});
}

export class WhatsAppActionGuard{
 constructor(){this.reset();}
 reset(){this.epoch=null;this.now=-Infinity;this.app=null;this.windows=[];this.openingWindows=[];this.openingSequence=0;this.stops=[];this.calls=new WhatsAppCallOutcomes();}
 update(data,app=data?.selected){
  if(!data?.stream_id||!Number.isFinite(data.now_ms))return data;
  // All consumers use the same phone decision when the main app supplies it.
  if(data.whatsapp_guard)return applyWhatsAppGuard(data);
  const epoch=`${data.stream_id}/${data.chat_clues?.resets??0}`,now=data.now_ms;
  if(epoch!==this.epoch||now<this.now){this.reset();this.epoch=epoch;}
  app=appService(app);
  if(APP_OPENING_MS[app]&&app!==this.app){
   // Include the cue that caused the title change, including its decode delay.
   const window={app,from:now-1500,entered:now,until:now+APP_OPENING_MS[app]};
   this.openingWindows.push(window);
   this.openingSequence++;
   if(app==='whatsapp')this.windows.push(window);
  }
  const stop=(at,reason)=>{
   if(!Number.isFinite(at)||at>now||at<now-90000||this.stops.some(s=>s.at===at))return;
   this.stops.push({at,reason});
  };
  if(this.app==='whatsapp'&&app&&app!=='whatsapp')stop(now,'Another app became current');
  if(app)this.app=app;
  const clues=data.chat_clues,voice=clues?.voice_note_evidence;
  const pauses=new Set((voice?.reclassified_typing||[]).map(key));
  const callOutcomes=this.calls.update(data,this.windows);
  const policy={epoch,windows:this.windows,stops:this.stops,callOutcomes};
  if(clues?.usable){
   for(const e of (clues.events||[]).map(e=>guardedChatEvent(e,policy)).filter(Boolean))if(localActions.has(e.kind)&&e.emitted_ms<=now&&
    !(e.kind==='typing_pulse'&&pauses.has(key(e)))&&!suppressedWhatsAppAction(e,policy))stop(stamp(e),'Another WhatsApp action');
   if(clues.instagram_dm_evidence?.usable)for(const e of clues.instagram_dm_evidence.events||[])
    if(['typing','send'].includes(e.kind)&&e.emitted_ms<=now)stop(stamp(e),'Another outgoing app action');
  }
  if(data.protocol_evidence?.usable&&!data.protocol_evidence.error)for(const e of data.protocol_evidence.recent||[])
   if(e.hint==='call_related'&&String(e.protocol).endsWith('WhatsAppCall')&&e.up+e.down>0&&now-e.t<=2000)stop(e.t,'Call activity');
  const bin=data.bins?.at(-1);
  if(bin&&bin.state!=='unavailable'&&now-bin.t<=1500&&(bin.audio?.valid||bin.video?.valid))stop(bin.t,'Call activity');
  this.now=now;
  this.windows=this.windows.filter(w=>w.until>=now-90000).slice(-64);
  this.openingWindows=this.openingWindows.filter(w=>w.until>=now-90000).slice(-64);
  this.stops=this.stops.filter(s=>s.at>=now-90000).sort((a,b)=>a.at-b.at).slice(-256);
  // Copy policy arrays: earlier snapshots must not change on the next update.
  return applyWhatsAppGuard(data,{epoch,app:this.app,openingSequence:this.openingSequence,windows:this.windows.slice(),openingWindows:this.openingWindows.slice(),stops:this.stops.slice(),callOutcomes});
 }
}
