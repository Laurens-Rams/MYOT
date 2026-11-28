import {lowerBound} from './model.js';
import {CallTraceHistory} from './call-traces.js';
import {InstagramScrollHistory} from './instagram-scroll-trace.js';
import {MapsPanHistory} from './maps-pan-trace.js';
import {CIRCLE_HISTORY_MS} from './circle-time.js';
import {ActionHistory} from './actions.js';
import {patchInput} from '../patch-input.js';
import {ServiceContacts} from '../app-services.js';
import {contextualWhatsAppSend,observedWhatsAppMedia} from '../whatsapp-handover.js';
import {serviceId, SERVICE_STYLES} from './flow-lines.js';

// Copied from the four visible controls in the current Chrome Patch.
export const patchPreferences = Object.freeze({confirmSeconds:.5, leadRatio:3, minKiB:2, quietSeconds:6.5});
const currentName = id => Object.hasOwn(SERVICE_STYLES,id) && id !== 'unknown';
// The live history is sorted by decoder time, with packet ID breaking ties.
function packetAt(events, ms, direction) {
  if (!Number.isFinite(ms)) return null;
  const stamp = Math.round(ms * 1000);
  let match = null;
  for (let i = lowerBound(events, ms - .001); i < events.length; i++) {
    const event = events[i], eventStamp = Math.round(event[0] * 1000);
    if (eventStamp > stamp) break;
    if (eventStamp !== stamp || event[3] !== direction || !(event[6] > 0)) continue;
    if (match) return null;
    match = event;
  }
  return match;
}

export class PatchRecognition {
  constructor(){this.reset();}
  reset(){
    this.reader = new ServiceContacts();
    this.actions = new ActionHistory();
    this.calls = new CallTraceHistory();
    this.mapsPan = new MapsPanHistory();
    this.instagramScroll = new InstagramScrollHistory();
    this.stream = null; this.now = null; this.view = null; this.data = null;
    this.anchors = new Map(); this.samples = []; this.decorated = new WeakMap(); this.hasDecorations=false; this.lastPacketTime=-Infinity; this.revised=false;
  }

  observe(phone, guitarMemoryMs) {
    const input = phone?.recognition, data = input?.data;
    if (!data?.stream_id || !Number.isFinite(data.now_ms) || data.stream_id !== phone.epoch || !phone.associated) {
      if(phone?.epoch&&this.stream&&phone.epoch!==this.stream)this.reset();
      this.actions.pause();this.view=null;this.data=null;this.anchors.clear();return;
    }
    if (this.stream !== data.stream_id || data.now_ms < this.now) this.reset();
    if (this.now === data.now_ms && this.stream === data.stream_id) return;
    this.stream = data.stream_id; this.now = data.now_ms;
    const device = {id:phone.id,track:input.track,admitted:input.admitted};
    const state = {running:true,app_selection:input.selection,source:{mode:'wifi'},devices:[device],wifi:{phones:[
      {id:phone.id,associated:phone.associated,phone_activity:data}
    ]}};
    const reading = patchInput(state, input.track + 1, false, this.reader, patchPreferences);
    this.actions.update(reading,data);
    const displayData=reading.viewerData??data;
    this.calls.update(displayData,reading.measured?reading.displayApp:null,this.actions.available);
    const traceApp=reading.measured?serviceId(reading.serviceView?.primary):null;
    this.mapsPan.update(displayData,traceApp,this.actions.available);
    this.instagramScroll.update(displayData,traceApp,this.actions.available,guitarMemoryMs);
    this.view = reading.measured ? reading.serviceView : null;
    this.data = this.actions.available ? displayData : null;
    this.since = this.actions.since;
    this.samples.push({time:data.now_ms, view:this.view});
    while (this.samples.length > 1 && this.samples[1].time < data.now_ms-CIRCLE_HISTORY_MS) this.samples.shift();
    if (!this.data) {this.anchors.clear();return;}
    const since = this.since;
    const clues = this.data.chat_clues;
    const add = (id, flow, service, basis, r, direction) => {
      if (!Number.isSafeInteger(id) || !Number.isFinite(r.start_ms) || !Number.isFinite(r.emitted_ms) ||
          r.start_ms < since || r.start_ms > r.emitted_ms || r.emitted_ms > data.now_ms ||
          data.now_ms-r.emitted_ms > CIRCLE_HISTORY_MS) return;
      const prior=this.anchors.get(id);
      if (prior && prior.service!==service) {
        this.anchors.set(id,{service:null,at:r.emitted_ms});
      } else this.anchors.set(id,{service,basis,flow,direction,packet:id,at:r.emitted_ms});
    };
    for (const [id,item] of this.anchors) if (item.at < Math.max(since,data.now_ms-CIRCLE_HISTORY_MS)) this.anchors.delete(id);
    if (clues?.usable) {
      for (const r of clues.typing_evidence?.records || []) {
        if (r.evidence_source === 'encrypted_record' && r.flow)
          add(r.packet,r.flow,'whatsapp','Recognised WhatsApp chat transport',r,r.direction);
      }
      for (const r of [...(clues.events || []),...(clues.voice_note_evidence?.events||[]),clues.voice_note_evidence?.last].filter(Boolean)) {
        if(r.message_flow&&observedWhatsAppMedia(r))
          add(r.packet,r.message_flow,'whatsapp','Observed WhatsApp media upload',r,'up');
        else if (r.message_flow && (['typing_pulse','text_send','photo_like_send','voice_note_recording_pulse','voice_note_pause_pulse'].includes(r.kind)||contextualWhatsAppSend(r)))
          add(r.packet,r.message_flow,'whatsapp','Mind Your Own Traffic WhatsApp chat clue',r);
      }
      if (clues.instagram_dm_evidence?.usable) for (const r of clues.instagram_dm_evidence.events || []) {
        if (!['typing','send','receive'].includes(r.kind)) continue;
        for (const id of [r.packet,r.reply_packet,r.outgoing_packet]) add(id,null,'instagram','Mind Your Own Traffic Instagram DM clue',r);
      }
    }
  }

  spans(time, period, samples=this.samples) {
    const turnStart = Math.floor(time/period)*period;
    const spans = [];
    for (let i=0; i<samples.length; i++) {
      const sample=samples[i];
      const service=serviceId(sample.view?.primary);
      if (!currentName(service) || sample.time > time) continue;
      const start=Math.max(sample.time,turnStart);
      const end=Math.min(time,samples[i+1]?.time ?? time,sample.time+1500);
      if (end<=start) continue;
      const previous=spans.at(-1);
      if (previous && previous.service===service && previous.end===start) previous.end=end;
      else spans.push({service,start,end});
    }
    return spans;
  }

  // Only colour packets with packet/flow-specific support. The primary title is
  // a phone-level estimate; multiple unrelated services may be busy underneath it.
  apply(events, coverage, epoch) {
    this.revised=false;
    const data = this.data;
    const previousEnd = this.lastPacketTime;
    this.lastPacketTime = events.at(-1)?.[0] ?? -Infinity;
    const plain = () => {
      if (this.hasDecorations) {
        this.decorated = new WeakMap();
        this.revised = true;
        this.hasDecorations = false;
      }
      return events;
    };
    if (!data || epoch !== this.stream || !events.length) return plain();
    const proofs = new Map(this.anchors);
    for (const link of data.named_connections || []) {
      const service = serviceId(this.reader.names.get(link.packet)?.label);
      if (!currentName(service) || Math.min(link.up_ms,link.down_ms)<this.since) continue;
      const up = packetAt(events, link.up_ms, 'up'), down = packetAt(events, link.down_ms, 'down');
      if (!up || !down || up[2]!==down[2] || up[4]!==down[4] || up[16]!==down[16] ||
          Math.min(up[1],down[1])<=link.packet || Math.max(up[0],down[0])>=this.reader.end) continue;
      for (const p of [up,down]) if (!proofs.has(p[1]))
        proofs.set(p[1],{service,basis:'Mind Your Own Traffic matched named exchange',flow:p[2],direction:p[3],packet:p[1],at:this.reader.end});
    }
    const exclusive = new Map();
    for (const bin of data.bins) {
      if (bin.t-250<Math.max(this.since,coverage) || bin.state==='unavailable' ||
          bin.rejected!==0 || bin.retransmitted!==0 || bin.raw_payload!==bin.up+bin.down ||
          !Object.keys(bin.bytes || {}).length || bin.t%250!==0) continue;
      const total = [0,0];
      for (let i=lowerBound(events,bin.t-250); i<events.length && events[i][0]<bin.t; i++) {
        const row=events[i];
        total[row[3]==='up'?0:1]+=row[6];
      }
      if (total[0]!==bin.up || total[1]!==bin.down) continue;
      for (const [i,dir] of ['up','down'].entries()) {
        // Every captured payload byte in this direction must reconcile with
        // the entire measured bin, including the receiver's unclassified bucket.
        if (!total[i] || total[i]!==bin[dir]) continue;
        const nonzero=Object.entries(bin.bytes || {}).filter(([,pair])=>pair?.[i]>0);
        if (nonzero.length!==1) continue;
        const [service,pair] = nonzero[0];
        if (currentName(service) && pair[i]===total[i]) exclusive.set(bin.t+'/'+dir,service);
      }
    }
    if (!proofs.size && !exclusive.size) return plain();
    const leases = new Map();
    this.hasDecorations = false;
    return events.map(e=>{
      const flags=e[8], direct=e[17];
      // The per-flow lease only exists after a packet-specific anchor.
      const key = proofs.size ? e[4]+'/'+e[2]+'/'+e[16] : null;
      if (flags.includes('SYN')&&!flags.includes('ACK')) leases.delete(key);
      const anchor=proofs.get(e[1]);
      let proof=null;
      if (anchor?.service && (!anchor.flow || anchor.flow===e[2]) && (!anchor.direction || anchor.direction===e[3]) &&
          e[0]>=this.since && e[0]<=anchor.at+1) {
        proof=anchor;
        if (e[4]==='tcp') leases.set(key,{anchor,start:e[0]});
      } else {
        const lease=leases.get(key);
        if (lease && e[0]>=lease.start && e[0]-lease.start<=4000) proof=lease.anchor;
      }
      const conflict = (anchor && !anchor.service) || (proof && direct?.service && direct.service!==proof.service);
      if (flags.includes('FIN') || flags.includes('RST') || direct?.ambiguous || conflict) leases.delete(key);
      if (conflict) proof={service:null,basis:'Conflicting service evidence'};
      else if (direct?.service || direct?.ambiguous) proof=null;
      if (!proof && !direct?.service && !direct?.ambiguous && e[6]>0 && exclusive.size) {
        const bin=(Math.floor(e[0]/250)+1)*250, service=exclusive.get(bin+'/'+e[3]);
        if (service) proof={service,basis:'All payload in this direction attributed by Mind Your Own Traffic',at:bin};
      }
      const old=this.decorated.get(e);
      const prior=old?.[18];
      if (!old && !proof) return e;
      if (proof) this.hasDecorations = true;
      if (old && prior?.service===proof?.service && prior?.basis===proof?.basis &&
          prior?.at===proof?.at && prior?.packet===proof?.packet) return old;
      const row=proof?[...e]:e;
      if (proof) row[18]=proof;
      if (old || e[0]<=previousEnd) this.revised=true;
      if (proof) this.decorated.set(e,row);
      else this.decorated.delete(e);
      return row;
    });
  }
}
