import { WhatsAppPianoStyle } from "./whatsapp-live-session.js";
import { whatsappSettings } from "./whatsapp-live-settings.js";
import { tuneTypingGenie, typingPreview } from "./typing-genie-phrasing.js";
import { PacketNotes } from "./packet-notes.js";
import { packetSettings } from "./packet-note-settings.js";
import { trafficPianoPlaying as trafficPlaying } from "./traffic-playing.js";
import { musicPermission } from "./signal-bridge.js";
import { MovementPianoClock, movementStyle, phraseState } from "./piano-movement.js";
import { StudioPianoClock as PianoClock } from "./studio-runtime.js";
import { PianoEngine } from "./piano-engine.js";
import { horizontalCentered } from "./movement-expression.js";
import { PianoActivityEffects } from "./piano-activity-effects.js";
import { PianoCirclePublisher } from "./piano-circle-events.js";
import { VpnPiano } from "./vpn-piano.js";
import { withoutVpnPiano } from "./vpn-state.js";
class PianoSession {
  constructor({ api = null, onStatus = () => {
  }, onNote = () => {
  }, onVisualReset = () => {
  }, engine = null, now = () => performance.now() / 1e3, visualizeMuted = !1, readMotion = () => [], readTraffic = () => null } = {}) {
    Object.assign(this, { onStatus, onNote, onVisualReset, now, visualizeMuted, readMotion, readTraffic }), this.circleNotes = new PianoCirclePublisher(), this.vpnPiano = new VpnPiano(), this.actionMode = !1, this.packetMode = !1, this.packetSequence = 0, this.visualReady = !1, this.visualStarting = null, this.visualFailed = !1, this.destroyed = !1, this.remoteUntil = -1 / 0, this.lastHeartbeat = -1 / 0, this.enabled = !1, this.starting = !1, this.phase = "off", this.message = "Start sound to load the local piano.", this.lastState = null, this.lastStateAt = -1 / 0, this.epoch = 0, this.inFlight = /* @__PURE__ */ new Map(), this.timer = null, this.ticker = null, this.lastPublish = -1 / 0, this.engineState = {}, this.owner = crypto.randomUUID(), this.clock = new PianoClock({
      readTraffic,
      onHit: (hit) => this.hit(hit),
      onPhraseChange: (track) => {
        whatsappSettings().enabled || (this.inFlight.delete(track), this.engine?.cancelPendingTrack(track));
      },
      onLeft: (hit) => {
        if (!this.enabled || whatsappSettings().enabled) return;
        const time = this.engine.currentTime + Math.max(0, hit.at - this.now());
        this.engine.playLeftHand?.({ ...hit, time });
      },
      onLeftReset: (track) => {
        this.inFlight.delete("left"), this.keepTail(track || 1) ? (this.engine?.cancelPendingLeft?.(), (this.ringingLeft ??= /* @__PURE__ */ new Set()).add(track || 1)) : this.engine?.releaseLeftHand?.(track);
      },
      onReset: (track) => {
        this.inFlight.delete(track), this.releaseVoice(track), (this.enabled || this.visualReady && this.now() >= this.remoteUntil) && this.visualReset(track);
      }
    }), this.motion = new MovementPianoClock({
      read: readMotion,
      onHit: (hit) => this.hit(hit),
      onPause: (track) => {
        this.inFlight.delete(track), this.engine?.cancelPendingTrack(track);
      },
      onReset: (track) => {
        this.inFlight.delete(track), this.releaseVoice(track), this.visualReset(track);
      }
    }), this.engine = engine || new PianoEngine({ onStatus: (status) => {
      this.engineState = status, this.starting && (this.message = status.message || "Loading local model and piano samples…"), status.phase === "error" && (this.enabled || this.starting || this.visualReady) && this.fail(status.error || status.message || "Piano could not start."), this.publish();
    } }), this.whatsapp = new WhatsAppPianoStyle({ engine: this.engine, now: this.now, readTraffic, tuneTyping: tuneTypingGenie, typingPreview }), this.activityEffects = new PianoActivityEffects(), this.activityEffectStatus = [];
    const previousNote = this.engine.onNote;
    this.engine.onNote = (event) => {
      if (previousNote?.(event), event.silent ? !this.visualReady || this.now() < this.remoteUntil : !this.enabled) return;
      const player = this.whatsapp.players[event.track - 1];
      player?.typingProgress && !event.silent && event.kind === "typing" && event.cue === player.typingProgress.cue && (player.typingProgress.played++, event.typingChoiceCount && (player.lastTypingChoice = {
        note: event.note,
        count: event.typingChoiceCount,
        ...event.burstWindow ? { window: event.burstWindow, chord: event.harmonyName, position: event.level / 10 } : {}
      }));
      try {
        const note = { ...event, delay: Math.max(0, event.time - (event.silent ? this.now() : this.engine.currentTime)) };
        this.circleNotes.note(note, this.lastState, this.engine.audio, this.activityEffectStatus.find((s) => s.track === note.track)), this.onNote(note);
      } catch (error) {
        console.warn("Piano visual unavailable:", error.message);
      }
    }, typeof BroadcastChannel < "u" && (this.channel = new BroadcastChannel("airfield-piano-audio"), this.channel.onmessage = ({ data }) => {
      !data || data.owner === this.owner || (data.type === "claim" || data.type === "heartbeat" ? (this.remoteOwner = data.owner, this.remoteUntil = this.now() + 3, (this.enabled || this.starting) && this.stop("Sound is playing in another Mind Your Own Traffic tab.")) : data.type === "release" && data.owner === this.remoteOwner ? this.remoteUntil = -1 / 0 : data.type === "query" && this.enabled && this.channel.postMessage({ type: "heartbeat", owner: this.owner }));
    }, this.channel.postMessage({ type: "query", owner: this.owner }));
  }
  async start() {
    if (this.enabled || this.starting) return;
    const epoch = ++this.epoch;
    this.inFlight.clear(), this.remoteUntil = -1 / 0, this.visualFailed = !1, this.starting = !0, this.phase = "loading", this.message = "Loading local Piano Genie and piano samples…", this.channel?.postMessage({ type: "claim", owner: this.owner }), this.publish(!0);
    try {
      if (await this.engine.start(), this.epoch !== epoch) return;
      this.starting = !1, this.enabled = !0, this.phase = "ready", this.message = "Ready · five independent piano lines", this.visualizeMuted && (this.visualReady = !0), this.clock.jam.reset(this.now()), trafficPlaying(this.lastState) && this.clock.enable(!1, this.now()), this.activateClock(), this.publish(!0);
    } catch (error) {
      this.epoch === epoch && this.fail(error?.message || "Could not load the local piano.");
    }
  }
  activateClock() {
    this.clock.enable(!0, this.now());
    const age = this.now() - this.lastStateAt;
    if (this.lastState && age < this.clock.transportTimeout) {
      const graph = this.lastState.graph, current = { ...this.lastState, graph: { ...graph, tracks: graph?.tracks?.map((track) => ({ ...track, age_s: track.age_s + age })) } };
      this.clock.update(trafficPlaying(current) ? current : phraseState(current), this.now()), this.motion.update(current, this.now()), this.updateDepth(current);
    }
    this.ticker ||= new Worker(new URL("./piano-ticker.js", import.meta.url)), this.ticker.onmessage = () => this.tick(), this.ticker.postMessage("start"), this.timer ||= setInterval(() => this.publish(), 100);
  }
  prepareVisuals() {
    return !this.visualizeMuted || this.visualReady || this.visualStarting || this.visualFailed || this.destroyed ? this.visualStarting : (this.visualStarting = this.engine.prepareVisuals().then(() => {
      this.destroyed || (this.visualReady = !0, this.activateClock(), this.publish(!0));
    }).catch((error) => {
      this.visualFailed = !0, this.visualReady = !1, console.warn("Piano key display unavailable:", error.message);
    }).finally(() => {
      this.visualStarting = null;
    }), this.visualStarting);
  }
  keepTail(track) {
    const p = musicPermission(this.lastState, track, "piano");
    return !p.hard && !0 && (!!this.lastState?.connection_lost || !p.row?.fresh) && this.tailIdentities?.get(track) === p.key;
  }
  releaseVoice(track) {
    this.keepTail(track) ? (this.engine?.cancelPendingTrack(track), (this.ringingTails ??= /* @__PURE__ */ new Set()).add(track)) : (this.engine?.resetTrack(track), this.ringingLeft?.has(track) && this.engine?.releaseLeftHand?.(track), this.ringingLeft?.delete(track), this.ringingTails?.delete(track));
  }
  update(state) {
    const previous = this.lastState?.graph, incoming = state?.graph;
    if (previous?.session && incoming?.session === previous.session && Number.isInteger(previous.revision) && Number.isInteger(incoming.revision) && incoming.revision < previous.revision) return;
    this.lastState = state, this.lastStateAt = this.now(), this.tailIdentities ??= /* @__PURE__ */ new Map();
    for (let track = 1; track <= 5; track++) {
      const p = musicPermission(state, track, "piano");
      (this.ringingTails?.has(track) || this.ringingLeft?.has(track)) && (p.hard || this.tailIdentities.get(track) !== p.key) && this.releaseVoice(track), !p.hard && p.row?.fresh && this.tailIdentities.set(track, p.key);
    }
    const sound = incoming?.graph?.nodes?.find((node) => node.type === "piano")?.params || {}, generator = incoming?.graph?.edges?.find((e) => e.target === "piano" && e.targetPort === "notes")?.source || "genie", previousGenerator = previous?.graph?.edges?.find((e) => e.target === "piano" && e.targetPort === "notes")?.source || "genie";
    (generator !== previousGenerator || movementStyle(state) !== movementStyle(this.lastModeState)) && (this.motion.reset(), this.clock.reset(), this.inFlight.clear());
    const packetSound = packetSettings("piano");
    this.engine.setSound({ ...sound, ...packetSound.enabled && !whatsappSettings().enabled ? { attack: packetSound.attack } : {}, trackPans: [-0.35, -0.18, 0, 0.18, 0.35].map((pan, i) => horizontalCentered(state, state?.graph?.tracks?.find((r) => r.track === i + 1)?.closeness) ? 0 : pan) }), this.lastModeState = state;
    const ordinary = withoutVpnPiano(state);
    this.clock.update(trafficPlaying(ordinary) ? ordinary : phraseState(ordinary), this.lastStateAt), this.motion.update(ordinary, this.lastStateAt), this.updateDepth(state), this.updateActivityEffects(), state?.running && !state?.connection_lost && state?.graph?.tracks?.some((t) => t.track === 1 && t.piano_active && t.fresh) && this.prepareVisuals(), this.publish();
  }
  updateDepth(state) {
    const freshFor = Number.isFinite(state?.config?.stale_s) ? state.config.stale_s : 8;
    this.engine.setDistances?.(Array.from({ length: 5 }, (_, index) => {
      const track = index + 1, source = state?.graph?.tracks?.find((row) => row.track === track), age = Number.isFinite(source?.age_s) ? source.age_s : 1 / 0;
      return {
        track,
        closeness: Math.max(0, Math.min(1, Number(source?.closeness) || 0)),
        active: !!(state?.running && !state?.connection_lost && !state?.output?.panic && source?.piano_active && source?.fresh && age < freshFor)
      };
    }));
  }
  tick() {
    if (!this.enabled && !this.visualReady) return;
    this.updateActivityEffects();
    const status = this.engine.getStatus();
    if (this.enabled && (status.audioState === "suspended" || status.audioState === "closed")) {
      this.stop("Audio paused by the browser. Press Start sound to resume.");
      return;
    }
    const packet = packetSettings("piano"), actions = whatsappSettings().enabled;
    if (this.actionMode !== actions) {
      this.actionMode = actions, this.whatsapp.stop(), this.clock.reset(), this.motion.reset(), this.packetVoices = /* @__PURE__ */ new Map(), this.engine.releaseLeftHand?.();
      for (let t = 1; t <= 5; t++) this.engine.resetTrack(t);
    }
    const ordinary = withoutVpnPiano(this.lastState);
    actions && this.whatsapp.tick({ state: ordinary, receivedAt: this.lastStateAt, packet, enabled: this.enabled });
    for (const hit of this.vpnPiano.take(this.lastState, this.now(), this.lastStateAt, this.enabled)) this.hit(hit);
    if (!actions) {
      if (this.packetMode !== packet.enabled) {
        this.packetMode = packet.enabled, this.clock.reset(), this.motion.reset(), this.packetVoices = /* @__PURE__ */ new Map();
        for (let t = 1; t <= 5; t++) this.engine.resetTrack(t);
      }
      if (packet.enabled) {
        const now = this.now();
        this.packetVoices ??= /* @__PURE__ */ new Map();
        for (let track = 1; track <= 5; track++) {
          const permission = musicPermission(ordinary, track, "piano");
          let model = this.packetVoices.get(track);
          model || (model = new PacketNotes("piano", track, now), this.packetVoices.set(track, model));
          const allowed = this.enabled && !permission.hard && permission.row?.fresh && !this.lastState?.connection_lost && now - this.lastStateAt < 0.75, sample = allowed ? this.readTraffic(track, now) : null, hits = model.take(sample, now, packet, permission.row?.closeness ?? 0.5);
          if (!allowed) {
            model.wasAllowed && this.engine.resetTrack(track), model.wasAllowed = !1;
            continue;
          }
          model.wasAllowed = !0;
          for (const h of hits) this.hit({ id: ++this.packetSequence, track, at: h.at, deadlineAt: h.at + 0.12, reason: "Traffic", keyList: [h.note], fixedNote: h.note, structuredNotes: [h.note], modelOnly: !1, harmonyAmount: 0, velocity: h.velocity * packet.volume, duration: h.duration, release: h.release, sourceIds: h.sourceIds, polyphony: packet.polyphony });
        }
        return;
      }
      if (!trafficPlaying(this.lastState) && movementStyle(this.lastState)) this.motion.tick(this.now());
      else {
        const now = this.now();
        this.clock.tickMovement(this.readMotion(now * 1e3), now), this.clock.tick(now);
      }
    }
  }
  async hit(event) {
    if (whatsappSettings().enabled && !event.vpn || trafficPlaying(this.lastState) && event.reason !== "Traffic") return;
    const silent = !this.enabled, voice = event.voice === "left" ? "left" : event.track;
    if (silent && (event.voice === "left" || !this.visualReady || event.track !== 1 || this.now() < this.remoteUntil) || this.inFlight.has(voice)) return;
    this.inFlight.set(voice, event.id);
    const epoch = this.epoch;
    try {
      const now = this.now(), audioNow = silent ? now : this.engine.currentTime ?? this.engine.audioTime?.() ?? 0, input = {
        ...event,
        time: audioNow + Math.max(0, event.at - now),
        ...Number.isFinite(event.deadlineAt) ? { validUntil: audioNow + event.deadlineAt - now } : {}
      }, note = await (silent ? this.engine.hitSilent(input) : this.engine.hit(input));
      (this.enabled || this.visualReady) && epoch === this.epoch && Number.isFinite(note) && (!Number.isInteger(event.fixedNote) || event.distanceLed || event.reason === "Resolution" && !movementStyle(this.lastState)) && this.clock.played(event, note);
    } catch (error) {
      (this.enabled || this.visualReady) && epoch === this.epoch && this.fail(error?.message || "Piano note generation stopped.");
    } finally {
      this.inFlight.get(voice) === event.id && this.inFlight.delete(voice), this.publish();
    }
  }
  updateActivityEffects() {
    const o = whatsappSettings();
    if (!o.enabled) {
      this.activityEffects.clear(), this.activityEffectStatus = [], this.engine.setTrackColours?.(null);
      return;
    }
    const now = this.now(), active = this.enabled && !0 && now - this.lastStateAt < 0.75, ordinary = withoutVpnPiano(this.lastState);
    this.activityEffectStatus = Array.from({ length: 5 }, (_, i) => this.activityEffects.read(ordinary, i + 1, now, active)), this.engine.setTrackColours?.(this.activityEffectStatus.map((s) => s.callFilterGain * o.callFilterMax));
  }
  reset() {
    this.vpnPiano.reset(), this.whatsapp.stop(), this.motion.reset(), this.clock.reset(), this.message = "New phrases · five musical memories reset", this.publish(!0);
  }
  stop(message = "Muted · press Start sound to resume") {
    this.vpnPiano.reset(), this.whatsapp.stop(), (this.enabled || this.starting) && this.visualReset(null), (this.enabled || this.starting) && this.channel?.postMessage({ type: "release", owner: this.owner }), this.epoch++, this.enabled = !1, this.starting = !1, this.activityEffects.clear(), this.activityEffectStatus = [], this.engine.setTrackColours?.(whatsappSettings().enabled ? Array(5).fill(0) : null), this.motion.reset(), this.engine.stop(), trafficPlaying(this.lastState) && this.clock.reset(), this.visualReady || (this.clock.enable(!1, this.now()), this.ticker?.postMessage("stop"), clearInterval(this.timer), this.timer = null), this.inFlight.clear(), this.phase = "off", this.message = message, this.publish(!0);
  }
  fail(message) {
    this.visualReady = !1, this.visualFailed = !0, this.stop(message), this.phase = "error", this.message = message, this.publish(!0);
  }
  visualReset(track) {
    this.enabled && this.circleNotes.clear(track);
    try {
      this.onVisualReset(track);
    } catch (error) {
      console.warn("Piano visual unavailable:", error.message);
    }
  }
  publish(force = !1) {
    const now = this.now();
    if (!force && now - this.lastPublish < 0.095) return;
    this.lastPublish = now, this.enabled && now - this.lastHeartbeat >= 1 && (this.lastHeartbeat = now, this.channel?.postMessage({ type: "heartbeat", owner: this.owner }));
    const status = this.engine?.getStatus?.() || this.engineState;
    this.onStatus({ ...status, whatsapp: { ...this.whatsapp?.status(), activityEffects: this.activityEffectStatus }, state: this.phase, message: this.message, visualReady: this.visualReady, tracks: movementStyle(this.lastState) ? this.motion.snapshot(this.clock.snapshot()) : this.clock.snapshot(), jam: this.clock.settings.jazz ? this.clock.jam.status(now) : null });
  }
  destroy() {
    this.destroyed = !0, this.visualReady = !1, this.stop(), this.ticker?.terminate(), this.channel?.close(), this.circleNotes.close(), this.engine.dispose?.();
  }
}
export {
  PianoSession
};
