import {APP_INSTRUMENT_MAP} from './app-instrument-map.js';
import {applyWhatsAppGuard,VOICE_NOTE_TIMEOUT_MS} from './whatsapp-action-guard.js';
import {motifInstrument} from './secondary-service-motif.js';

const mapped=new Map(APP_INSTRUMENT_MAP.map(row=>[row.name,row]));
export const MIC_WINDOW_MS=1200, CONTACT_REST_MS=2000;
const PHONE_REPLY_GAP_MS=520, EXCHANGE_MAX_AGE_MS=750;
function fresh(stamp,t,age){return Number.isFinite(stamp)&&stamp<=t&&t-stamp<=age;}

function playSecondary(audio,state,row,view,phone,t,clock,now){
 if(now-phone.lastContact<PHONE_REPLY_GAP_MS)return;
 // Reconsider competing services only while the receiver still reports them
 // as fresh. Prefer the least recently heard so a busy service cannot dominate.
 let next=null;
 for(const event of view.secondaryExchanges||[]){
  const last=phone.played.get(event.label)??-Infinity;
  const contact=event.kind==='traffic'||event.label==='WhatsApp'&&event.kind==='incoming';
  if(!contact||event.label===view.primary||event.t<=phone.baseline||event.t>t||
   !fresh(event.t,clock,EXCHANGE_MAX_AGE_MS)||now-last<CONTACT_REST_MS)continue;
  const instrument=motifInstrument(event.label,state.graph.graph);
  if(instrument&&(!next||last<next.last))next={label:event.label,instrument,last};
 }
 if(!next)return;
 const level=next.label==='WhatsApp'?.60:.34;
 if(audio.play({...row,cue:next.instrument,contactService:next.label},state,{group:'contact',level})){
  phone.played.set(next.label,now);
  phone.lastContact=now;
 }
}

export class TrafficMusicLayers {
 constructor({audio,mic}){this.audio=audio;this.mic=mic;this.tracks=new Map();}
 clear(track){
  if(!this.tracks.has(track))return;
  this.audio.cancel(track,'contact');
  this.mic?.set(track,0);this.tracks.delete(track);
 }
 stop(){for(const track of this.tracks.keys())this.clear(track);this.mic?.stop();}
 update(state,rows,{enabled,options,now,receivedAt}){
  const present=new Set();
  for(const row of rows){
   const {track}=row,selection=state.app_selection?.tracks?.find(s=>s.track===track);
   const phone=state.wifi?.phones?.find(p=>p.id===row.id),data=phone?.phone_activity;
   const view=selection?.serviceView,route=state.interaction?.routes?.find(r=>r.track===track);
   if(!enabled||!row.ready||!phone?.associated||!view?.primary||!data?.stream_id||
    !selection.measured||selection.phone_id!==row.id||selection.stream_id!==data.stream_id||
    route?.selection_stream!==data.stream_id||route.selection_ms!==data.now_ms||selection.now_ms!==data.now_ms||!Number.isFinite(data.now_ms)||
    (mapped.get(view.primary)?.service??'neutral')!==row.service||row.instrument==='none'||
    data.capture_health?.capture_ready===false||data.reader_recovery?.state==='recovering')continue;
   present.add(track);
   const t=data.now_ms,clock=t+Math.max(0,now-receivedAt);
   const identity=row.identity+'|'+(data.chat_clues?.resets??0);
   let p=this.tracks.get(track);
   if(p?.identity!==identity||t<p.t||t-p.t>1500||now-p.changedAt>1200){
    this.clear(track);
    p={identity,t,changedAt:now,baseline:t,lastContact:-Infinity,played:new Map(),micStamp:t,micArmed:false,contactOn:false};
    this.tracks.set(track,p);
   }
   if(t>p.t)p.changedAt=now;
   if(p.primary!==view.primary||p.instrument!==row.instrument){
    if(p.primary){this.audio.cancel(track,'contact');this.mic?.set(track,0);}
    p.baseline=p.t;p.primary=view.primary;p.instrument=row.instrument;p.micArmed=false;
   }
   const contacts=options.secondaryMotifs&&this.audio.ready;
   if(!p.contactOn&&contacts)p.baseline=t;
   if(!contacts&&p.contactOn)this.audio.cancel(track,'contact');
   p.contactOn=contacts;
   if(contacts)playSecondary(this.audio,state,row,view,p,t,clock,now);
   if(this.mic?.armed&&row.service==='whatsapp'&&row.instrument!=='neutral'){
    if(!p.micArmed||p.micEpoch!==this.mic.epoch){p.micStamp=t;p.activePulse=null;p.micLease=0;p.micArmed=true;p.micEpoch=this.mic.epoch;}
    const voice=data.chat_clues?.usable&&applyWhatsAppGuard(data).chat_clues?.voice_note_evidence;
    const last=voice?.last;
    const valid=voice?.schema==='voice-note-clues-v1'&&voice.state==='recording_like'&&last?.kind==='voice_note_recording_pulse'&&
     !Number.isFinite(last.interrupted_ms)&&Number.isFinite(last.start_ms)&&last.start_ms<=last.emitted_ms&&last.emitted_ms<=t&&clock-last.start_ms<VOICE_NOTE_TIMEOUT_MS;
    if(valid&&last.emitted_ms>p.micStamp&&fresh(last.emitted_ms,clock,MIC_WINDOW_MS)){
     p.micStamp=last.emitted_ms;p.activePulse=last.emitted_ms;
    }
    if(!valid||last.emitted_ms!==p.activePulse){p.activePulse=null;p.micLease=0;this.mic?.set(track,0);}
    else{
     // Only advancing receiver snapshots renew the short watchdog. A single
     // accepted start can span several seconds without new start packets.
     const end=Math.min(last.start_ms+VOICE_NOTE_TIMEOUT_MS,t+MIC_WINDOW_MS);
     if(end>clock&&end-p.micLease>=200){this.mic?.set(track,(end-clock)/1000);p.micLease=end;}
    }
   }else{p.micArmed=false;this.mic?.set(track,0);}
   p.t=t;
  }
  for(const track of this.tracks.keys())if(!present.has(track))this.clear(track);
 }
}
