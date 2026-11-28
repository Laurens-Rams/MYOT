import { soundTailActive } from "./sound-transitions.js";
import { WhatsAppModels } from "./whatsapp-models.js";
import { WhatsAppLivePlayer } from "./whatsapp-live-player.js";
import { whatsappSettings } from "./whatsapp-live-settings.js";
import { PacketNotes } from "./packet-notes.js";
import { musicPermission } from "./signal-bridge.js";
import { activityPitch, pitchAtFraction } from "./piano-activity-pitch.js";
import { singingKeys, typingVoicing } from "./piano-performance.js";
import { PianoSendLine } from "./piano-send.js";
import { pianoPhotoVoicing } from "./piano-photo.js";
import { PianoBackground } from "./piano-background.js";
import { roleTrial, roleTrialSettings, PianoRolePlayer, PianoRoleBackground, trialChord } from "./piano-role-trial.js";
import { PianoLayerPlayer } from "./piano-layer-player.js";
import { flowingChordNote } from "./piano-shared-harmony.js";
import { ensembleHarmony, ensembleMusicState } from "./ensemble-harmony.js";
import { PianoTypingLine } from "./piano-typing-line.js";
import { PianoActivityEffects } from "./piano-activity-effects.js";
import { PianoActivityMusic, recordingVoicing, callLinePitch } from "./piano-activity-music.js";
import { loadActivitySettings } from "./phone-activity-model.js";
import { OutgoingBurstNotes } from "./outgoing-burst-notes.js";
class WhatsAppPianoStyle {
  constructor({ engine, now, readTraffic, tuneTyping = null, typingPreview = null, modelsFactory = () => new WhatsAppModels(), readSettings = whatsappSettings, pitchFor = (state, track, bytes, freedom, reach, hand) => activityPitch(state, track, bytes, freedom, reach, hand, readSettings()), ensemble = ensembleHarmony, onAccompaniment = null, sendHits, photoHits, videoHits, shapeHit = (hit) => hit, readLineSettings = () => loadActivitySettings(globalThis.localStorage) }) {
    this.tuneTyping = tuneTyping, this.typingPreview = typingPreview, this.trafficNotes = /* @__PURE__ */ new Map(), this.quietVoicings = /* @__PURE__ */ new Map(), Object.assign(this, { engine, now, readTraffic, modelsFactory, readSettings, pitchFor, readLineSettings, ensemble, onAccompaniment, sendHits, photoHits, videoHits, shapeHit }), this.activityGate = new PianoActivityEffects(), this.activityMusic = /* @__PURE__ */ new Map(), this.activities = /* @__PURE__ */ new Map(), this.ready = !1, this.epoch = 0, this.players = [], this.packets = /* @__PURE__ */ new Map(), this.backgrounds = /* @__PURE__ */ new Map(), this.harmonies = /* @__PURE__ */ new Map(), this.typingLines = /* @__PURE__ */ new Map(), this.sendLines = /* @__PURE__ */ new Map(), this.message = "Select WhatsApp phrases and start Piano";
  }
  start() {
    if (this.loading || this.models || !this.readSettings().enabled) return;
    ++this.epoch;
    const models = this.models = this.modelsFactory();
    this.ready = !0, this.message = "Original Piano Genie ready · distance sets every new note";
    const Player = this.layered ? PianoLayerPlayer : this.trial ? PianoRolePlayer : WhatsAppLivePlayer;
    this.players = Array.from({ length: 5 }, (_, i) => new Player({
      track: i + 1,
      now: this.now,
      sendHits: this.sendHits,
      photoHits: this.photoHits,
      videoHits: this.videoHits,
      generate: (...args) => models.generate(...args),
      play: (hit) => this.play(hit),
      release: (all, reason) => {
        all ? (this.engine.resetTrack(i + 1), this.typingLines.delete(i + 1), this.sendLines.delete(i + 1), this.quietVoicings.delete(i + 1)) : (this.engine.busy?.[i] && this.engine.cancelPendingTrack?.(i + 1), this.engine.audio?.releaseGroup("whatsapp-ordinary", i + 1, reason === "typing" ? 0.2 : 0.04), reason !== "typing" && this.engine.audio?.releaseGroup("whatsapp-typing", i + 1, 0.14), this.engine.audio?.releaseGroup("whatsapp-send", i + 1, 0.16));
      }
    }));
  }
  play(hit) {
    hit = this.shapeHit(hit);
    const o = roleTrialSettings(this.readSettings()), hand = hit.hand ?? (this.trial ? hit.group === "ordinary" ? "left" : "right" : null), activity = this.activities.get(hit.track), music = this.activityMusic.get(hit.track), progression = o.progression && !activity?.video, thresholdNote = ["callShout", "callAudioAttack", "callCameraAttack"].includes(hit.kind);
    if (!!activity?.thresholdCall !== thresholdNote || hit.activityPart === "recording" && !music?.recording || ["video", "audio"].includes(hit.activityPart) && !activity?.[hit.activityPart]) return null;
    const pitchState = progression ? ensembleMusicState(this.state) : this.state;
    let pitch = this.pitchFor(pitchState, hit.track, hit.bytes, o.freedom, hit.registerReach ?? 1, hand, hit);
    if (!pitch.allowed.length) return null;
    if (progression && (pitch = this.ensemble.apply(this, hit.track, this.state, pitch, hit, this.now()), this.harmonies.set(hit.track, this.ensemble.harmony), hit.group === "ordinary")) {
      const background2 = this.backgrounds.get(hit.track);
      background2 && (background2.harmonyStep = this.ensemble.harmony.step);
    }
    if (this.onAccompaniment && (hit.trialChord || hit.flowingChord)) return this.onAccompaniment({ track: hit.track, pitch, hit });
    const start = music?.lineStarts.get(hit.activityPart), note = hit.kind === "callLine" ? callLinePitch(pitch, hit, start?.id === hit.lineGesture ? start.note : void 0) : pitchAtFraction(hit.chordNote ? pitch.chord : pitch.allowed, hit.pitchFraction);
    if (note === null) return null;
    let melodic = !hit.trialChord && !hit.flowingChord && (hit.modelAtAttack || hit.group === "ordinary");
    const background = hit.backgroundEvent ? this.backgrounds.get(hit.track) : null;
    let line;
    (hit.trialMelody || hit.freeGenie) && (line = this.typingLines.get(hit.track), line || (line = new PianoTypingLine(), this.typingLines.set(hit.track, line)));
    const keys = hit.freeGenie ? pitch.allowed : line ? line.keys(pitch, hit, this.now()) : background ? background.keys(hit, pitch.allowed) : hit.modelAtAttack ? singingKeys(pitch, hit.kind === "recordingMelody" ? music?.lastMelody : this.engine.lastNotes?.[hit.track - 1], hit.role, o.expression, hit.tension) : pitch.allowed;
    let sendLine;
    hit.sendRole && (sendLine = this.sendLines.get(hit.track), sendLine || (sendLine = new PianoSendLine(), this.sendLines.set(hit.track, sendLine)));
    let fixedNotes = hit.duetOffsets ? recordingVoicing(hit.synthRecording ? { ...pitch, allowed: pitch.chord } : pitch, hit.duetOffsets) : hit.flowingChord ? [flowingChordNote(pitch, hit.chordStep)] : hit.trialChord ? trialChord(pitch, this.quietVoicings.get(hit.track) || []) : sendLine ? sendLine.notes(pitch, hit, this.now()) : hit.photoChord ? pianoPhotoVoicing(pitch, hit) : hit.kind === "typing" ? typingVoicing(pitch, note, hit.chordVoices) : [note];
    if (hit.kind === "callLine" && hit.lineStep === void 0 && music?.lastLineNotes[hit.activityPart] === note || !melodic && !fixedNotes.length) return null;
    const previous = line ? line.chord(hit) : this.engine.lastChords?.[hit.track - 1] || [];
    hit.recallPair && previous.length && (fixedNotes = [...new Set(previous.slice(0, hit.chordVoices).map((n) => pitch.allowed.reduce((a, b) => Math.abs(b - n) < Math.abs(a - n) ? b : a)))], melodic = !1);
    const velocity = hit.velocity * (hit.trialChord ? Math.sqrt(Math.min(3, fixedNotes.length) / fixedNotes.length) : 1) * (hit.sendRole === "rolled" || hit.photoRole === "roll" ? Math.sqrt(hit.chordVoices / Math.min(hit.chordVoices, pitch.chord.length)) : 1), previousTyping = hit.freeGenie && this.now() - (line?.last?.at ?? -1 / 0) < 3 ? line.last : null, input = {
      ...hit,
      ...previousTyping ? { previousTypingNote: previousTyping.note, previousTypingHarmony: previousTyping.harmonyStep } : {},
      velocity,
      hand,
      group: `whatsapp-${hit.group || "ordinary"}`,
      time: this.engine.currentTime + Math.max(8e-3, (hit.at ?? this.now()) - this.now()),
      reason: "Traffic",
      harmonyAmount: 0,
      polyphony: this.trial || this.layered ? 24 : 16,
      restrike: !0,
      restrikeGroup: !!(this.trial || this.layered),
      ...this.trial || this.layered ? { mergeWindow: hit.mergeWindow ?? (hit.group === "video" ? 0.12 : hit.group === "send" ? 0.085 : hit.group === "typing" || hit.photoRole ? 0.07 : 0), restrikeTail: hit.photoRole ? 0.12 : hit.group === "send" ? 0.1 : 0.075 } : {},
      ...progression ? { harmonyRoot: pitch.harmonyRoot, harmonyName: pitch.harmonyName, harmonyStep: pitch.harmonyStep, harmonyAllowed: pitch.allowed, harmonyChord: pitch.chord } : {},
      level: pitch.position * 10,
      distanceLed: !0,
      button: hit.button ?? pitch.button,
      deltaTime: hit.deltaTime ?? (hit.kind === "typing" ? o.phraseSeconds / o.phraseNotes : 1 / o.ordinaryRate),
      temperature: background ? hit.temperature : o.temperature,
      repeatLimit: background ? hit.repeatLimit : 2,
      soloFreedom: background ? hit.soloFreedom : !0,
      modelVoices: hit.chordVoices ?? 1,
      chordLevel: 1,
      ...melodic ? { keyList: keys, harmonyKeys: hit.kind === "typing" ? pitch.chord : keys, modelOnly: !0 } : { keyList: fixedNotes, fixedNote: fixedNotes[0], structuredNotes: fixedNotes, modelOnly: !1 }
    };
    hit.pedalLift && this.engine.audio?.liftPedal?.(hit.track, input.group, 0.32);
    const quietEpoch = this.epoch, quietIdentity = this.backgrounds.get(hit.track)?.identity, typingLead = hit.kind === "typing" && hit.group === "typing" && melodic && this.tuneTyping, result = this.engine.hit(typingLead ? this.tuneTyping(input, pitch) : input);
    return hit.trialChord && Promise.resolve(result).then((note2) => {
      Number.isInteger(note2) && this.ready && quietEpoch === this.epoch && quietIdentity === this.backgrounds.get(hit.track)?.identity && this.quietVoicings.set(hit.track, fixedNotes);
    }), music && (hit.kind === "recordingMelody" || hit.kind === "callLine") && Promise.resolve(result).then((note2) => {
      this.activityMusic.get(hit.track) !== music || !Number.isInteger(note2) || (hit.kind === "recordingMelody" ? music.lastMelody = note2 : (music.lastLineNotes[hit.activityPart] = note2, hit.lineStep === 0 ? music.lineStarts.set(hit.activityPart, { id: hit.lineGesture, note: note2 }) : hit.lineStep === 1 && music.lineStarts.get(hit.activityPart)?.id === hit.lineGesture && music.lineStarts.delete(hit.activityPart)));
    }), line && Promise.resolve(result).then((note2) => {
      this.typingLines.get(hit.track) === line && line.played(hit, note2, this.now(), this.engine.lastChords?.[hit.track - 1] || [note2], pitch.harmonyStep);
    }), background && Promise.resolve(result).then((note2) => background.played(hit, note2, pitch.allowed)), result;
  }
  async glideNextChord(track, settings = {}) {
    const o = roleTrialSettings(this.readSettings()), background = this.backgrounds.get(track), now = this.now();
    if (!this.ready || !this.engine.enabled || !background?.active || !o.progression || this.engine.busy?.[track - 1]) return { message: "Waiting for Piano accompaniment" };
    const ringing = this.engine.audio?.ringingChord?.(track) || [], remembered = this.quietVoicings.get(track) || ringing;
    if (!remembered.length && !this.onAccompaniment) return { message: "Waiting for the first Piano chord" };
    const interval = 3.8 - 2.2 * (this.state?.graph?.tracks?.find((t) => t.track === track)?.closeness ?? 0.5), hit = { track, at: now, kind: "backgroundChord", group: "ordinary", trialChord: !0, advanceHarmony: !0, glideChord: !0, renewChord: !0, renewFrom: remembered, shakeAmount: settings.amount ?? 0.8, glideSeconds: settings.pianoGlide, glideTouch: settings.pianoTouch, bytes: 0, velocity: 0.22 * (o.ordinaryLevel ?? 0.55), accent: 0.02, duration: Math.max(1, interval * 0.8), release: 1, preserveArticulation: !0 }, result = await this.play(hit);
    if (!Number.isInteger(result)) return { message: "Chord glide unavailable" };
    background.lastAt = now, background.nextAt = now + interval, background.step = 0, background.harmonyStep = this.ensemble.harmony.step;
    const player = this.players[track - 1];
    return player && (player.queue = player.queue.filter((h) => h.group !== "ordinary")), { message: "C · renewed swell into the next chord" };
  }
  tick({ state, receivedAt, packet, enabled }) {
    const o = roleTrialSettings(this.readSettings()), now = this.now();
    this.state = state;
    const mode = `${o.roleTrial}|${o.layered}|${o.progression}|${o.quietStyle}`;
    if (this.mode !== mode && (this.stop(), this.trial = roleTrial(o), this.layered = o.layered, this.mode = mode), enabled && this.start(), enabled && o.method === "rnn" && !this.rnnLoading && !this.rnnReady && !this.rnnError) {
      const epoch = this.epoch;
      this.rnnLoading = !0, this.models.prepare("rnn").then(() => {
        epoch === this.epoch && (this.rnnReady = !0);
      }).catch((e) => {
        epoch === this.epoch && (this.rnnError = e.message);
      }).finally(() => {
        epoch === this.epoch && (this.rnnLoading = !1);
      });
    }
    o.method === "rnn" ? this.message = this.rnnError ? `ImprovRNN unavailable: ${this.rnnError}. Switch playing style away and back to retry.` : this.rnnReady ? "ImprovRNN ready · distance sets every new note" : "Loading ImprovRNN…" : this.message = o.method === "genie" ? "Original Piano Genie ready · distance sets every new note" : "Rules ready · distance sets every new note";
    const graph = state?.graph?.graph, piano = graph?.nodes.find((n) => n.id === "piano")?.params || {}, lineSettings = this.readLineSettings(), playable = enabled && !0;
    for (let track = 1; track <= 5; track++) {
      const permission = musicPermission(state, track, "piano"), device = permission.device, phone = state?.wifi?.phones?.find((p2) => p2.id === device?.id), simulated = device?.simulation || (state?.simulations || []).some((s) => s.track === track), active = !!(playable && !permission.hard && device?.admitted && permission.row?.fresh && !state?.connection_lost && now - receivedAt < 0.75 && phone?.associated && !simulated);
      if (playable && !permission.hard && device?.admitted && permission.row?.fresh && phone?.associated && !state?.connection_lost && now - receivedAt < 0.75 && soundTailActive(state, track)) {
        this.players[track - 1] && (this.players[track - 1].queue = []), this.engine.cancelPendingTrack?.(track);
        continue;
      }
      const p = { ...packet, enabled: !0, anchor: "distance" }, position = permission.row?.closeness ?? 0.5, identity = `${device?.id}|${permission.key}`, activity = this.activityGate.read(state, track, now, active, o), shoutThreshold = o.callShoutEnabled && o.callShoutPhone === device?.id ? o.callShoutKbps : null;
      activity.thresholdCall = activity.call && (shoutThreshold != null || o.callTrigger === "strong" && o.callLayers !== !1), this.activities.set(track, activity), active && o.progression && !activity.video ? this.harmonies.set(track, this.ensemble.join(this, track, state, now)) : (this.ensemble.leave(this, track), this.harmonies.delete(track));
      let music = this.activityMusic.get(track);
      music || (music = new PianoActivityMusic(track), this.activityMusic.set(track, music));
      const bpm = graph?.studio?.shared?.bpm ?? graph?.nodes.find((n) => n.id === "rhythm")?.params.bpm ?? 120, accompaniment = music.update({
        activity,
        data: phone?.phone_activity,
        now,
        position,
        options: o,
        lineSettings,
        shoutThreshold,
        bpm,
        swing: graph?.nodes.find((n) => n.id === "jazz")?.params.swing ?? 0.6
      });
      music.message = accompaniment.message;
      const player = this.players[track - 1], newestLines = new Map(accompaniment.hits.filter((h) => h.kind === "callLine").map((h) => [h.activityPart, h.lineGesture]));
      if (player && (player.queue = player.queue.filter((h) => !h.activityPart || (h.activityPart === "recording" ? accompaniment.recording : activity[h.activityPart] && (h.kind === "callShout" ? activity.thresholdCall : o.callLayers !== !1) && (!newestLines.has(h.activityPart) || h.lineGesture === newestLines.get(h.activityPart))))), accompaniment.entered && this.engine.audio?.releaseGroup("whatsapp-ordinary", track, 0.35), accompaniment.ended) for (const hand of ["left", "right"]) this.engine.audio?.releaseGroup(`whatsapp-recording-${hand}`, track, 0.28);
      let background = this.backgrounds.get(track);
      background || (background = this.trial ? new PianoRoleBackground(track) : new PianoBackground(track), this.backgrounds.set(track, background)), background.active && (!active || background.identity !== identity) && (this.engine.resetTrack(track), this.harmonies.delete(track), this.quietVoicings.delete(track));
      const harmony = this.harmonies.get(track);
      this.trial && background.active && harmony?.current && background.harmonyStep !== harmony.step && (background.lastAt = -1 / 0, background.nextAt = now, background.step = 0, background.harmonyStep = harmony.step, player && (player.queue = player.queue.filter((h) => h.group !== "ordinary")), this.engine.audio?.releaseGroup("whatsapp-ordinary", track, 0.35));
      const action = this.players[track - 1]?.update({
        data: phone?.phone_activity,
        identity: `${device?.id}|${permission.key}`,
        active: active && (o.method !== "rnn" || this.rnnReady),
        now,
        scene: {
          voice: "piano",
          bpm,
          position,
          typingPreview: o.method === "genie" ? this.typingPreview : null,
          continuousActive: activity.live && (activity.call || accompaniment.recording),
          suppressOrdinary: accompaniment.recording || activity.thresholdCall,
          contextFor: (cue) => this.pitchFor(state, track, cue.bytes, o.freedom, 1, this.trial ? "right" : null)
        },
        options: o
      });
      let mapper = this.packets.get(track);
      mapper || (mapper = new PacketNotes("piano", track, now), this.packets.set(track, mapper));
      const traffic = active ? this.readTraffic(track, now) : null;
      let fallback = this.trafficNotes.get(track);
      fallback || (fallback = new OutgoingBurstNotes(), this.trafficNotes.set(track, fallback));
      const outgoing = fallback.take(traffic, now, {
        enabled: o.trafficFallback !== !1,
        level: o.trafficFallbackLevel ?? 0.65,
        suppressed: !!action?.foreground || activity.call || accompaniment.recording
      });
      for (const hit of outgoing) this.play({ ...hit, track });
      const hits = mapper.take(traffic, now, { ...p, max_hz: Math.min(p.max_hz, o.ordinaryRate) }, position), notes = background.take({ now, active, identity, foreground: activity.thresholdCall || accompaniment.recording || !o.layered && action?.foreground, hits, state, options: o }).map((hit) => ({ ...hit, track, velocity: hit.velocity * (o.backgroundMode === "packets" ? packet.volume : 1) }));
      if (activity.call || accompaniment.recording) player?.enqueueActivity([...notes, ...accompaniment.hits]);
      else if (player?.enqueueBackground && (o.layered || this.trial && o.quietStyle === "flowing")) player.enqueueBackground(notes);
      else for (const hit of notes) this.play(hit);
    }
  }
  status() {
    return {
      enabled: this.readSettings().enabled,
      ready: this.ready,
      message: this.message,
      phones: this.players.map((p) => {
        const pitch = this.pitchFor(this.state, p.track, 0, this.readSettings().freedom, 1, this.trial ? "right" : null), left = this.trial ? this.pitchFor(this.state, p.track, 0, this.readSettings().freedom, 1, "left") : null, background = this.backgrounds.get(p.track);
        return { track: p.track, lastTypingChoice: p.lastTypingChoice, typingProgress: p.typingProgress, active: p.active || background?.active, outgoingTraffic: this.trafficNotes.get(p.track)?.status(this.now()), message: p.message, activityMessage: this.activityMusic.get(p.track)?.message, heard: p.heard.slice(-8), last: p.receipts.at(-1), position: pitch.position, range: [pitch.allowed[0], pitch.allowed.at(-1)], leftRange: left ? [left.allowed[0], left.allowed.at(-1)] : null, lastNote: this.engine.lastNotes?.[p.track - 1], backgroundBuild: background?.build || 0, backgroundPhrase: background?.phrase, harmony: this.activities.get(p.track)?.video ? void 0 : this.harmonies.get(p.track)?.current?.root, layers: [...p.layers?.values() || []].filter((l) => l.end > this.now()).length };
      })
    };
  }
  stop() {
    ++this.epoch, this.ensemble.leave(this), this.ready = !1, this.players.forEach((p) => p.stop()), this.players = [], this.packets.clear(), this.backgrounds.clear(), this.harmonies.clear(), this.typingLines.clear(), this.sendLines.clear(), this.activityGate.clear(), this.activityMusic.clear(), this.activities.clear(), this.trafficNotes.clear(), this.quietVoicings.clear(), this.models?.close(), this.models = null, this.loading = null, this.rnnReady = !1, this.rnnLoading = !1, this.rnnError = null, this.message = "Select WhatsApp phrases and start Piano";
  }
}
export {
  WhatsAppPianoStyle
};
