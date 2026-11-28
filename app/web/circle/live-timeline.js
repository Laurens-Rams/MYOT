import {CIRCLE_HISTORY_MS} from './circle-time.js';
import {LIVE_CATCHUP_MS} from './live-response.js';
// A presentation clock, not a new observation timestamp. Keep source times intact.
export class LiveClock {
  constructor(delay = 1000) { this.delay = delay; this.reset(); }
  reset() { this.value = 0; this.source = null; this.at = 0; this.frame = 0; this.active = false; }
  target(now) {
    if (this.source === null) return this.value;
    return Math.max(0, Math.min(this.source, this.source - this.delay + Math.max(0, now - this.at)));
  }
  observe(source, now) {
    if (!Number.isFinite(source) || source < 0) return;
    // Duplicate/cached and older replies must not move the anchor backwards.
    if (this.source !== null && source <= this.source) return;
    const resume = !this.active;
    this.source = source; this.at = now; this.active = true;
    if (resume) { this.value = Math.max(this.value, this.target(now)); this.frame = now; }
  }
  read(now) {
    const elapsed = Math.max(0, now - this.frame); this.frame = now;
    if (!this.active) return this.value;
    const target = this.target(now);
    // Slew small polling variations, and catch up after a hidden tab resumes.
    const rate = Math.max(.9, Math.min(1.1, 1 + (target - this.value - elapsed) / 1000));
    let next = elapsed > 2000 ? target : Math.min(target, this.value + elapsed * rate);
    // Live packets must not inherit seconds of lag from gentle 1.1x slewing.
    // Keep a short smooth catch-up, bounded by confirmed source time. Buffered
    // recording playback keeps its existing jitter handling and timing.
    if (this.delay === 0) next = Math.max(next, target - LIVE_CATCHUP_MS);
    this.value = Math.max(this.value, next);
    return this.value;
  }
  hold(now) { this.read(now); this.active = false; }
  finish(source, now) { this.hold(now); this.value = Math.max(this.value, source || 0); }
  follow(now) { if (this.active) this.value = Math.max(this.value, this.target(now)); this.frame = now; return this.value; }
}

export class AirfieldHistory {
  constructor() { this.reset(); }
  reset(phoneId = '') {
    this.phoneId = phoneId; this.epoch = ''; this.events = new Map();
    this.annotations = new Map(); this.annotationState = 'not_loaded';
    this.annotationCursor = null; this.annotationMissed = 0; this.trimmedNames = 0;
    this.end = null; this.coverage = 0; this.gap = false;
  }
  update(result) {
    const phones = result.phones || [];
    if (!this.phoneId) this.phoneId = phones[0]?.id || '';
    const phone = phones.find(p => p.id === this.phoneId);
    const available = result.state === 'connected' && phone?.associated && phone.epoch &&
      Number.isFinite(phone.now_ms) && !['unavailable', 'error', 'stalled'].includes(phone.state);
    // Recognition can be waiting for an app name while the packet stream is healthy.
    // A missing response is an outage, never a new stream or permission to switch phones.
    if (!available) return {phone, available: false, reset: false};
    const epoch = `${phone.epoch}:${phone.id}`, reset = epoch !== this.epoch;
    if (reset) {
      this.epoch = epoch; this.events.clear(); this.end = null; this.gap = false;
      this.annotations.clear(); this.annotationCursor = null; this.annotationMissed = 0;
      this.coverage = Math.max(0, phone.now_ms - phone.history_ms);
    }
    if (this.end !== null && phone.now_ms < this.end) return {phone, available: true, reset: false};
    const historyStart = Math.max(0, phone.now_ms - phone.history_ms);
    if (this.end !== null && historyStart > this.end + 500) {
      this.gap = true; this.coverage = historyStart; this.events.clear();
    }
    this.end = phone.now_ms;
    const details = phone.annotations || {state:'not_loaded', rows:[]};
    this.annotationState = details.state;
    if (details.state === 'available') {
      if (this.annotationCursor !== null) this.annotationMissed += Math.max(0, details.dropped_through - this.annotationCursor);
      this.annotationCursor = details.cursor; this.trimmedNames = details.trimmed_names;
      for (const [cursor,t,source,dir,protocol,flags,names,routerNs,decoderNs,delay] of details.rows) {
        this.annotations.set(cursor,[t,cursor,null,dir,protocol,null,null,null,flags,[],names,'',delay,routerNs,decoderNs,'annotation',source]);
      }
    }
    for (const [t, up, down] of phone.rows || []) {
      for (const [dir, size, offset] of [['up', up, 0], ['down', down, 1]]) {
        if (size <= 0) continue;
        const id = t * 2 + offset;
        this.events.set(id, [t,id,null,dir,'unavailable',size,size,size,[],[],[],'',null,null,null,'bin']);
      }
    }
    for (const [id, e] of this.events) if (e[0] < phone.now_ms - CIRCLE_HISTORY_MS) this.events.delete(id);
    for (const [id, e] of this.annotations) if (e[0] < phone.now_ms - CIRCLE_HISTORY_MS) this.annotations.delete(id);
    if (this.annotations.size > 4096) {
      const excess = this.annotations.size - 4096;
      for (const id of [...this.annotations.keys()].sort((a,b)=>a-b).slice(0,excess)) this.annotations.delete(id);
      this.annotationMissed += excess;
    }
    return {phone, available: true, reset};
  }
}
