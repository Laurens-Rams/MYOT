// Use the receiver's filtered outgoing chat clues before Patch chooses a cue panel.
// start_ms is on the packet clock; emitted_ms is when recognition became available.
export function contextualWhatsAppSend(event) {
  return event?.kind === 'send_candidate' && event.character_estimate_eligible === false &&
    ['observed_whatsapp_connection','observed_whatsapp_introduction'].includes(event.association_source);
}

export function observedWhatsAppMedia(event) {
  return event?.kind === 'media_upload' && event.media_type_verified === false &&
    event.association_source === 'observed_whatsapp_media_connection' &&
    Number.isFinite(event.upload_bytes) && event.upload_bytes >= 16384;
}

export function freshWhatsAppActions(data, since, consumed) {
  if (!data.chat_clues?.usable) return [];
  const events = (data.chat_clues.events ?? []).filter(e => e.kind === 'typing_pulse' || e.kind === 'text_send' || contextualWhatsAppSend(e) || observedWhatsAppMedia(e) ||
    e.kind==='photo_like_send'&&e.media_type_verified===false&&Number.isFinite(e.upload_bytes)&&e.upload_bytes>=8192);
  const voice = data.chat_clues.voice_note_evidence?.last;
  if (voice?.evidence_source === 'encrypted_record' &&
      ['voice_note_recording_pulse','voice_note_pause_pulse'].includes(voice.kind)) events.push(voice);
  return events.filter(e => e.message_flow && Number.isFinite(e.start_ms) && Number.isFinite(e.emitted_ms) &&
    e.start_ms >= since && e.start_ms <= e.emitted_ms &&
    e.emitted_ms > consumed && e.emitted_ms <= data.now_ms && data.now_ms-e.emitted_ms <= 1500)
    .sort((a,b) => a.emitted_ms-b.emitted_ms || a.start_ms-b.start_ms);
}

// A notification can wake the chat transport and cause outgoing acknowledgments.
// Reject a supposed opening when the retained evidence begins with incoming
// WhatsApp data. This is a veto, not a notification or foreground classifier.
export function incomingWhatsAppLead(data, start, since, flow=null) {
  const floor=Math.max(since,start-1000);
  const records=data.chat_clues?.usable ? data.chat_clues.typing_evidence?.records || [] : [];
  const leading=records.filter(r=>r.evidence_source==='encrypted_record' && r.flow && (!flow||r.flow===flow) &&
    Number.isSafeInteger(r.packet)&&Number.isSafeInteger(r.record_index)&&
    Number.isFinite(r.start_ms)&&Number.isFinite(r.complete_ms)&&Number.isFinite(r.emitted_ms)&&
    r.start_ms>=floor&&r.start_ms<=start&&r.complete_ms>=r.start_ms&&r.complete_ms<=r.emitted_ms&&r.emitted_ms<=data.now_ms&&
    Number.isFinite(r.bytes)&&((r.direction==='up'&&r.bytes>=50)||(r.direction==='down'&&r.bytes>=48)))
    .sort((a,b)=>a.start_ms-b.start_ms||a.packet-b.packet||a.record_index-b.record_index);
  if(leading.length)return leading[0].direction==='down';
  // Quarter-second bins cannot order packets inside one bin. Only an earlier
  // incoming-only bin can veto here; mixed bins are left to the opening rules.
  for(const b of data.bins||[]){
    if(b.t-250<floor||b.t>start||b.state==='unavailable')continue;
    const [up,down]=b.bytes?.whatsapp||[];
    if(![up,down].every(n=>Number.isFinite(n)&&n>=0))continue;
    if(up>=192)return false;
    if(up<128&&down>=128)return true;
  }
  return false;
}

// Typing clues can repeat about ten seconds apart on the same chat transport.
// Remember which sequences were running when Instagram won. Sends are separate.
const CONTINUATION_MS = 15000;
export class TypingHandover {
  constructor() {
    this.flows = new Map();
    this.returnedAt = -Infinity;
  }

  returnedToInstagram(t) {
    this.returnedAt = t;
    for (const flow of this.flows.values()) flow.trailing = true;
  }

  observe(event, primary, instagramActive) {
    for (const [id, flow] of this.flows) {
      if (event.start_ms-flow.last > CONTINUATION_MS) this.flows.delete(id);
    }
    const previous = this.flows.get(event.message_flow);
    const trailing = primary === 'Instagram' && (event.start_ms <= this.returnedAt ||
      (previous?.trailing && (instagramActive || event.start_ms-this.returnedAt <= 1500)));
    this.flows.set(event.message_flow,{last:Math.max(event.start_ms,previous?.last ?? -Infinity),trailing});
    if (this.flows.size > 16) this.flows.delete(this.flows.keys().next().value);
    return primary !== 'WhatsApp' && !trailing;
  }
}

// A feed can finish loading before a quiet chat makes one short exchange.
// Require recently active Instagram, a fresh WhatsApp contact or exchange, a
// new receiver nomination, bytes both ways, and a second quiet Instagram bin.
// A name on its own, a busy feed or a background sync long after Home cannot qualify.
export function whatsappAfterFeed(data, since, contact) {
  if (!contact) return null;
  const bins = data.bins.slice(-36), end = bins.at(-1).t;
  for (let i = bins.length-2; i>=4 && end-bins[i].t <= 1000; i--) {
    const b = bins[i], next = bins[i+1];
    if (bins[i-4].t-250 < since || !b.switch_diagnostics?.pending_services?.includes('whatsapp')) continue;
    const [up,down] = b.bytes?.whatsapp ?? [];
    if (!(up >= 256 && down >= 128 && up+down >= 1024) || Math.abs(contact.t-b.t) > 500) continue;
    if (!bins.slice(i-4,i).every(v=>v.bytes?.whatsapp?.[0] < 128)) continue;
    const igQuiet = v => v.bytes?.instagram?.[0] < 256 && v.bytes?.instagram?.[1] < 4096;
    if (![bins[i-1],b,next].every(igQuiet)) continue;
    const wasLoading = bins.slice(0,i-1).some(v=>v.t-250>=since && v.t>=b.t-8000 &&
      v.bytes?.instagram?.[0]>=512 && v.bytes.instagram[1]>=1024);
    if (wasLoading) return {up:b.t,down:next.t};
  }
  return null;
}

// An outgoing non-keepalive-sized record by itself has no "app open" meaning.
// Use it only alongside a new nomination and a separate two-way exchange.
function accompanyingChatWrite(data, since, start, through) {
  return data.chat_clues?.usable && data.chat_clues.typing_evidence?.records?.some(r =>
    r.flow && r.direction === 'up' && r.evidence_source === 'encrypted_record' &&
    Number.isSafeInteger(r.packet) && Number.isSafeInteger(r.record_index) &&
    r.bytes >= 50 && r.bytes <= 256 && Number.isFinite(r.start_ms) &&
    r.start_ms >= Math.max(since,start-1000) && r.start_ms <= r.complete_ms &&
    r.complete_ms <= through && r.emitted_ms >= r.complete_ms && r.emitted_ms <= data.now_ms &&
    data.now_ms-r.emitted_ms <= 2000);
}

// A small client request on an established WhatsApp connection can be followed
// by a reply even when the person opens a chat without sending or typing.
// Require the observed order on the SAME named connection and a quiet lead-in.
export function quietWhatsAppExchange(data, names, since) {
  const bins = data.bins.slice(-10);
  const end = bins.at(-1).t;
  for (const link of data.named_connections ?? []) {
    if (names.get(link.packet)?.label !== 'WhatsApp') continue;
    const up = link.up_ms, down = link.down_ms;
    if (!Number.isFinite(up) || !Number.isFinite(down) || down <= up ||
        down-up > 750 || down >= end || end-down > 500 || up < since) continue;
    const request = bins.find(b => b.t-250 <= up && up < b.t);
    const reply = bins.find(b => b.t-250 <= down && down < b.t);
    const first = request?.bytes?.whatsapp, response = reply?.bytes?.whatsapp?.[1];
    if (!(first?.[0] >= 192 && response > 0)) continue;
    const corroborated = reply.t > request.t && first[0]+first[1] >= 1024 &&
      request.switch_diagnostics?.pending_services?.includes('whatsapp') &&
      accompanyingChatWrite(data, since, up, down);
    if (!corroborated && response < 64) continue;
    const before = bins.filter(b => b.t >= request.t-1000 && b.t < request.t);
    if (before.length !== 4 || before[0].t-250 < since ||
        !before.every(b => b.bytes?.whatsapp?.[0] < 128)) continue;
    const overlap = bins.filter(b => b.t >= request.t-500 && b.t <= reply.t);
    // Ongoing Instagram requests or media bursts still support the incumbent.
    if (!corroborated && !overlap.every(b => b.bytes?.instagram?.[0] < 256 && b.bytes?.instagram?.[1] < 4096)) continue;
    return {up, down, corroborated};
  }
  return null;
}

// The WhatsApp record reader can recognise an established chat transport even
// when that connection never advertised a product hostname to this session.
export function quietChatExchange(data, since) {
  const source = data.chat_clues?.typing_evidence;
  // Records enter this list only after the receiver recognised the WhatsApp
  // transport. A connection can close before the UI reads its final reply.
  if (!data.chat_clues?.usable || !Array.isArray(source?.records)) return null;
  const end = data.bins.at(-1).t;
  const rows = (source.records ?? []).filter(r => r.evidence_source === 'encrypted_record' &&
    r.flow && Number.isSafeInteger(r.packet) && Number.isSafeInteger(r.record_index) &&
    Number.isFinite(r.emitted_ms) && r.emitted_ms <= data.now_ms &&
    Number.isFinite(r.start_ms) && r.start_ms >= Math.max(since, end-2500) &&
    Number.isFinite(r.complete_ms) && r.complete_ms < end && r.complete_ms >= r.start_ms);
  for (const reply of rows.slice().reverse()) {
    if (reply.direction !== 'down' || reply.bytes === 47 || end-reply.complete_ms > 500) continue;
    const writes = rows.filter(r => r.flow === reply.flow && r.direction === 'up' &&
      r.complete_ms <= reply.start_ms && reply.start_ms-r.start_ms <= 750);
    const distinct = new Set(writes.map(r => r.packet+'/' +r.record_index));
    if (distinct.size < 2 || !writes.some(r => r.bytes >= 50)) continue;
    const up = Math.min(...writes.map(r => r.start_ms));
    if (up-1000 < since || rows.some(r => r.flow === reply.flow && r.direction === 'up' &&
        r.start_ms >= up-1000 && r.start_ms < up)) continue;
    const overlap = data.bins.filter(b => b.t > up-500 && b.t-250 <= reply.complete_ms);
    const replies = rows.filter(r => r.flow === reply.flow && r.direction === 'down' &&
      r.start_ms >= up && r.complete_ms <= reply.complete_ms && r.bytes !== 47);
    const chatBurst = distinct.size >= 3 && new Set(replies.map(r => r.packet+'/'+r.record_index)).size >= 2;
    if (chatBurst || (overlap.length && overlap.every(b => b.bytes?.instagram?.[0] < 256 && b.bytes?.instagram?.[1] < 4096)))
      return {up, down:reply.complete_ms, flow:reply.flow};
  }
  return null;
}

export function recentWhatsAppRequest(data, since) {
  const bins = data.bins.slice(-8).filter(b => b.t-250 >= since);
  if (!bins.some(b => b.bytes?.whatsapp?.[1] >= 48)) return -Infinity;
  return bins.findLast(b => b.bytes?.whatsapp?.[0] >= 192)?.t ?? -Infinity;
}

// A named connection may finish before it is old enough to enter the
// named_connections list. Use two different completed receiver bins, once.
export function briefWhatsAppExchange(data, since, receiverChanged = false) {
  const bins = data.bins.slice(-10);
  const end = bins.at(-1).t;
  for (let i = 4; i+1 < bins.length; i++) {
    const first = bins[i];
    const [up, down] = first.bytes?.whatsapp ?? [];
    if (bins[i-4].t-250 < since || !first.switch_diagnostics?.pending_services?.includes('whatsapp') ||
        !(up >= 192 && down >= 0) ||
        !bins.slice(i-4,i).every(b => b.bytes?.whatsapp?.[0] < 128)) continue;
    let sent = up, received = down;
    for (const next of bins.slice(i+1, i+4)) {
      const [out, back] = next.bytes?.whatsapp ?? [];
      if (!(out >= 0 && back >= 0)) break;
      // The initial request and reply can straddle a bin boundary. Their size
      // accumulates, but a separate later follow-up is still required.
      const followed = sent >= 256 && received >= 128 && sent+received >= 1024 &&
        out >= 48 && back >= 64 && out+back >= 160;
      sent += out; received += back;
      if (!followed || end-next.t > 500) continue;
      // On a warm visit there may only be one chat write. Trust the receiver's
      // NEW WhatsApp choice over a draining Instagram feed only when that write
      // corroborates this separate, nominated two-way exchange.
      const corroborated = receiverChanged && accompanyingChatWrite(data, since, first.t, next.t);
      if (corroborated) return {up:first.t, down:next.t, corroborated:true};
      const overlap=bins.filter(b=>b.t >= first.t-500 && b.t <= next.t);
      if (overlap.every(b=>b.bytes?.instagram?.[0] < 256 && b.bytes?.instagram?.[1] < 4096))
        return {up:first.t,down:next.t};
    }
  }
  return null;
}
