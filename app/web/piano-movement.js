import { MotionScalePitch, motionPitchNotes } from "./motion-scale-pitch.js";
import { MovementHarmony, pianoResolution } from "./movement-harmony.js";
import { musicPermission } from "./signal-bridge.js";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), movementStyle = (state) => state?.graph?.graph?.studio?.piano_style === "movement";
function phraseState(state) {
  return movementStyle(state) ? { ...state, graph: { ...state.graph, tracks: state.graph.tracks.map((t) => ({ ...t, piano_active: !1, blues_active: !1 })) } } : state;
}
function movementResponse(rate, closeness, energy = 0.55) {
  const near = clamp(closeness, 0, 1), amount = clamp((rate - 3) / 17, 0, 1);
  return {
    hz: Math.min(12, (2 + 12 * amount ** 0.85) * (0.45 + 1.1 * clamp(energy, 0, 1)) * (0.38 + 0.62 * near ** 0.75)),
    velocity: (0.32 + 0.5 * amount ** 0.55) * (0.62 + 0.38 * near),
    accent: amount * (0.25 + 0.65 * near)
  };
}
class MovementPianoClock {
  constructor({ read = () => [], onHit = () => {
  }, onReset = () => {
  }, onPause = () => {
  } } = {}) {
    Object.assign(this, { read, onHit, onReset, onPause }), this.rows = /* @__PURE__ */ new Map(), this.sequence = 0, this.lastHits = Array(5).fill(-1 / 0), this.state = null, this.received = -1 / 0;
  }
  reset(track = null) {
    for (const [id] of this.rows) (track === null || id === track) && (this.rows.delete(id), this.onReset(id));
  }
  pause(track) {
    const row = this.rows.get(track);
    !row || row.paused || (row.paused = !0, row.moving = !1, row.phase = 0, row.harmony.reset(), row.lastResolution = 0, this.onPause(track));
  }
  hardStop(track, id = null) {
    const p = musicPermission(this.state, track, "piano", id);
    return p.hard || !this.state?.connection_lost && p.row?.fresh && !p.row.piano_active || p.row && this.rows.has(track) && p.row.generation !== this.rows.get(track).generation;
  }
  unavailable(track, id = null) {
    const sound = this.state?.graph?.graph?.nodes?.find((n) => n.id === "piano")?.params || {};
    this.hardStop(track, id) ? this.reset(track) : this.pause(track);
  }
  update(state, now) {
    (state?.graph?.session !== this.state?.graph?.session || movementStyle(state) !== movementStyle(this.state)) && this.reset(), this.state = state, this.received = now;
    for (const [track] of this.rows)
      this.hardStop(track) ? this.reset(track) : this.allowed(track) || this.unavailable(track);
  }
  allowed(track) {
    const s = this.state, g = s?.graph?.graph, t = s?.graph?.tracks?.find((t2) => t2.track === track);
    return movementStyle(s) && !this.hardStop(track) && s.running && !s.connection_lost && !s.output?.panic && t?.piano_active && t.fresh && g?.nodes.find((n) => n.id === "piano")?.params.enabled !== !1 && !g?.nodes.find((n) => n.id === `track-${track}`)?.params.muted;
  }
  tick(now) {
    if (!movementStyle(this.state)) {
      this.reset();
      return;
    }
    if (now - this.received > 1.5) {
      for (const [track] of this.rows) this.unavailable(track);
      return;
    }
    const graph = this.state.graph.graph, genie = graph.nodes.find((n) => n.id === "genie")?.params || {}, sound = graph.nodes.find((n) => n.id === "piano")?.params || {}, seen = /* @__PURE__ */ new Set();
    for (const frame of this.read(now * 1e3)) {
      const track = frame.track, device = this.state.devices?.find((d) => d.id === frame.id), liveUntil = (frame.deadline - 420) / 1e3;
      if (!this.allowed(track) || !device?.admitted || device.muted || !frame.id || frame.connected === !1) {
        this.unavailable(track, frame.id);
        continue;
      }
      if (!Number.isFinite(frame.controlRate) || !Number.isFinite(frame.at) || !Number.isFinite(frame.balance) || !Number.isFinite(frame.closeness) || now >= liveUntil) continue;
      seen.add(track);
      const generation = this.state.graph.tracks.find((t) => t.track === track)?.generation, identity = `${frame.identity}|${frame.id}|${generation}`;
      let row = this.rows.get(track);
      row?.identity !== identity && (this.reset(track), row = null), row || (row = { identity, generation, pitch: new MotionScalePitch(), harmony: new MovementHarmony(), lastResolution: 0, lastAt: null, lastTick: now, lastHit: this.lastHits[track - 1], phase: 0, moving: !1, note: null }, this.rows.set(track, row));
      const fresh = row.lastAt === null || frame.at > row.lastAt;
      if (row.lastAt !== null && frame.at < row.lastAt) continue;
      row.paused = !1;
      const music = graph.studio.overrides?.[track - 1] || graph.studio.shared, keys = motionPitchNotes({ ...genie, ...music }), harmony = row.harmony.observe({ style: genie.motion_harmony, notes: keys, ...music, identity, at: frame.at, now, rate: frame.controlRate, guarded: frame.guarded, resolveFor: 1.2 });
      harmony.resolutionId || (row.lastResolution = 0);
      const resolution = harmony.phase === "resolve" && harmony.resolutionId !== row.lastResolution, note = resolution ? harmony.note : row.pitch.observe(frame.balance, frame.at, identity, harmony.notes), dt = now - row.lastTick, stalled = dt > 0.2;
      if (row.lastTick = now, row.lastAt = frame.at, harmony.phase === "resolve" && !resolution) {
        row.moving = !1, row.phase = 0;
        continue;
      }
      const moving = frame.controlRate > 3 && !frame.guarded;
      if (!moving && !resolution || !Number.isInteger(note)) {
        row.moving = !1, row.phase = 0;
        continue;
      }
      const response = movementResponse(frame.controlRate, frame.closeness, genie.motion_energy ?? 0.55), onset = !row.moving && fresh;
      if (row.phase = stalled ? 0 : Math.min(1, row.phase + Math.max(0, Math.min(0.05, dt)) * response.hz), (resolution || onset || row.phase >= 1) && (!stalled || fresh) && now - row.lastHit >= 1 / 12) {
        row.phase = 0, row.lastHit = now, this.lastHits[track - 1] = now, row.note = note, resolution ? row.lastResolution = harmony.resolutionId : genie.motion_harmony === "fifth_tension" && row.harmony.played(note);
        const ending = resolution ? pianoResolution(keys, row.harmony.lastNote, music, sound) : {};
        if (resolution && !ending.resolutionNotes.length) continue;
        resolution && (row.note = ending.fixedNote), this.onHit({
          id: `motion-${++this.sequence}`,
          track,
          at: now,
          deadlineAt: liveUntil,
          fixedNote: note,
          keyList: keys,
          root: music.root,
          scale: music.scale,
          reason: resolution ? "Resolution" : "Movement",
          velocity: resolution ? 0.3 + 0.12 * frame.closeness : response.velocity,
          accent: resolution ? 0 : response.accent,
          softness: sound.softness,
          duration: sound.note_length ?? 0.45,
          release: sound.release ?? 1.2,
          harmonyAmount: 0,
          modelOnly: !1,
          ...ending
        });
      }
      row.moving = moving;
    }
    for (const [track] of this.rows) seen.has(track) || this.unavailable(track);
  }
  snapshot(base) {
    return base.map((t) => ({ ...t, active: !!this.rows.get(t.track) && !this.rows.get(t.track).paused, note: this.rows.get(t.track)?.note ?? null }));
  }
}
export {
  MovementPianoClock,
  movementResponse,
  movementStyle,
  phraseState
};
