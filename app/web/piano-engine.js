import { PianoAudio } from "./piano-audio.js";
import { chordNotes } from "./piano-harmony.js";
const clamp = (value, min, max, fallback) => Number.isFinite(Number(value)) ? Math.max(min, Math.min(max, Number(value))) : fallback;
function normalizeHit(input = {}) {
  const track = Number(input.track);
  if (!Number.isInteger(track) || track < 1 || track > 5) throw new Error("Piano track must be 1–5.");
  const keyList = [...new Set((input.keyList || Array.from({ length: 37 }, (_, i) => i + 48)).filter((value) => Number.isInteger(value) && value >= 21 && value <= 108))].sort((a, b) => a - b);
  if (!keyList.length) throw new Error("Choose at least one piano note in MIDI range 21–108.");
  return {
    ...input,
    track,
    keyList,
    button: Math.round(clamp(input.button, 0, 7, 0)),
    deltaTime: clamp(input.deltaTime, 0, 30, 0.5),
    temperature: clamp(input.temperature, 0, 1, 0.25),
    repeatLimit: Math.round(clamp(input.repeatLimit, 0, 8, 0)),
    harmonyAmount: clamp(input.harmonyAmount, 0, 1, 0),
    chordMotion: clamp(input.chordMotion, 0, 1, 0.85),
    chordLevel: clamp(input.chordLevel, 0.5, 1.5, 1.25),
    velocity: clamp(input.velocity, 0.01, 1, 0.45),
    duration: clamp(input.duration, 0.04, 8, 0.45)
  };
}
class PianoEngine {
  constructor({ onStatus = () => {
  }, onNote = () => {
  }, audio, workerFactory, now = () => performance.now() / 1e3 } = {}) {
    this.onStatus = onStatus, this.onNote = onNote, this.now = now, this.sound = {}, this.audio = audio || new PianoAudio({ onState: () => this._emit() }), this.workerFactory = workerFactory || (() => new Worker(new URL("./piano-genie-worker.js", import.meta.url))), this.worker = null, this.phase = "idle", this.error = null, this.enabled = !1, this.modelLoaded = !1, this.modelCount = 0, this.backend = "not-loaded", this.samplesCompleted = 0, this.samplesTotal = 30, this.pending = /* @__PURE__ */ new Map(), this.sequence = 0, this.session = 0, this.generations = Array(6).fill(0), this.noteCounts = Array(6).fill(0), this.lastNotes = Array(6).fill(null), this.lastChords = Array.from({ length: 6 }, () => []), this.harmonyVoicings = Array.from({ length: 6 }, () => []), this.chordIndices = Array(6).fill(0), this.busy = Array(6).fill(!1), this.inferenceMs = 0, this.droppedHits = 0;
  }
  get output() {
    return this.audio;
  }
  get audioState() {
    return this.audio.context?.state || "not-started";
  }
  get currentTime() {
    return this.output?.currentTime ?? this.now();
  }
  audioTime() {
    return this.currentTime;
  }
  getStatus() {
    const audioState = this.audioState;
    return {
      phase: this.enabled && this.phase === "ready" && audioState !== "running" ? "suspended" : this.phase,
      output: "piano",
      enabled: this.enabled,
      error: this.error,
      modelLoaded: this.modelLoaded,
      samplesLoaded: this.audio.loaded,
      samplesCompleted: this.samplesCompleted,
      samplesTotal: this.samplesTotal,
      modelCount: this.modelCount,
      backend: this.backend,
      audioState,
      peak: this.audio.peak(),
      maxPeak: this.audio.lastPeak || 0,
      noteCounts: this.noteCounts.slice(0, 5),
      lastNotes: this.lastNotes.slice(0, 5),
      lastChords: this.lastChords.slice(0, 5).map((notes) => [...notes]),
      chordIndices: this.chordIndices.slice(0, 5),
      inferenceMs: this.inferenceMs,
      leftHandNotes: this.noteCounts[5],
      leftHandNote: this.lastNotes[5],
      droppedHits: this.droppedHits,
      activeVoices: this.audio.voices?.size || 0,
      depth: this.audio.getDepthStatus?.() || [],
      colour: this.audio.getColourStatus?.() || null,
      checkpoint: "stp_iq_auto_contour_dt_166006",
      pending: this.pending.size
    };
  }
  status() {
    return this.getStatus();
  }
  _emit() {
    this.onStatus(this.getStatus());
  }
  async start() {
    let resumed;
    try {
      resumed = this.audio.resume();
    } catch (error) {
      throw this._fail(error), error;
    }
    if (this.enabled = !0, this.starting)
      return await resumed, this.starting;
    const session = ++this.session;
    return this.phase = "loading", this.error = null, this._emit(), this.starting = (async () => {
      try {
        return await resumed, await Promise.all([
          this._loadModel(),
          this.prepareSamples()
        ]), session !== this.session || !this.enabled ? !1 : (this.phase = "ready", this._emit(), !0);
      } catch (error) {
        throw session === this.session && this._fail(error), error;
      } finally {
        session === this.session && (this.starting = null);
      }
    })(), this.starting;
  }
  async _loadModel() {
    if (this.modelLoaded) return;
    if (this.modelLoading) return this.modelLoading;
    this.worker = this.workerFactory();
    const worker = this.worker;
    return this.worker.onmessage = ({ data }) => {
      if (worker !== this.worker) return;
      if (data.type === "progress") {
        this.backend = data.backend, this.modelCount = data.modelCount, this._emit();
        return;
      }
      const request = this.pending.get(data.id);
      request && (this.pending.delete(data.id), clearTimeout(request.timeout), data.type === "error" ? request.reject(new Error(data.message)) : request.resolve(data));
    }, this.worker.onerror = (event) => this._fail(new Error(event.message || "Piano Genie worker failed. Press Start sound to retry.")), this.modelLoading = this._request({ type: "init" }, 45e3).then((result) => {
      if (result.cancelled || worker !== this.worker) throw new Error("Piano Genie initialization cancelled.");
      this.modelLoaded = !0, this.modelCount = result.modelCount, this.backend = result.backend, this.generations.forEach((generation, i) => worker.postMessage({ type: "reset", track: i < 5 ? i + 1 : 1, voice: i === 5 ? "left" : void 0, generation }));
    }).finally(() => {
      worker === this.worker && (this.modelLoading = null);
    }), this.modelLoading;
  }
  _request(message, timeoutMs = 1e3) {
    if (!this.worker) return Promise.reject(new Error("Piano Genie worker is unavailable."));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id), reject(new Error(message.type === "init" ? "Piano Genie took too long to load. Press Start sound to retry." : "Piano Genie inference timed out."));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timeout, type: message.type, track: message.track, voice: message.voice }), this.worker.postMessage({ ...message, id });
    });
  }
  // Load only the note model. Muted visuals never resume or build an AudioContext.
  prepareVisuals() {
    return this._loadModel();
  }
  prepareSamples(sampleRate) {
    return this.audio.load((count, total) => {
      this.samplesCompleted = count, this.samplesTotal = total, this.enabled && this._emit();
    }, sampleRate);
  }
  hit(input) {
    return this._hit(input, !1);
  }
  hitSilent(input) {
    return this._hit(input, !0);
  }
  async _hit(input, silent) {
    if (input.voice === "left" && silent || (silent ? !this.modelLoaded : !this.enabled || this.phase !== "ready" || this.audioState !== "running")) return null;
    const hit = normalizeHit(input), index = hit.voice === "left" ? 5 : hit.track - 1, authored = hit.structuredNotes, voiceLimit = hit.group === "whatsapp-send" || ["whatsapp-photo", "whatsapp-video"].includes(hit.group) ? 15 : 5;
    if (authored !== void 0 && (!Array.isArray(authored) || !authored.length || authored.length > voiceLimit || hit.reason !== "Traffic" || hit.modelOnly || hit.fixedNote !== authored[0] || new Set(authored).size !== authored.length || authored.some((n) => !hit.keyList.includes(n))))
      return this.droppedHits++, null;
    if (Number(input.velocity) === 0) return null;
    if (this.busy[index])
      return this.droppedHits++, null;
    const session = this.session, generation = this.generations[index], currentTime = () => silent ? this.now() : this.currentTime, time = Number.isFinite(hit.time) ? hit.time : currentTime();
    if (time < currentTime() - 0.12)
      return this.droppedHits++, null;
    this.busy[index] = !0;
    try {
      const result = Number.isInteger(hit.fixedNote) ? { note: hit.fixedNote, inferenceMs: 0 } : await this._request({
        type: "hit",
        ...hit,
        generation,
        deadline: Date.now() + Math.max(0, (time - currentTime()) * 1e3) + 120
      });
      if (result.cancelled || session !== this.session || generation !== this.generations[index] || (silent ? !this.modelLoaded : !this.enabled || this.audioState !== "running")) return null;
      if (silent && time < currentTime() - 0.12)
        return this.droppedHits++, null;
      if (Number.isFinite(hit.validUntil) && currentTime() >= hit.validUntil)
        return this.droppedHits++, null;
      if (!hit.keyList.includes(result.note))
        return this.droppedHits++, null;
      const ending = hit.resolutionNotes;
      if (ending !== void 0 && (!Array.isArray(ending) || !ending.length || ending.length > 3 || hit.reason !== "Resolution" || hit.modelOnly || hit.fixedNote !== ending[0] || new Set(ending).size !== ending.length || ending.some((note) => !hit.keyList.includes(note))))
        return this.droppedHits++, null;
      const modelNotes = hit.modelOnly ? result.notes : null;
      if (hit.modelOnly && (!Array.isArray(modelNotes) || !modelNotes.length || modelNotes[0] !== result.note || modelNotes.length > (hit.modelVoices || 1) || modelNotes.some((note, i) => !(i && hit.harmonyKeys || hit.keyList).includes(note))))
        return this.droppedHits++, null;
      const authoredWeight = ["whatsapp-photo", "whatsapp-video"].includes(hit.group) && hit.photoRole ? clamp(hit.photoWeight, 1, hit.group === "whatsapp-video" ? 2.6 : 2, 1) : 1, voicing = authored ? authored.map((note) => ({ note, gain: Math.min(1, authoredWeight / Math.sqrt(authored.length)) })) : ending ? ending.map((note) => ({ note, gain: 1 / Math.sqrt(ending.length) })) : hit.modelOnly ? modelNotes.map((note) => ({ note, gain: Math.min(1, (modelNotes.length > 1 ? hit.chordLevel : 1) / Math.sqrt(modelNotes.length)) })) : chordNotes(result.note, { ...hit, chordIndex: this.chordIndices[index] }, this.harmonyVoicings[index]), lead = voicing[0];
      if (!lead)
        return this.droppedHits++, null;
      const glided = !silent && hit.glideChord ? this.audio.glideChord?.({ ...hit, time }, voicing.map((v) => v.note)) : null, playedAt = glided?.time ?? (silent ? Math.max(time, currentTime()) : this.output.play({ ...hit, note: lead.note, voiceGain: lead.gain, time }));
      if (playedAt === null)
        return this.droppedHits++, null;
      const sounding = glided ? [...glided.notes] : [lead.note];
      for (const voice of glided ? [] : voicing.slice(1, voiceLimit)) voice.gain > 0 && (silent || this.output.play({ ...hit, note: voice.note, voiceGain: voice.gain, time: playedAt }) !== null) && sounding.push(voice.note);
      return this.lastChords[index] = sounding, sounding.length > 1 && (this.harmonyVoicings[index] = [...sounding], this.chordIndices[index]++), this.inferenceMs = result.inferenceMs, this.noteCounts[index]++, this.lastNotes[index] = result.note, this.onNote({
        ...hit,
        glideResult: glided,
        silent,
        note: result.note,
        chordNotes: [...sounding],
        time: playedAt,
        requestedTime: time,
        inferenceMs: result.inferenceMs,
        ...result.typingChoiceCount ? { typingChoiceCount: result.typingChoiceCount } : {}
      }), result.note;
    } catch (error) {
      return session === this.session && generation === this.generations[index] && (silent || this.enabled) && this._fail(error), null;
    } finally {
      generation === this.generations[index] && (this.busy[index] = !1);
    }
  }
  playRingtone(hit) {
    if (!this.enabled || this.audioState !== "running" || !Number.isInteger(hit.track) || hit.track < 1 || hit.track > 5 || !hit.keyList?.includes(hit.note) || !Number.isInteger(hit.note) || hit.note < 21 || hit.note > 108 || !(hit.velocity > 0)) return null;
    const at = this.audio.play({ ...hit, group: "whatsapp-ring", bypassColour: !0, preserveArticulation: !0, restrike: !0, restrikeGroup: !0 });
    return at !== null && this.onNote({ ...hit, group: "whatsapp-ring", time: at, chordNotes: [hit.note], silent: !1 }), at;
  }
  playLeftHand(hit) {
    if (!this.enabled || this.audioState !== "running") return;
    const gain = 1 / Math.sqrt(hit.notes.length), accepted = hit.notes.map((note) => this.audio.play({ ...hit, note, voiceGain: gain, group: "blues", release: hit.release ?? this.sound.release, softness: this.sound.softness })).filter((at) => at !== null);
    accepted.length && this.onNote({ ...hit, note: hit.notes[0], chordNotes: hit.notes, time: accepted[0], silent: !1, voice: "left" });
  }
  cancelPendingLeft() {
    this._resetVoice(1, "left");
  }
  releaseLeftHand(track = null) {
    this._resetVoice(1, "left"), this.audio.releaseGroup?.("blues", track);
  }
  setSound(params) {
    this.sound = { ...params }, this.audio.setSound(params);
  }
  setDistances(distances) {
    this.audio.setDistances?.(distances);
  }
  setTrackColours(amounts) {
    this.audio.setTrackColours?.(amounts);
  }
  // Musical boundaries cancel unfinished inference, not notes already accepted
  // by the audio scheduler. Let their envelopes and effect tails finish normally.
  // Mute, reassignment and Stop still use the full reset below.
  cancelPendingTrack(track) {
    !Number.isInteger(track) || track < 1 || track > 5 || this._resetVoice(track);
  }
  resetTrack(track) {
    !Number.isInteger(track) || track < 1 || track > 5 || (this._resetVoice(track), this.audio.releaseTrack(track));
  }
  _resetVoice(track, voice) {
    const index = voice === "left" ? 5 : track - 1;
    this.generations[index]++, this.busy[index] = !1, this.lastChords[index] = [], this.harmonyVoicings[index] = [], this.chordIndices[index] = 0;
    for (const [id, request] of this.pending) (voice === "left" ? request.voice === "left" : request.track === track && request.voice !== "left") && (clearTimeout(request.timeout), this.pending.delete(id), request.resolve({ cancelled: !0 }));
    this.modelLoaded && this.worker.postMessage({ type: "reset", track, voice, generation: this.generations[index] });
  }
  stop() {
    this.enabled = !1, this.session++, this.starting = null;
    for (let track = 1; track <= 5; track++) this.resetTrack(track);
    this.releaseLeftHand(), this.audio.stop(), this.phase = "stopped", this._emit();
  }
  dispose() {
    this.stop(), this.worker?.terminate(), this.worker = null, this.modelLoaded = !1, this.modelCount = 0, this.modelLoading = null;
    for (const request of this.pending.values())
      clearTimeout(request.timeout), request.resolve({ cancelled: !0 });
    this.pending.clear(), this.audio.dispose?.();
  }
  _fail(error) {
    this.enabled = !1, this.session++, this.starting = null, this.error = String(error.message || error), this.phase = "error", this.audio.stop();
    for (const request of this.pending.values())
      clearTimeout(request.timeout), request.type === "init" ? request.reject(error) : request.resolve({ cancelled: !0 });
    this.pending.clear(), this.busy.fill(!1), this.worker?.terminate(), this.worker = null, this.modelLoaded = !1, this.modelCount = 0, this.modelLoading = null, this._emit();
  }
}
export {
  PianoEngine,
  normalizeHit
};
