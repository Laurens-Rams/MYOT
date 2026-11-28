// Experimental visual association only. No audio, capture, contact or content input.
// Router clocks pair phones; decoder clocks only age each phone's own evidence.
import {CIRCLE_HISTORY_MS} from './circle-time.js';
import {applyWhatsAppGuard,suppressedWhatsAppAction} from '../whatsapp-action-guard.js';
export const PAIR_POLICY=Object.freeze({revision:'possible-whatsapp-pair-v2',windowMs:10000,
 settleMs:450,connectionWarmupMs:5000,minIncoming:150,maxIncoming:1200,
 minOutgoing:300,maxOutgoing:2048,captionMs:5200,retentionMs:CIRCLE_HISTORY_MS,maxPackets:4096,maxLinks:64});
const ns=value=>typeof value==='string'&&/^\d{16,20}$/.test(value)?BigInt(value):null;
const gap=(a,b)=>Number(b-a)/1e6;
const bounded=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
function healthy(phone,trace){
 const a=phone.recognition?.data,h=trace?.health,t=a?.chat_clues?.typing_evidence;
 return phone.associated&&phone.epoch&&a?.stream_id===phone.epoch&&a.state!=='unavailable'&&
  a.chat_clues?.usable===true&&trace?.state==='observing'&&trace.epoch===phone.epoch&&
  !trace.reset&&!trace.dropped&&trace.latest_cursor<=trace.cursor&&
  h?.capture_ready===true&&h.capture_streams===1&&!h.error&&!h.clock_rejected&&!h.capture_drops&&
  !h.intake?.overflow_packets&&!h.intake?.expired_packets&&!h.intake?.discontinuities&&
  !h.metadata_quality?.clock_faults&&!h.metadata_quality?.transport_drops&&!h.metadata_quality?.capture_drops&&
  !h.metadata_quality?.buffer_drops&&!h.metadata_quality?.late_packets&&!h.metadata_quality?.truncated_packets&&
  !a.decoder?.error&&!a.decoder?.input?.overflow_packets&&!a.decoder?.input?.expired_packets&&
  !a.reader_recovery?.error&&a.reader_recovery?.state!=='recovering'&&
  t&&t.broken_connections===0&&t.reordering_connections===0;
}
export class PossibleExchanges{
 constructor(){this.reset();}
 reset(){this.identity='';this.states=new Map();this.links=[];this.lastUpdate=null;this.total=0;}
 clear(){this.reset();}
 update(sample,traces,now,presentations=new Map()){
  const phones=(sample?.phones||[]).filter(p=>p.associated),ids=phones.map(p=>p.id+'/'+p.epoch).sort().join('|');
  if(sample?.state!=='connected'||phones.length<2||phones.length>5||
    phones.some(p=>!healthy(p,traces.get(p.id)))){this.reset();return [];}
  if(ids!==this.identity||this.lastUpdate!==null&&(now-this.lastUpdate>2000||now<this.lastUpdate)){
   this.reset();this.identity=ids;
  }
  this.lastUpdate=now;
  // Ingest every phone before comparing: polling order must not determine direction.
  for(const p of phones){
   const trace=traces.get(p.id),a=applyWhatsAppGuard(p.recognition.data),t=a.chat_clues.typing_evidence;
   let s=this.states.get(p.id);
   const generation=JSON.stringify([a.chat_clues.resets,t.counts?.gaps,trace.health?.intake?.discontinuities]);
   if(s&&(s.generation!==generation||p.now_ms<s.nowMs||trace.cursor<s.cursor)){
    this.reset();return [];
   }
   if(!s){s={id:p.id,epoch:p.epoch,generation,startMs:p.now_ms,nowMs:p.now_ms,cursor:null,segment:null,
     packets:new Map(),flows:new Map(),cues:new Map(),used:new Set()};this.states.set(p.id,s);}
   // Keep association across quiet/background use. The displayed app never
   // gates WhatsApp evidence. Learn current proofs before filtering this batch.
   for(const r of t.records||[]){
    if(r.evidence_source!=='encrypted_record'||!r.flow||!Number.isFinite(r.start_ms))continue;
    const f=s.flows.get(r.flow)||{};
    f.firstRecordMs=Math.min(f.firstRecordMs??Infinity,r.start_ms);s.flows.set(r.flow,f);
   }
   let previous=s.cursor;
   for(const [cursor,e]of trace.updates||[]){
    if(previous!==null&&cursor<=previous)continue;
    if(previous!==null&&cursor!==previous+1||e.length!==17||ns(e[13])===null||
      s.segment!==null&&e[16]!==s.segment){this.reset();return [];}
    previous=cursor;s.segment=e[16];
    // Validate EVERY cursor/clock above, but retain only proven chat flows.
    // Instagram/video traffic must not exhaust this separate pairing buffer.
    const f=s.flows.get(e[2]);if(!f)continue;
    s.packets.set(e[1],e);
    if(e[8]?.includes('SYN'))f.openedMs=e[0];
   }
   if(previous!==null&&previous!==trace.cursor){this.reset();return [];}
   s.cursor=trace.cursor;s.nowMs=p.now_ms;
   for(const [id,cue]of s.cues)if(suppressedWhatsAppAction(cue,a.whatsapp_guard))s.cues.delete(id);
   for(const cue of a.chat_clues.events||[]){
    if(!['text_send','send_candidate'].includes(cue.kind)||cue.start_ms<=s.startMs||
       !bounded(cue.exchange_bytes,PAIR_POLICY.minOutgoing,PAIR_POLICY.maxOutgoing))continue;
    s.cues.set(cue.id,cue);
   }
   for(const [id,e]of s.packets)if(e[0]<s.nowMs-16000)s.packets.delete(id);
   // An overfull CHAT history still abstains; no partial chat history is paired.
   if(s.packets.size>PAIR_POLICY.maxPackets||s.flows.size>256){this.reset();return [];}
   for(const [id,c]of s.cues)if(c.start_ms<s.nowMs-15000){s.cues.delete(id);s.used.delete(id);}
  }
  const stable=(s,p)=>{const f=s.flows.get(p[2]);return f&&
   p[0]-Math.max(f.firstRecordMs??Infinity,f.openedMs??-Infinity)>=PAIR_POLICY.connectionWarmupMs;};
  const sends=[],arrivals=[];
  for(const s of this.states.values()){
   for(const cue of s.cues.values()){
    const p=s.packets.get(cue.packet);
    if(p&&p[2]===cue.message_flow&&p[3]==='up'&&p[4]==='tcp'&&p[6]>0&&stable(s,p))sends.push({s,cue,p,stamp:ns(p[13])});
   }
   // A compact incoming group can span packet fragments. No unique-byte total
   // is inferred: larger reassembled records are unavailable in this feed.
   let lastByFlow=new Map();
   for(const p of [...s.packets.values()].sort((a,b)=>a[0]-b[0])){
    if(p[0]<=s.startMs||p[3]!=='down'||p[4]!=='tcp'||!stable(s,p)||
       !bounded(p[6],PAIR_POLICY.minIncoming,PAIR_POLICY.maxIncoming))continue;
    const last=lastByFlow.get(p[2]);
    if(last&&p[0]-last.p[0]<=180)continue;
    const r={s,p,stamp:ns(p[13])};lastByFlow.set(p[2],r);arrivals.push(r);
   }
  }
  const candidates=send=>arrivals.filter(r=>r.s!==send.s&&gap(send.stamp,r.stamp)>=0&&gap(send.stamp,r.stamp)<=PAIR_POLICY.windowMs);
  for(const send of sends){
   if(send.s.used.has(send.cue.id))continue;
   const choices=candidates(send);
   // Abstain if more than one phone/group or more than one send could fit.
   if(choices.length!==1)continue;
   const target=choices[0];
   if(target.s.nowMs-target.p[0]<PAIR_POLICY.settleMs||
      sends.filter(other=>other.s!==target.s&&gap(other.stamp,target.stamp)>=0&&gap(other.stamp,target.stamp)<=PAIR_POLICY.windowMs).length!==1)continue;
   const targetKey=target.s.id+'/'+target.s.epoch+'/'+target.p[1];
   if([...this.states.values()].some(s=>s.used.has(targetKey)))continue;
   send.s.used.add(send.cue.id);target.s.used.add(targetKey);
   // Keep the consumed-arrival ledger bounded without enabling short replays.
   if(target.s.used.size>256){this.reset();return [];}
   this.links.push({id:send.s.id+'/'+send.s.epoch+'/'+send.cue.id,from:send.s.id,to:target.s.id,
    fromEpoch:send.s.epoch,toEpoch:target.s.epoch,fromPacket:send.p[1],toPacket:target.p[1],
    routerGapMs:gap(send.stamp,target.stamp),createdAt:now,captionUntil:now+PAIR_POLICY.captionMs,
    expiresAt:now+PAIR_POLICY.retentionMs,
    label:'Possible exchange',verifiedRecipient:false,rule:PAIR_POLICY.revision,
    // Presentation context only: these are displayed estimates, not observed
    // screen states. Freeze them at detection; never use them for matching.
    shownApps:[send.s.id,target.s.id].map(id=>{const p=presentations.get(id);return p?{phone:id,service:p.service,app:p.app}:null;}).filter(Boolean)});this.total++;
  }
  this.links=this.links.filter(e=>e.expiresAt>now).slice(-PAIR_POLICY.maxLinks);
  return this.links;
 }
 active(now){return this.lastUpdate!==null&&now-this.lastUpdate<=2000?this.links.filter(e=>e.expiresAt>now):[];}
}
