import { trafficPianoPlaying as trafficPlaying } from "./traffic-playing.js";
import { updateTrafficPiano, tickTrafficPiano } from "./traffic-piano.js";
import { resetSolo, advanceSolo, soloProfile, soloArticulation, soloButton, soloKeys, soloDecision } from "./piano-solo.js";
import { motifMode, prepareMotif, motifKeys, rememberMotif } from "./piano-motifs.js";
import { resetMotion, observeMotion, motionLevel } from "./piano-motion.js";
import { JazzClock } from "./jazz-clock.js";
import { freeLeftState, makeFreeLeftClock, freeRightState, makeFreeRightClock } from "./free-left-clock.js";
import { makeTravel, travelGoal, travelProgressKeys, travelRate, travelStyle, travelPhraseBudget } from "./piano-travel.js";
import { SCALE_NOTES as SCALES } from "./piano-scales.js";
import { distancePosition, distanceRhythm, pitchWindow, harmonyAmount, rhythmDecision, melodicButton, phraseArticulation } from "./piano-phrasing.js";
import { DistanceHarmony } from "./distance-harmony.js";
import { pianoResolution } from "./movement-harmony.js";
import { PianoMovement, movementReading, movementExpressionEnabled } from "./movement-expression.js";
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n)), DIVISIONS = { "1n": 4, "2n": 2, "4n": 1, "8n": 0.5, "16n": 0.25 };
function pianoKeys(genie = {}) {
  const { root = 0, scale = "minor_pentatonic", note_min = 48, note_max = 84 } = genie, allowed = SCALES[scale] || SCALES.minor_pentatonic, result = [];
  for (let midi = Math.ceil(Math.max(21, note_min)); midi <= Math.min(108, note_max); midi++)
    allowed.includes(((midi - root) % 12 + 12) % 12) && result.push(midi);
  return result;
}
function pianoSettings(state) {
  const nodes = state?.graph?.graph?.nodes || [], settings = Object.fromEntries(["rhythm", "genie", "piano"].map((type) => [type, nodes.find((n) => n.type === type)?.params || {}]));
  return state?.graph?.graph?.edges?.find((e) => e.target === "piano" && e.targetPort === "notes")?.source === "jazz" && (settings.jazz = nodes.find((n) => n.type === "jazz")?.params || {}, settings.blues = nodes.find((n) => n.type === "blues")?.params || {}, settings.jazz.playing !== "genie" && (settings.genie = { ...settings.jazz, scale: state?.graph?.graph?.studio ? settings.genie.scale : "major_blues", chord_amount: 0 })), settings;
}
const emptyTrack = (track) => ({
  track,
  active: !1,
  level: 0,
  key: 1,
  note: null,
  reason: "",
  hits: 0,
  lastHitAt: null,
  generation: null,
  sampleSeq: null,
  observationLevel: null,
  observationTarget: null,
  travel: null,
  lastTime: -1 / 0,
  travelPhrase: null,
  travelUsed: 0,
  deadline: -1 / 0,
  epoch: 0,
  phraseIndex: 0,
  breathChange: null,
  rhythmLabel: "",
  phrase: "Playing",
  harmony: new DistanceHarmony(),
  harmonyNotes: null,
  lastResolution: 0,
  harmonyWaiting: !1
});
class PianoClock {
  constructor({ onHit = () => {
  }, onReset = () => {
  }, onPhraseChange = () => {
  }, onLeft = () => {
  }, onLeftReset = () => {
  }, lookahead = 0.075, transportTimeout = 2.5, withJam = !0, random = Math.random, readTraffic = () => null } = {}) {
    Object.assign(this, { onHit, onReset, onLeft, onLeftReset, onPhraseChange, lookahead, transportTimeout, withJam, random, readTraffic }), this.tracks = Array.from({ length: 5 }, (_, i) => emptyTrack(i + 1)), this.jam = withJam ? new JazzClock({ tracks: this.tracks, onHit, onReset, onLeft, onLeftReset, keys: pianoKeys }) : null, this.freeLeft = withJam ? makeFreeLeftClock(PianoClock, this, onLeftReset) : null, this.freeRight = withJam ? makeFreeRightClock(PianoClock, this, onReset) : null, this.enabled = !1, this.receivedAt = -1 / 0, this.session = null, this.settings = { rhythm: {}, genie: {}, piano: {} }, this.nextBeat = 1 / 0, this.interval = 0.5, this.sequence = 0, this.gridStep = 0, this.mode = "fixed";
  }
  enable(value, now) {
    if (this.enabled !== value) {
      this.enabled = value, this.jam?.reset(value ? now : null), this.jam && (this.jam.enabled = value), this.freeLeft?.enable(!1, now), this.freeRight?.enable(!1, now), this.nextBeat = value ? now : 1 / 0, this.gridStep = 0;
      for (const track of this.tracks) this.deactivate(track);
    }
  }
  modelOnly() {
    return this.withJam && !this.settings.jazz && !0;
  }
  deactivate(track) {
    track.expression?.reset(), track.trafficPhrase = null, track.harmony.reset(), track.harmonyNotes = null, track.lastResolution = 0, track.harmonyWaiting = !1, resetSolo(track), resetMotion(track), track.travel = null, track.travelPhrase = null, track.travelUsed = 0, (track.active || track.lastTime !== -1 / 0) && (track.active = !1, track.lastTime = -1 / 0, track.epoch++, track.phraseIndex = 0, track.breathChange = null, this.onReset(track.track));
  }
  reset() {
    this.jam?.reset(), this.freeLeft?.reset(), this.freeRight?.reset();
    for (const track of this.tracks)
      track.expression?.reset(), track.trafficPhrase = null, track.harmony.reset(), track.harmonyNotes = null, track.lastResolution = 0, track.harmonyWaiting = !1, resetSolo(track), resetMotion(track), track.epoch++, track.lastTime = -1 / 0, track.note = null, track.travel = null, track.travelPhrase = null, track.travelUsed = 0, track.phraseIndex = 0, track.breathChange = null, this.onReset(track.track);
  }
  update(state, now) {
    if (this.movementState = state, this.receivedAt = now, this.session !== state?.graph?.session) {
      this.session = state?.graph?.session;
      for (const track of this.tracks)
        this.deactivate(track), track.generation = null, track.sampleSeq = null;
      this.nextBeat = this.enabled ? now : 1 / 0, this.gridStep = 0;
    }
    const wasJazz = !!this.settings.jazz, oldCloseStyle = this.closeStyle || "free";
    this.settings = pianoSettings(state);
    const traffic = trafficPlaying(state) && !0;
    if (this.trafficMode !== void 0 && traffic !== this.trafficMode && this.reset(), this.trafficMode = traffic, traffic) {
      updateTrafficPiano(this, state, now);
      return;
    }
    if (this.closeStyle = this.settings.rhythm.close_style || "free", oldCloseStyle !== this.closeStyle)
      for (const track of this.tracks) {
        const held = { closeHeld: track.closeHeld, closeBuild: track.closeBuild, closeAt: track.closeAt };
        resetSolo(track), Object.assign(track, held), track.epoch++, this.onReset(track.track);
      }
    if (wasJazz !== !!this.settings.jazz) {
      for (const track of this.tracks) this.deactivate(track);
      this.jam?.reset();
    }
    if (this.freeLeft?.enable(!!(this.enabled && this.settings.jazz && this.settings.blues.style === "genie"), now), this.freeRight?.enable(!!(this.enabled && this.settings.jazz?.playing === "genie"), now), this.settings.jazz) {
      this.jam.update(state, now, this.settings, this.enabled), this.freeLeft.enabled && this.freeLeft.update(freeLeftState(state, this.jam.genieAt(now).root), now), this.freeRight.enabled && this.freeRight.update(freeRightState(state, this.jam.genieAt(now).root), now);
      return;
    }
    const rhythm = this.settings.rhythm, genie = this.effectiveGenie(), policy = JSON.stringify([rhythm.travel_style, rhythm.travel_leaps, rhythm.travel_amount, rhythm.distance_floor, genie.root, genie.scale, genie.note_min, genie.note_max, genie.pitch_span, !1, [], state?.config?.entry_dbm, state?.config?.strong_dbm]);
    if (this.pitchPolicy !== void 0 && policy !== this.pitchPolicy)
      for (const track of this.tracks)
        track.travel = null, resetMotion(track), motifMode(rhythm) && (resetSolo(track), track.epoch++, this.onReset(track.track));
    this.pitchPolicy = policy;
    const motifTiming = JSON.stringify([rhythm.close_max_hz, rhythm.close_build]);
    if (motifMode(rhythm) && this.motifTiming !== void 0 && this.motifTiming !== motifTiming)
      for (const track of this.tracks)
        resetSolo(track), track.epoch++, this.onReset(track.track);
    this.motifTiming = motifTiming;
    const mode = rhythm.mode || "fixed";
    if (mode !== this.mode) {
      this.mode = mode, this.gridStep = 0, this.nextBeat = this.enabled ? now : 1 / 0;
      for (const track of this.tracks) track.breathChange = null;
    }
    const interval = 60 / (rhythm.bpm || 60) * (mode === "distance" ? 0.25 : DIVISIONS[rhythm.division] || 0.5);
    interval !== this.interval && (this.nextBeat = now + clamp((this.nextBeat - now) / this.interval, 0, 1) * interval, this.interval = interval);
    const sharedClock = state.musicClock;
    if (sharedClock?.following && sharedClock.bpm === rhythm.bpm) {
      const division = mode === "distance" ? 0.25 : DIVISIONS[rhythm.division] || 0.5, beat = sharedClock.beat + (now - sharedClock.at) * rhythm.bpm / 60;
      this.gridStep = Math.max(this.gridStep, Math.ceil((beat - 1e-3) / division)), this.nextBeat = sharedClock.at + (this.gridStep * division - sharedClock.beat) * 60 / rhythm.bpm;
    }
    const freshFor = Number.isFinite(state?.config?.stale_s) ? state.config.stale_s : 8;
    for (const track of this.tracks) {
      const travelPhrase = Math.floor(now / (60 / (rhythm.bpm || 60) * 4));
      track.travelPhrase !== travelPhrase && (track.travelPhrase = travelPhrase, track.travelUsed = 0);
      const source = state?.graph?.tracks?.find((t) => t.track === track.track), level = clamp(Number(source?.closeness) || 0, 0, 1) * 10;
      track.level = level, track.key = Math.min(8, 1 + Math.floor(distancePosition(level, rhythm) * 8)), track.rhythmLabel = mode === "distance" ? distanceRhythm(level, rhythm).label : { "1n": "Whole", "2n": "Half", "4n": "Quarter", "8n": "Eighth", "16n": "Sixteenth" }[rhythm.division] || "Eighth";
      const age = Number.isFinite(source?.age_s) ? source.age_s : 1 / 0;
      track.deadline = now + Math.max(0, freshFor - age);
      const active = !!(this.enabled && state?.running && !state?.connection_lost && !state?.output?.panic && source?.piano_active && source?.fresh && age < freshFor);
      source?.generation !== track.generation && (this.deactivate(track), track.generation = source?.generation, track.sampleSeq = null, track.observationLevel = null, track.observationTarget = null, track.note = null, track.hits = 0);
      const newObservation = source?.sample_seq !== track.sampleSeq, target = clamp(Number.isFinite(source?.motion_closeness) ? source.motion_closeness : Number.isFinite(source?.raw_closeness) ? source.raw_closeness : level / 10, 0, 1);
      if (newObservation && (track.sampleSeq = source?.sample_seq), !active) {
        this.deactivate(track), track.observationLevel = level, track.observationTarget = target;
        continue;
      }
      const wasEngaged = track.harmony.engaged, harmony = track.harmony.observe({
        style: this.withJam ? genie.motion_harmony : "standard",
        notes: this.keys(),
        root: genie.root,
        scale: genie.scale,
        identity: JSON.stringify([this.session, track.generation, state?.config?.entry_dbm, state?.config?.strong_dbm]),
        seq: source.sample_seq,
        at: now - age,
        now,
        distance: target,
        freshFor
      });
      if (track.harmonyNotes = ["moving", "settling", "unavailable"].includes(harmony.phase) ? harmony.notes : null, harmony.invalidated && (this.clearHarmonyPhrase(track, { releaseSound: !0 }), track.lastResolution = 0), harmony.phase === "moving" && !wasEngaged && !harmony.invalidated && this.clearHarmonyPhrase(track), track.harmony.waiting && !track.harmonyWaiting && this.clearHarmonyPhrase(track), track.harmonyWaiting = track.harmony.waiting, harmony.phase === "resolve" && harmony.resolutionId !== track.lastResolution) {
        track.lastResolution = harmony.resolutionId, this.clearHarmonyPhrase(track);
        const ending = pianoResolution(this.keys(), track.harmony.lastNote, genie, this.settings.piano);
        ending.resolutionNotes.length && (track.lastTime = now, track.phrase = "Resolving", this.onHit({ id: ++this.sequence, track: track.track, epoch: track.epoch, at: now, deadlineAt: Math.min(track.deadline, now + 0.18), ...ending }));
      }
      if (!track.active)
        track.active = !0, track.observationLevel = level, track.observationTarget = target, track.motionTarget = target, this.hit(track, now, "Entry");
      else if (newObservation) {
        if (this.modelOnly() && observeMotion(track, target)) {
          resetSolo(track), track.travel = null, track.jumpExpiresAt = now + 1 / (rhythm.max_hz || 8) + 0.12, track.observationTarget = target, track.observationLevel = level, rhythm.change_hits !== !1 ? this.hit(track, now, "Jump") : track.pendingJump = !1;
          continue;
        }
        const targetChange = Math.abs(target - (track.observationTarget ?? target)), threshold = (rhythm.change_step || 0.5) / 10, changed = targetChange + 1e-9 >= threshold;
        if (targetChange + 1e-9 >= Math.max(0.08, threshold))
          track.travel = makeTravel(this.keys(), track.note, target, rhythm, genie, now, level / 10, travelPhraseBudget(rhythm) - track.travelUsed);
        else if (track.travel) {
          const goal = travelGoal(this.keys(), target, rhythm, genie, track.note, Math.sign(target - track.travel.startLevel));
          goal !== track.travel.goal && (track.travel.startLevel = level / 10, track.travel.startNote = track.note), track.travel.target = target, track.travel.goal = goal, (goal === null || goal === track.note) && (track.travel = null);
        }
        changed && (track.observationTarget = target, track.observationLevel = level, rhythm.change_hits !== !1 && this.hit(track, now, "Change"));
      }
      Number.isFinite(track.directTarget) && Math.abs(level / 10 - track.directTarget) < 0.015 && !track.pendingJump && (track.directTarget = null), this.modelOnly() && track.travel && (track.travel.style = "free"), (rhythm.travel_notes !== !0 || !(this.settings.genie.pitch_span > 0)) && (track.travel = null);
    }
  }
  tick(now) {
    if (this.enabled) {
      if (this.trafficMode) {
        tickTrafficPiano(this, now);
        return;
      }
      if (this.settings.jazz) {
        this.jam.tick(now, this.lookahead, this.transportTimeout), this.freeLeft?.tick(now), this.freeRight?.tick(now);
        return;
      }
      for (const track of this.tracks) {
        (now - this.receivedAt > this.transportTimeout || now >= track.deadline) && this.deactivate(track), now > track.jumpExpiresAt && (track.pendingJump = !1), track.active && track.pendingJump && this.hit(track, now, "Jump"), advanceSolo(track, now, this.settings.rhythm, this.modelOnly()), track.active && this.modelOnly() && motifMode(this.settings.rhythm) && prepareMotif(track, now, this.settings.rhythm, this.random, this.nextBeat - this.gridStep * this.interval);
        const solo = soloProfile(track, this.settings.rhythm);
        if (track.active && solo) {
          track.travel = null, track.soloPhrase || (track.phrase = solo.label), track.rhythmLabel = "Genie solo";
          const anchor = solo.patterned ? track.soloPhrase.start : this.nextBeat - this.gridStep * this.interval;
          if ((track.soloInterval !== solo.interval || track.soloNext === null || track.soloNext < now - 0.12) && (track.soloInterval = solo.interval, track.soloNext = solo.patterned && track.soloNext === null && anchor >= now - 0.12 ? anchor : anchor + Math.ceil((now - anchor - 1e-8) / solo.interval) * solo.interval), track.soloNext <= now + this.lookahead) {
            const at = solo.patterned ? track.soloNext : Math.max(now, track.soloNext), decision = soloDecision(track, at, this.settings.rhythm, solo, this.random);
            track.phrase = decision.rest ? "Solo breath" : solo.patterned ? solo.label : track.soloPhrase.answer ? "Solo answer" : solo.label, decision.play && at < track.deadline && this.hit(track, at, "Flourish", decision), track.soloNext += solo.interval;
          }
          continue;
        }
        track.soloNext = null, track.soloInterval = null, track.travel && (now >= track.travel.expiresAt || track.note === track.travel.goal || track.travel.requested >= track.travel.maxHits || travelStyle(this.settings.rhythm) !== "staircase" && track.travelUsed >= travelPhraseBudget(this.settings.rhythm)) && (track.travel = null), track.active && track.travel && now + 1e-8 >= track.travel.nextAt && (track.phrase = "Traveling", this.hit(track, now, "Travel"));
      }
      if (!(this.nextBeat > now + this.lookahead)) {
        if (this.nextBeat < now - 0.12) {
          const skipped = Math.ceil((now - this.nextBeat) / this.interval);
          this.nextBeat += skipped * this.interval, this.gridStep += skipped;
        }
        if (this.nextBeat <= now + this.lookahead) {
          const at = Math.max(now, this.nextBeat);
          for (const track of this.tracks) if (track.active && at < track.deadline && !soloProfile(track, this.settings.rhythm)) {
            const decision = this.mode === "distance" ? rhythmDecision(motionLevel(track), this.settings.rhythm, this.gridStep, track.track) : null;
            track.phrase = track.travel ? "Traveling" : decision?.phrase || "Playing", !track.travel && (!decision || decision.play) && this.hit(track, at, "Beat", decision);
          }
          this.nextBeat += this.interval, this.gridStep++;
        }
      }
    }
  }
  tickMovement(frames, now) {
    if (this.trafficMode || !this.enabled || !movementExpressionEnabled(this.movementState) || this.settings.jazz || this.movementState?.graph?.graph?.studio?.piano_style === "movement") {
      for (const track of this.tracks) track.expression?.reset();
      return;
    }
    const genie = this.effectiveGenie(), sound = this.settings.piano, rhythm = this.settings.rhythm;
    for (const track of this.tracks) {
      if (!track.active || now >= track.deadline || now - this.receivedAt > this.transportTimeout) continue;
      const frame = frames.find((f) => f.track === track.track), reading = movementReading(this.movementState, frame, now * 1e3, this.receivedAt * 1e3), amount = (track.expression ??= new PianoMovement()).update(reading, now * 1e3);
      if (amount <= 0) continue;
      const harmony = harmonyAmount(track.level, genie, "Beat"), rooted = genie.chord_style === "rooted" && harmony > 0, rate = rooted ? 3 + 3 * amount : 6 + 18 * amount ** 0.65;
      if (now - track.lastTime < 1 / rate - 1e-8) continue;
      const position = distancePosition(track.level, rhythm), harmonyKeys = track.harmonyNotes || this.keys(), keyList = pitchWindow(harmonyKeys, position, { ...genie, pitch_span: genie.pitch_span > 0 ? Math.max(genie.pitch_span, 12) : 0 });
      if (!keyList.length) continue;
      const deltaTime = Number.isFinite(track.lastTime) ? Math.max(0, now - track.lastTime) : 1;
      track.lastTime = now, track.phrase = "Movement run", track.travel = null;
      const button = Math.min(7, Math.floor(position * 8));
      track.key = button + 1, this.onHit({
        id: ++this.sequence,
        track: track.track,
        epoch: track.epoch,
        button,
        level: track.level,
        deltaTime,
        at: now,
        deadlineAt: Math.min(track.deadline, reading.until / 1e3, now + 0.12),
        reason: "Movement",
        keyList,
        harmonyKeys,
        root: genie.root ?? 0,
        scale: genie.scale ?? "minor_pentatonic",
        temperature: genie.temperature ?? 0.25,
        repeatLimit: 1,
        modelOnly: !rooted,
        modelVoices: harmony > 0.05 ? harmony > 0.5 ? 3 : 2 : 1,
        harmonyAmount: harmony,
        chordMotion: genie.chord_motion ?? 0.85,
        chordLevel: genie.chord_level ?? 1.25,
        chordRegister: genie.chord_register ?? 48,
        velocity: 0.3 + 0.32 * amount,
        accent: 0.25 * amount,
        softness: sound.softness,
        duration: Math.min(sound.note_length ?? 0.45, rooted ? 0.24 : 0.12 + 0.12 * (1 - amount)),
        release: sound.release ?? 1.2
      });
    }
  }
  keys() {
    return pianoKeys(this.settings.jazz ? this.jam.genieAt(this.receivedAt) : this.settings.genie, this.settings.piano);
  }
  effectiveGenie() {
    const genie = this.settings.jazz ? this.jam.genieAt(this.receivedAt) : this.settings.genie, keys = this.keys();
    return genie;
  }
  clearHarmonyPhrase(track, { releaseSound = !1 } = {}) {
    resetSolo(track), resetMotion(track), track.travel = null, track.epoch++, releaseSound ? this.onReset(track.track) : this.onPhraseChange(track.track);
  }
  hit(track, at, reason, decision = null) {
    if (track.harmony.holds(at)) return !1;
    const rhythm = this.settings.rhythm, genie = this.effectiveGenie(), sound = this.settings.piano, musicalLevel = this.modelOnly() ? motionLevel(track) : track.level;
    const solo = this.modelOnly() ? soloProfile(track, rhythm) : null;
    if (solo && reason !== "Flourish" && reason !== "Jump") return !1;
    const rate = solo ? solo.rate : (track.travel ? travelRate(rhythm) : rhythm.max_hz || 8);
    if (track.travel && travelStyle(rhythm) !== "staircase" && (at + 1e-8 < track.travel.nextAt || track.travel.requested >= track.travel.maxHits || track.travelUsed >= travelPhraseBudget(rhythm)) || !track.active || at - track.lastTime < 1 / rate - 1e-8 || reason === "Change" && !track.travel && this.mode === "distance" && Number.isFinite(rhythm.distance_floor) && track.level / 10 <= rhythm.distance_floor) return !1;
    if (this.mode === "distance" && !decision) {
      const step2 = Math.max(0, this.gridStep + Math.floor((at - this.nextBeat) / this.interval));
      if (decision = rhythmDecision(musicalLevel, rhythm, step2, track.track), reason === "Change" && !track.travel && decision.rest && track.breathChange === decision.breathId) return !1;
      reason === "Change" && decision.rest && (track.breathChange = decision.breathId);
    }
    const deltaTime = Number.isFinite(track.lastTime) ? Math.max(0, at - track.lastTime) : 1, strength = track.level / 10, expression = genie.intensity ?? 0.35, position = distancePosition(musicalLevel, rhythm), harmonyKeys = track.harmonyNotes || this.keys();
    let keyList = pitchWindow(harmonyKeys, position, genie);
    if (this.modelOnly() && solo && (keyList = soloKeys(harmonyKeys, position, genie, track.closeBuild, track.note, rhythm.close_reach ?? 0.25), solo.patterned && decision && (keyList = motifKeys(Number.isInteger(decision.replayNote) ? harmonyKeys : keyList, track.note, decision, track.soloPhrase?.notes))), !this.modelOnly() && track.travel) {
      const stepping = travelProgressKeys(harmonyKeys, track.note, track.travel, track.level / 10, rhythm);
      if (stepping.length) keyList = stepping;
      else {
        if (reason === "Travel") return !1;
        keyList = harmonyKeys.includes(track.note) ? [track.note] : keyList;
      }
    }
    if (reason === "Travel" && !track.travel || !keyList.length) return !1;
    if (track.lastTime = at, reason === "Jump" && (track.pendingJump = !1, track.phrase = "Direct jump"), track.travel) {
      track.travel.requested++, travelStyle(rhythm) !== "staircase" && track.travelUsed++;
      const breath = travelStyle(rhythm) !== "staircase" && track.travel.requested % 2 === 0 ? 2 : 1;
      track.travel.nextAt = at + breath / rate;
    }
    const button = this.modelOnly() ? solo ? soloButton(track, position, this.random) : Math.min(7, Math.floor(position * 8)) : melodicButton(position * 10, track.phraseIndex, genie.melody_motion ?? 0);
    track.phraseIndex++, track.key = button + 1;
    const noteInterval = decision?.interval || this.interval, articulation = solo ? soloArticulation(solo, sound, decision || {}) : phraseArticulation(noteInterval, sound), harmony = harmonyAmount(track.level, genie, reason), step = Math.max(0, this.gridStep + Math.round((at - this.nextBeat) / this.interval)), sixteenthStep = this.mode === "distance" ? step : step * (DIVISIONS[rhythm.division] || 0.5) * 4, phraseStart = reason === "Entry" || reason === "Beat" && (decision?.phraseStart ?? sixteenthStep % 64 === 0), accent = ["Change", "Jump"].includes(reason) ? sound.change_accent ?? 0.6 : reason === "Travel" ? (sound.change_accent ?? 0.6) * 0.7 : phraseStart ? sound.phrase_accent ?? 0.35 : 0;
    return this.onHit({
      id: ++this.sequence,
      track: track.track,
      epoch: track.epoch,
      button,
      level: track.level,
      deltaTime,
      temperature: solo ? Math.min(0.45, genie.temperature ?? 0.25) : clamp((genie.temperature ?? 0.25) + expression * strength * 0.5, 0, 1),
      keyList,
      repeatLimit: solo?.patterned ? 1 : harmony > 0 && (genie.chord_motion ?? 0.85) > 0 ? 1 : genie.repeat_limit ?? 0,
      harmonyAmount: harmony,
      harmonyKeys,
      chordMotion: genie.chord_motion ?? 0.85,
      chordLevel: genie.chord_level ?? 1.25,
      accent: clamp(accent, 0, 1),
      phraseStart,
      chordRegister: genie.chord_register ?? 48,
      root: genie.root ?? 0,
      scale: genie.scale ?? "minor_pentatonic",
      velocity: clamp((0.28 + expression * strength * 0.5) * (decision?.accent ?? 1), 0.08, 0.9),
      // Only the far voicing changes. Keep the current close motifs, movement
      // response and one actual model-generated lead when rooted is selected.
      ...this.modelOnly() ? { modelOnly: !(genie.chord_style === "rooted" && harmony > 0), soloFreedom: !!solo, modelVoices: harmony > 0.05 ? harmony > 0.5 ? 3 : 2 : 1 } : {},
      ...solo?.patterned ? { motifId: decision?.motifId, motifKind: decision?.motifKind, motifStep: decision?.motifStep, replayNote: decision?.replayNote, emphasis: decision?.emphasis } : {},
      harmonyTension: track.harmony.engaged,
      ...articulation,
      at,
      reason
    }), !0;
  }
  played(event, note) {
    if (event.genieHand === "right") {
      this.freeRight?.played({ ...event, genieHand: void 0 }, note);
      return;
    }
    if (event.voice === "left") {
      this.freeLeft?.played({ ...event, voice: void 0 }, note);
      return;
    }
    const track = this.tracks[event.track - 1];
    !track?.active || track.epoch !== event.epoch || Number.isInteger(note) && (event.harmonyTension && track.harmony.played(note), rememberMotif(track, event, note), track.note = note, track.travel && note === track.travel.goal && (track.travel = null), track.reason = event.reason, track.hits++, track.lastHitAt = event.at * 1e3);
  }
  snapshot() {
    return this.freeRight?.enabled ? this.freeRight.snapshot() : this.tracks.map(({ track, active, level, key, note, reason, hits, lastHitAt, rhythmLabel, phrase }) => ({ track, active, level, key, note, reason, hits, lastHitAt, rhythmLabel, phrase }));
  }
}
export {
  DIVISIONS,
  PianoClock,
  SCALES,
  pianoKeys,
  pianoSettings
};
