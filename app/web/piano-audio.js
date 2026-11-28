import {renewPianoChord} from './piano-shake-renew.js';
import {glidePianoChord,ringingChordVoices} from './piano-chord-glide.js';
import {diffusionProfile, PianoDiffusion} from './piano-diffusion.js';
import {instrumentOutput} from './audio-output.js';
import {PianoStems,openPianoRoom,clearPianoRoom} from './piano-stems.js';
import {PianoRingtoneBus} from './piano-ringtone-bus.js';
import {DEPTH_DEFAULTS, depthProfile} from './piano-depth.js';
import {COLOUR_DEFAULTS, colourSettings, colourDryLevel, createPianoColour, PianoColourMix, ELECTRONIC_DEFAULTS, EFFECT_IDS, effectLayers} from './piano-colours.js';

/* Native Web Audio playback of the same Salamander velocity-8 samples used by
 * Bubble Bath's tone-piano 0.0.12 default. No audio or ML service is contacted. */
const clamp = (value, min, max, fallback = min) => Number.isFinite(Number(value)) ? Math.max(min, Math.min(max, Number(value))) : fallback;
export function nearestSample(midi, samples) {
  return samples.reduce((best, sample) => Math.abs(sample.midi - midi) < Math.abs(best.midi - midi) ? sample : best);
}

/** Tone/envelope choices for one note. An accent never retunes another voice. */
export function pianoVoiceProfile({softness = 0.7, accent = 0, note = 60, sampleRate = 48000} = {}) {
  const selectedSoftness = clamp(softness, 0, 1, 0.7);
  const emphasis = clamp(accent, 0, 1, 0);
  const effectiveSoftness = selectedSoftness * (1 - 0.8 * emphasis);
  const fundamental = 440 * 2 ** ((clamp(note, 21, 108, 60) - 69) / 12);
  const clearCutoff = Math.min(18000, clamp(sampleRate, 8000, 192000, 48000) * 0.475);
  // Preserve the fundamental of high notes while gently suppressing the hammer
  // and upper partials. At full softness, middle-register notes become very warm.
  const softCutoff = Math.min(clearCutoff, Math.max(850, fundamental * 1.8));
  return {
    selectedSoftness, effectiveSoftness, accent: emphasis,
    cutoffHz: clearCutoff * Math.pow(softCutoff / clearCutoff, effectiveSoftness ** 1.1),
    attackExtra: 0.6 * effectiveSoftness ** 2.4,
    velocityGain: 1 + 0.15 * emphasis,
    // Keep the chosen softness's level stable; accents primarily change tone
    // and onset instead of undoing its attenuation and producing a large jump.
    levelGain: 1 - selectedSoftness * 0.5,
  };
}

export class PianoAudio {
  constructor({onState = () => {}, contextFactory, outputRouter=instrumentOutput.scoped('piano')} = {}) {
    this.onState = onState;
    this.outputRouter=outputRouter;
    this.contextFactory = contextFactory || (() => this.outputRouter.createContext());
    this.context = null;
    this.loaded = false;
    this.buffers = new Map();
    this.voices = new Set();
    this.playbackStats = {merged:0,restrikes:0,voiceSteals:0};
    this.params = {volume: 0.55, softness: 0.7, attack: 0.008, release: 1.2, reverb: 0.42, brightness: 0.6, trackLevels: [1, 1, 1, 1, 1], trackPans: [-0.35, -0.18, 0, 0.18, 0.35], distance_space: 'classic', diffusion: 1, ...DEPTH_DEFAULTS, ...COLOUR_DEFAULTS};
    this.spaces=Array(5).fill(null);
    this.ringtoneBuses=new Map();
    this.colour = null; this.colours = Array(5).fill(null); this.trackColourAmounts=null;
    this.distances = Array.from({length: 5}, (_, index) => ({track: index + 1, closeness: 1, active: false}));
    this.enabled = false;
    this.suspendToken = 0;
    this.lastPeak = 0;
  }
  get currentTime() { return this.context?.currentTime || 0; }
  prepareOutput() {
    // Silent preparation for the exhibition session; playing notes remains
    // guarded by enabled. Keep the device open while another app plays.
    if (!this.context) this._build();
    this.keepOutputOpen = true;
    this.suspendToken++;
    return Promise.all([this.context.resume(),this.outputRouter.prepare(this.context)]);
  }
  resume() {
    // Must be called synchronously from Start sound, before any asset await.
    if (!this.context) this._build();
    this.suspendToken++;
    this.enabled = true;
    this._syncColour();
    for(const [i,distance] of this.distances.entries())if(distance.active)this.prepareRoom(i);
    const resumed = this.context.resume();
    this.master.gain.cancelScheduledValues(this.currentTime);
    this.master.gain.setTargetAtTime(this.params.volume * 0.55, this.currentTime, 0.015);
    this.stems?.resume();
    return Promise.all([resumed,this.outputRouter.prepare(this.context)]);
  }
  _build() {
    const ctx = this.context = this.contextFactory();
    ctx.onstatechange = () => this.onState(ctx.state);
    this.bus = ctx.createGain();
    this.roomBus = ctx.createGain();
    this.dry = ctx.createGain(); this.wet = ctx.createGain();
    this.reverb = ctx.createConvolver();
    if(this.impulse?.sampleRate!==ctx.sampleRate)this.impulse=this._impulse(3.2,ctx);
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14; this.compressor.knee.value = 12;
    this.compressor.ratio.value = 8; this.compressor.attack.value = 0.003; this.compressor.release.value = 0.2;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 1024;
    this.meterData = new Float32Array(this.analyser.fftSize);
    this.bus.connect(this.dry);
    this.roomBus.connect(this.reverb); this.reverb.connect(this.wet);
    this.dry.connect(this.compressor); this.wet.connect(this.compressor);
    this.compressor.connect(this.master); this.master.connect(this.analyser); this.analyser.connect(ctx.destination);
    this.tracks = this.params.trackLevels.map((_, index) => {
      const gain = ctx.createGain(), pan = ctx.createStereoPanner();
      const filter = ctx.createBiquadFilter(), direct = ctx.createGain(), room = ctx.createGain();
      filter.type = 'lowpass'; filter.Q.value = 0.25;
      gain.connect(filter); filter.connect(pan);
      pan.connect(direct); direct.connect(this.bus);
      pan.connect(room); room.connect(this.roomBus);
      const profile = this._depth(this.distances[index].closeness);
      filter.frequency.value = profile.cutoffHz;
      direct.gain.value = profile.directGain; room.gain.value = profile.roomSend;
      gain.gain.value = this.params.trackLevels[index] * profile.levelGain;
      return {gain, pan, filter, direct, room, profile, releasingUntil: -Infinity, depthTargets: {cutoff: profile.cutoffHz, direct: profile.directGain, room: profile.roomSend, level: this.params.trackLevels[index] * profile.levelGain}};
    });
    this.leftHand=ctx.createStereoPanner();this.leftHand.pan.value=-.5;this.leftHand.connect(this.bus);
    this.colourDrys = this.tracks.map(track => {const dry=ctx.createGain();dry.connect(track.gain);return dry;});
    this.colourDry = this.colourDrys[0];
    if(this.outputRouter.connectPhone)this.stems=new PianoStems(this,this.outputRouter);
    this.setSound(this.params);
  }
  _impulse(seconds,ctx=this.context) {
    const length = Math.floor(ctx.sampleRate * seconds), buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    // Fixed seed: stable room colour; noise is baked once, never runs continuously.
    let seed = 2178;
    for (let channel = 0; channel < 2; channel++) {
      const out = buffer.getChannelData(channel); let filtered = 0;
      for (let i = 0; i < length; i++) {
        seed = (1664525 * seed + 1013904223) >>> 0;
        filtered = 0.65 * filtered + 0.35 * (seed / 2147483648 - 1);
        out[i] = filtered * Math.pow(1 - i / length, 2.5);
      }
    }
    return buffer;
  }
  prepareRoom(index){
    openPianoRoom(this.context,this.stems?.mixes[index]||this,this.impulse);
  }
  async load(onProgress = () => {}, sampleRate = 44100) {
    if (this.loaded) return;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      // Early preparation decodes without opening an extra hardware output.
      const decoder=this.context||new OfflineAudioContext(2,1,sampleRate);
      if(!this.impulse)this.impulse=this._impulse(3.2,decoder);
      const base = new URL('./assets/piano/', import.meta.url);
      const response = await fetch(new URL('manifest.json', base));
      if (!response.ok) throw new Error(`Piano sample manifest: HTTP ${response.status}`);
      const manifest = await response.json();
      this.samples = manifest.samples;
      let next = 0, completed = 0;
      await Promise.all(Array.from({length: 4}, async () => {
        while (next < this.samples.length) {
          const sample = this.samples[next++];
          if (!this.buffers.has(sample.midi)) {
            const result = await fetch(new URL(sample.file, base));
            if (!result.ok) throw new Error(`Piano sample ${sample.file}: HTTP ${result.status}`);
            this.buffers.set(sample.midi, await decoder.decodeAudioData(await result.arrayBuffer()));
          }
          onProgress(++completed, this.samples.length);
        }
      }));
      this.loaded = true;
    })();
    try { await this.loading; } finally { this.loading = null; }
  }
  setSound(params = {}) {
    const old = this.params;
    this.params = {
      ...colourSettings({...old, ...params}),
      volume: clamp(params.volume ?? old.volume, 0, 2, old.volume),
      softness: clamp(params.softness ?? old.softness, 0, 1, old.softness),
      attack: clamp(params.attack ?? old.attack, 0.001, 0.2, old.attack),
      release: clamp(params.release ?? old.release, 0.03, 8, old.release),
      reverb: clamp(params.reverb ?? old.reverb, 0, 1, old.reverb),
      brightness: clamp(params.brightness ?? old.brightness, 0, 1, old.brightness),
      distance_space: ['classic','diffuse'].includes(params.distance_space)?params.distance_space:old.distance_space,
      diffusion: clamp(params.diffusion??old.diffusion,0,1,1),
      depth_amount: clamp(params.depth_amount ?? old.depth_amount, 0, 1, old.depth_amount),
      far_clarity: clamp(params.far_clarity ?? old.far_clarity, 0, 1, old.far_clarity),
      far_gain: clamp(params.far_gain ?? old.far_gain, 0.1, 1, old.far_gain),
      far_cutoff: clamp(params.far_cutoff ?? old.far_cutoff, 500, 8000, old.far_cutoff),
      trackLevels: Array.from({length: 5}, (_, i) => clamp(params.trackLevels?.[i] ?? old.trackLevels[i], 0, 1.5, 1)),
      trackPans: Array.from({length: 5}, (_, i) => clamp(params.trackPans?.[i] ?? old.trackPans[i], -1, 1, 0)),
    };
    if (!this.context) return;
    const now = this.currentTime, set = (param, value) => param.setTargetAtTime(value, now, 0.025);
    set(this.master.gain, this.enabled ? this.params.volume * 0.55 : 0);
    set(this.dry.gain, 1 - this.params.reverb * 0.35);
    set(this.wet.gain, this.params.reverb * 0.8);
    this.stems?.update();
    this.tracks.forEach((track, i) => {set(track.pan.pan, this.outputRouter.enabled?0:this.params.trackPans[i]); this._applyDepth(i);});
    if (['colour', 'colour_amount', 'colour_movement', ...Object.keys(ELECTRONIC_DEFAULTS), ...EFFECT_IDS.map(id => `mix_${id}`)].some(key => old[key] !== this.params[key])) this._syncColour();
  }
  _syncColour(forceTrack=null) {
    if(!this.context)return;
    for(let i=0;i<5;i++){
      const track=i+1;
      const params=this.trackColourAmounts?{...this.params,colour_amount:this.trackColourAmounts[i]}:this.params;
      const selected=this.enabled&&effectLayers(params).length>0?params.colour:'original';
      this.colourDrys[i].gain.setTargetAtTime(selected==='original'?1:colourDryLevel(params),this.currentTime,.025);
      let colour=this.colours[i];
      if(colour&&colour.settings.colour!==selected){colour.dispose();colour=this.colours[i]=null;}
      if(selected==='original')continue;
      if(colour){colour.update(params);continue;}
      // Allocate effects only when this phone needs a voice.
      if(forceTrack!==track&&!this.distances[i].active&&![...this.voices].some(v=>v.track===track))continue;
      colour=this.colours[i]=selected==='mix'?new PianoColourMix(this.context,this.tracks[i].gain,params):createPianoColour(this.context,this.tracks[i].gain,params);
      for(const voice of this.voices)if(voice.track===track&&!voice.bypassColour){
        voice.colourDetach?.();voice.colourDetach=colour.attach(voice.envelope,voice.reason,Math.max(this.currentTime,voice.start),voice.attack);
      }
    }
    this.colour=this.colours[0];
  }
  setTrackColours(amounts){
    const next=Array.isArray(amounts)?Array.from({length:5},(_,i)=>clamp(amounts[i],0,1,0)):null;
    if(JSON.stringify(next)===JSON.stringify(this.trackColourAmounts))return;
    this.trackColourAmounts=next;this._syncColour();
  }
  setDistances(updates = []) {
    if (!Array.isArray(updates)) return;
    for (const update of updates) {
      const index = Number(update?.track) - 1;
      if (!Number.isInteger(index) || index < 0 || index >= 5) continue;
      const current = this.distances[index];
      const active = update.active === true;
      // Freeze the final room/tone during departure so the release does not jump.
      // Active at zero is deliberately audible. This never unlocks or resumes audio.
      const closeness = active ? clamp(update.closeness, 0, 1, current.closeness) : current.closeness;
      this.distances[index] = {track: index + 1, active, closeness};
      if (this.context) {
        if(this.enabled&&active&&!current.active)this.prepareRoom(index);
        const ringing = [...this.voices].some(voice => voice.track === index + 1) || this.currentTime < this.tracks[index].releasingUntil;
        this._applyDepth(index, !ringing);
      }
    }
  }
  getColourStatus() {
    return {selected: this.params.colour, active: this.colours.some(Boolean), amount: this.params.colour_amount, trackAmounts:this.trackColourAmounts?.slice()??null,
      layers: effectLayers(this.params).map(layer => ({id: layer.colour, amount: layer.colour_amount})),
      movement: this.params.colour_movement, peak: Math.max(0,...this.colours.map(c=>c?.peak()||0))};
  }
  getDepthStatus() {
    return this.distances.map(distance => ({...distance, ...this._depth(distance.closeness)}));
  }
  _depth(closeness){return this.params.distance_space==='diffuse'?diffusionProfile(closeness,this.params.diffusion):depthProfile(closeness,this.params);}
  _space(index,immediate=false){
    if(this.params.distance_space!=='diffuse'){this.spaces[index]?.dispose();this.spaces[index]=null;return;}
    if(!this.spaces[index]&&this.enabled&&(this.distances[index].active||[...this.voices].some(v=>v.track===index+1)))this.spaces[index]=new PianoDiffusion(this.context,this.tracks[index].pan,this.stems?.mixes[index].compressor||this.compressor);
    this.spaces[index]?.update(this.tracks[index].profile,immediate);
  }
  _applyDepth(index, immediate = false) {
    const track = this.tracks[index], profile = this._depth(this.distances[index].closeness);
    const now = this.currentTime;
    const set = (name, param, value) => {
      if (track.depthTargets[name] === value) return;
      track.depthTargets[name] = value;
      // Cancel future automation first; repeated distance packets never accumulate
      // an unbounded AudioParam timeline or restart any sample.
      if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
      else param.cancelScheduledValues(now);
      if (immediate) param.setValueAtTime(value, now);
      else param.setTargetAtTime(value, now, 0.08);
    };
    set('cutoff', track.filter.frequency, profile.cutoffHz);
    set('direct', track.direct.gain, profile.directGain);
    set('room', track.room.gain, profile.roomSend);
    set('level', track.gain.gain, this.params.trackLevels[index] * profile.levelGain);
    track.profile = profile;this._space(index,immediate);
    this.ringtoneBuses.get(index)?.update(immediate);
  }
  play({track, note, polyphony=null, group = 'melody', pedal = false, originalLeft = false, bypassColour = false, preserveArticulation = false, restrike = false, restrikeGroup = false, mergeWindow = 0, restrikeTail = .045, level = 10, softness = this.params.softness, velocity = 0.5, voiceGain = 1, accent = 0, reason = 'Beat', duration = 0.45, release = this.params.release, time = this.currentTime}) {
    if (!this.loaded || !this.enabled || this.context.state !== 'running') return null;
    const voiceLevel = clamp(voiceGain, 0, 1, 1);
    if (voiceLevel === 0) return null;
    const ctx = this.context, now = ctx.currentTime;
    if (time < now - 0.12) return null;
    let start = Math.max(time, now + 0.002);
    // Near-simultaneous unisons from overlapping phrases are one piano string,
    // not two sample attacks cancelling each other. Extend its held note without
    // changing its gain/attack or reviving a tail that is already decaying.
    if(mergeWindow>0)for(const voice of this.voices){
      if(voice.track!==track||voice.group!==group||voice.note!==note||start<voice.start||start-voice.start>Math.min(.12,mergeWindow)||start>=voice.end)continue;
      const end=Math.max(voice.end,start+clamp(duration,.04,8,.45)),tail=Math.max(voice.tail,clamp(release,.03,8,this.params.release));
      if(end>voice.end||tail>voice.tail){
        voice.envelope.gain.cancelScheduledValues(Math.max(voice.end,voice.start+voice.attack+.0001));
        voice.envelope.gain.setValueAtTime(voice.gain,end);
        voice.envelope.gain.exponentialRampToValueAtTime(Math.min(.0001,voice.gain*.001),end+tail);
        voice.source.stop(end+tail+.03);voice.end=end;voice.tail=tail;
      }
      this.playbackStats.merged++;return start;
    }
    // A repeated key hands over to its new strike. Independently stacking the
    // same recorded strings creates beating and consumes the whole voice budget
    // during pedalled chords. Opt-in: older playing styles retain their tails.
    if(restrike)for(const voice of this.voices)if(voice.restrike&&voice.track===track&&voice.note===note&&(!restrikeGroup||voice.group===group)){
      this.playbackStats.restrikes++;this._release(voice,clamp(restrikeTail,.03,.15,.045),mergeWindow>0?start:now);
    }
    // Reserve room before allocating a source. At the budget boundary the oldest
    // voice fades out before its replacement begins, including chord voices.
    if(Number.isFinite(polyphony)){const same=[...this.voices].filter(v=>v.track===track);if(same.length>=Math.max(1,Math.min(restrikeGroup?24:16,polyphony))){this.playbackStats.voiceSteals++;this._release(same[0],.008);}}
    if (this.voices.size >= 64) {
      this.playbackStats.voiceSteals++;
      this._release(this.voices.values().next().value, 0.004);
      start = Math.max(start, now + 0.006);
    }
    const sample = nearestSample(note, this.samples), source = ctx.createBufferSource(), envelope = ctx.createGain();
    source.buffer = this.buffers.get(sample.midi);
    source.playbackRate.value = 2 ** ((note - sample.midi) / 12);
    const leftDepth=group==='blues'&&originalLeft?depthProfile(level/10,this.params):null;
    const clarity = leftDepth?.clarity??(this.tracks[track - 1].profile.clarity || 0);
    const voiceProfile = pianoVoiceProfile({softness: softness * (1 - .2 * clarity), accent, note, sampleRate: ctx.sampleRate});
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass'; tone.Q.value = 0.4; tone.frequency.value = Math.min(voiceProfile.cutoffHz,leftDepth?.cutoffHz??Infinity);
    const gain = Math.min(1, clamp(velocity, 0.01, 1, 0.5) * voiceProfile.velocityGain) * voiceProfile.levelGain * voiceLevel * (leftDepth?.levelGain??1);
    const attack = this.params.attack + voiceProfile.attackExtra + (leftDepth?.attackExtra??this.tracks[track - 1].profile.attackExtra);
    // Even an intentionally long manual attack completes before release starts.
    // Foreground Piano phrasing keeps its authored legato/staccato envelope at
    // close range. Distance still controls pitch, tone, space and output level.
    const end = start + Math.max(attack, clamp(duration, 0.04, 8, 0.45) * (preserveArticulation?1:(this.tracks[track-1].profile.hold??1) / (1 + 3 * clarity)));
    const tail = clamp(release, .03, 8, this.params.release) * (preserveArticulation?1:(this.tracks[track-1].profile.tail??1) / (1 + 4 * clarity));
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(gain, start + attack);
    envelope.gain.setValueAtTime(gain, Math.max(start + attack, end));
    envelope.gain.exponentialRampToValueAtTime(Math.min(0.0001, gain * 0.001), end + tail);
    source.connect(tone); tone.connect(envelope);
    if(leftDepth||!bypassColour)this.prepareRoom(track-1);
    const leftSends=[];
    if(leftDepth){
      const direct=ctx.createGain(),room=ctx.createGain();leftSends.push(direct,room);
      direct.gain.value=leftDepth.directGain;room.gain.value=leftDepth.roomSend;
      envelope.connect(direct);direct.connect(this.stems?.mixes[track-1].leftHand||this.leftHand);envelope.connect(room);room.connect(this.stems?.mixes[track-1].roomBus||this.roomBus);
    }else if(bypassColour){
      let bus=this.ringtoneBuses.get(track-1);
      if(!bus){bus=new PianoRingtoneBus(this,track-1);this.ringtoneBuses.set(track-1,bus);}bus.resume();envelope.connect(bus.input);
    }else envelope.connect(this.colourDrys[track - 1]);
    const voice = {shakeDuration:duration,shakeVelocity:velocity,shakeVoiceGain:voiceGain,sampleMidi:sample.midi,track, note, group, pedal, restrike, bypassColour, source, tone, envelope, start, attack, end, tail, gain, voiceProfile, reason};
    this.voices.add(voice);
    this._space(track-1);
    if (!leftDepth&&!bypassColour) {
      if (!this.colours[track-1]) this._syncColour(track);
      const colour=this.colours[track-1];
      voice.colourDetach?.(); voice.colourDetach = colour?.attach(envelope, reason, start, attack);
      colour?.note({note, gain, start, attack});
    }
    source.onended = () => {voice.colourDetach?.(); source.disconnect(); tone.disconnect(); envelope.disconnect();leftSends.forEach(node=>node.disconnect()); this.voices.delete(voice);};
    source.start(start); source.stop(end + tail + 0.03);
    this.onNoteScheduled?.(track,start-ctx.currentTime);
    return start;
  }
  glideChord(hit,notes){return hit.renewChord?renewPianoChord(this,hit,notes):glidePianoChord(this,hit,notes);}
  ringingChord(track,group='whatsapp-ordinary'){return ringingChordVoices(this,track,group,this.currentTime).map(v=>v.note);}
  _release(voice, duration = 0.04, at = this.currentTime) {
    if (!voice || !this.voices.has(voice)) return;
    const now = Math.max(this.currentTime,at);
    if (typeof voice.envelope.gain.cancelAndHoldAtTime === 'function') voice.envelope.gain.cancelAndHoldAtTime(now);
    else voice.envelope.gain.cancelScheduledValues(now);
    this.tracks[voice.track - 1].releasingUntil = Math.max(this.tracks[voice.track - 1].releasingUntil, now + duration);
    voice.envelope.gain.setTargetAtTime(0, now, duration / 5);
    try { voice.source.stop(now + duration); } catch (_) { /* already ended */ }
    this.voices.delete(voice);
  }
  releaseGroup(group,track=null,duration=.04) {
    for(const voice of this.voices)if(voice.group===group&&(track===null||track===voice.track))this._release(voice,clamp(duration,.03,.3,.04));
    if(group==='whatsapp-ring')for(const [i,bus] of this.ringtoneBuses)if(track===null||i===track-1)bus.stop(duration);
  }
  liftPedal(track,group,duration=.32) {
    // Re-pedal only the accompaniment's held strings. Typing, Send and other
    // phones keep ringing; this never modulates a shared volume or compressor.
    for(const voice of this.voices)if(voice.pedal&&voice.track===track&&voice.group===group)this._release(voice,clamp(duration,.12,.6,.32));
  }
  releaseTrack(track) {
    this.ringtoneBuses.get(track-1)?.stop(.12);
    this.spaces[track-1]?.dispose();this.spaces[track-1]=null;
    if (this.distances[track - 1]) this.distances[track - 1].active = false;
    for (const voice of this.voices) if (voice.track === track) this._release(voice, 0.2);
    this.colours[track-1]?.dispose();this.colours[track-1]=null;this.colour=this.colours[0];
  }
  stop() {
    this.enabled = false;
    for(const bus of this.ringtoneBuses.values())bus.stop();
    this.spaces.forEach(s=>s?.dispose());this.spaces.fill(null);
    this.distances.forEach(distance => {distance.active = false;});
    if (!this.context) return;
    this.colours.forEach(c=>c?.dispose());this.colours.fill(null);this.colour=null;
    for (const voice of this.voices) this._release(voice);
    this.master.gain.cancelScheduledValues(this.currentTime);
    this.master.gain.setTargetAtTime(0, this.currentTime, 0.005);
    this.stems?.stop();
    // Clear the old room tail so restart never revives a previous session.
    clearPianoRoom(this);
    const token = ++this.suspendToken;
    setTimeout(() => {if (token === this.suspendToken && !this.enabled && !this.keepOutputOpen && this.context.state !== 'closed') this.context.suspend().catch(() => {});}, 60);
  }
  dispose() {
    this.stop(); this.suspendToken++;
    if (this.context && this.context.state !== 'closed') this.context.close().catch(() => {});
    this.buffers.clear(); this.loaded = false;
  }
  peak() {
    if (!this.analyser || this.context.state !== 'running' || !this.enabled) return 0;
    if(this.stems){const peak=this.stems.peak();this.lastPeak=Math.max(this.lastPeak,peak);return peak;}
    this.analyser.getFloatTimeDomainData(this.meterData);
    let peak = 0; for (const value of this.meterData) peak = Math.max(peak, Math.abs(value));
    this.lastPeak = Math.max(this.lastPeak, peak);
    return peak;
  }
}
