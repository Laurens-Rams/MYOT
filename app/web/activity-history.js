// Completed graph bins are transferred once. Evidence clocks and live flags
// always come from the newest response; cached history cannot make input fresh.
export class ActivityHistory {
  constructor() { this.phones = new Map(); }
  cursors() {
    return Object.fromEntries([...this.phones].map(([id, h]) =>
      [id, {stream: h.stream, after: h.end}]));
  }
  merge(state) {
    const seen = new Set();
    for (const phone of state.wifi?.phones || []) {
      const data = phone.phone_activity;
      if (!data?.stream_id || !data.history) continue;
      seen.add(phone.id);
      const h = data.history, old = this.phones.get(phone.id);
      const reuse = h.mode === 'delta' && !h.reset && old?.stream === data.stream_id
        && h.after_ms === old.end && h.end_ms >= old.end;
      // During recovery keep the server's unavailable state and cleared view.
      // A new stream will reset the cache before it can show new evidence.
      if (data.reader_recovery?.state === 'recovering') {
        this.phones.delete(phone.id);
        continue;
      }
      // Most audio/control polls land between completed 250 ms bins. Reuse
      // immutable history only; the clock, availability and cues are new.
      if (reuse && h.end_ms === old.end && !data.bins?.length && !data.traffic_detail?.rows?.length) {
        data.bins = old.bins;
        if (data.traffic_detail) data.traffic_detail = {...data.traffic_detail, rows:old.rows};
        continue;
      }
      const bins = [...(reuse ? old.bins : []), ...(data.bins || [])]
        .filter(b => b.t > h.end_ms - 60000).slice(-240);
      const rows = [...(reuse ? old.rows : []), ...(data.traffic_detail?.rows || [])]
        .filter(r => r[0] > h.end_ms - 10000).slice(-10000);
      this.phones.set(phone.id, {stream: data.stream_id, end: h.end_ms, bins, rows});
      data.bins = bins;
      if (data.traffic_detail) data.traffic_detail = {...data.traffic_detail, rows};
    }
    for (const id of this.phones.keys()) if (!seen.has(id)) this.phones.delete(id);
    return state;
  }
}
