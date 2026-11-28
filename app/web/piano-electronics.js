// Sound design for already-generated Genie notes. No sequencer or pitch source.
export const ELECTRONIC_COLOURS = {
  acid: {name: 'Acid synth', description: 'A saw-wave synth playing the Genie notes. Resonance and filter motion give it an acid squelch; Drive adds bite.'},
  fm: {name: 'FM glass', description: 'A sine synth with harmonic FM: glassy bells, metallic plucks and bright digital tones. Motion sets the FM depth.'},
  ring: {name: 'Ring mod', description: 'Turns the piano into a metallic, alien texture. Cutoff also tunes the ring carrier; Motion makes it wander.'},
  crush: {name: 'Digital crush', description: 'Coarse digital distortion and pulsing gates. Drive reduces bit depth; Motion makes the pulse deeper.'},
};
export const ELECTRONIC_DEFAULTS = {fx_cutoff: 1800, fx_resonance: .4, fx_drive: .45, fx_motion: .45, fx_rate: 2, fx_decay: .45};
export const ELECTRONIC_LIMITS = {fx_cutoff: [120, 12000], fx_resonance: [0, 1], fx_drive: [0, 1], fx_motion: [0, 1], fx_rate: [.1, 12], fx_decay: [.08, 2]};
export const electronic = id => Object.hasOwn(ELECTRONIC_COLOURS, id);
export function electronicSettings(params) {
  return Object.fromEntries(Object.entries(ELECTRONIC_DEFAULTS).map(([key, fallback]) => {
    const number = Number(params[key]), [low, high] = ELECTRONIC_LIMITS[key];
    return [key, Number.isFinite(number) ? Math.max(low, Math.min(high, number)) : fallback];
  }));
}
export class ElectronicColour {
  constructor(context, destination, settings) {
    this.context = context; this.settings = {...settings, ...electronicSettings(settings)};
    this.nodes = new Set(); this.oscillators = new Set(); this.notes = new Set(); this.sends = new Set();
    this.input = this.node('createGain'); this.output = this.node('createGain'); this.output.gain.value = 0;
    this.meter = this.node('createAnalyser'); this.meter.fftSize = 256; this.meterData = new Float32Array(256);
    this.output.connect(this.meter); this.meter.connect(destination);
    this.shaper = this.node('createWaveShaper'); this.shaper.oversample = '2x';
    this.filter = this.node('createBiquadFilter'); this.filter.type = 'lowpass';
    this.shaper.connect(this.filter); this.filter.connect(this.output);
    this.lfo = this.oscillator(2); this.sweep = this.node('createGain');
    this.lfo.connect(this.sweep); this.sweep.connect(this.filter.frequency);
    if (settings.colour === 'ring') {
      this.ring = this.node('createGain'); this.ring.gain.value = 0;
      this.carrier = this.oscillator(220); this.carrier.connect(this.ring.gain);
      this.wander = this.node('createGain'); this.lfo.connect(this.wander); this.wander.connect(this.carrier.frequency);
      this.input.connect(this.ring); this.ring.connect(this.shaper);
    } else if (settings.colour === 'crush') {
      this.gate = this.node('createGain'); this.gate.gain.value = .65;
      this.pulse = this.node('createGain'); this.lfo.connect(this.pulse); this.pulse.connect(this.gate.gain);
      this.input.connect(this.gate); this.gate.connect(this.shaper);
    } else this.input.connect(this.shaper);
    this.update(this.settings);
  }
  node(method, ...args) {const node = this.context[method](...args); this.nodes.add(node); return node;}
  oscillator(frequency) {
    const osc = this.node('createOscillator'); osc.type = 'sine'; osc.frequency.value = frequency;
    osc.start(); this.oscillators.add(osc); return osc;
  }
  set(param, value) {
    const now = this.context.currentTime;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now); else param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, .025);
  }
  update(settings) {
    if (this.disposed) return;
    const old = this.settings;
    this.settings = {...settings, ...electronicSettings(settings)};
    const p = this.settings, ring = p.colour === 'ring', crush = p.colour === 'crush';
    const amount = Number.isFinite(p.colour_amount) ? Math.max(0, Math.min(1, p.colour_amount)) : 0;
    this.set(this.output.gain, amount * (ring ? 1.25 : crush ? .62 : .68));
    this.set(this.filter.frequency, p.fx_cutoff);
    this.set(this.filter.Q, .5 + p.fx_resonance * 5);
    this.set(this.lfo.frequency, p.fx_rate);
    this.set(this.sweep.gain, p.fx_cutoff * p.fx_motion * .65);
    if (ring) {
      const frequency = 30 + p.fx_cutoff * .12;
      this.set(this.carrier.frequency, frequency); this.set(this.wander.gain, frequency * p.fx_motion * .7);
    }
    if (crush) this.set(this.pulse.gain, p.fx_motion * .6);
    if (!this.shaper.curve || old.fx_drive !== p.fx_drive) {
      const curve = new Float32Array(8192), drive = 1 + p.fx_drive * (crush ? 22 : 12);
      const steps = 2 ** (12 - Math.round(p.fx_drive * 9));
      for (let i = 0; i < curve.length; i++) {
        const x = (i * 2 / (curve.length - 1) - 1) * drive;
        const value = Math.tanh(x) / Math.tanh(drive);
        curve[i] = crush ? Math.round(value * steps) / steps : value;
      }
      this.shaper.curve = curve;
    }
  }
  attach(source) {
    if (this.disposed || ['acid', 'fm'].includes(this.settings.colour)) return () => {};
    const send = this.node('createGain'); source.connect(send); send.connect(this.input);
    const detach = () => {
      if (!this.sends.delete(detach)) return;
      try {source.disconnect(send);} catch (_) { /* source already released */ }
      send.disconnect(); this.nodes.delete(send);
    };
    this.sends.add(detach); return detach;
  }
  note({note, gain, start}) {
    if (this.disposed || !['acid', 'fm'].includes(this.settings.colour)) return;
    if (this.notes.size >= 12) this.releaseNote(this.notes.values().next().value);
    const p = this.settings, frequency = 440 * 2 ** ((note - 69) / 12);
    const end = start + p.fx_decay, voice = {nodes: new Set(), sources: []};
    const node = method => {const n = this.node(method); voice.nodes.add(n); return n;};
    const carrier = node('createOscillator'), filter = node('createBiquadFilter'), envelope = node('createGain');
    voice.envelope = envelope; this.notes.add(voice);
    carrier.type = p.colour === 'acid' ? 'sawtooth' : 'sine'; carrier.frequency.value = frequency;
    filter.type = 'lowpass'; filter.Q.value = .5 + p.fx_resonance * 8;
    const base = Math.min(p.fx_cutoff, this.context.sampleRate * .35);
    filter.frequency.setValueAtTime(Math.min(base * (1 + p.fx_motion * 3), this.context.sampleRate * .4), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, base * .28), end);
    envelope.gain.setValueAtTime(0, start); envelope.gain.linearRampToValueAtTime(gain * .72, start + .006);
    envelope.gain.exponentialRampToValueAtTime(.000001, end);
    carrier.connect(filter); filter.connect(envelope); envelope.connect(this.input);
    voice.sources.push(carrier);
    if (p.colour === 'fm') {
      const mod = node('createOscillator'), depth = node('createGain');
      mod.type = 'sine'; mod.frequency.value = frequency * 2;
      depth.gain.setValueAtTime(frequency * (.2 + p.fx_motion * 5), start);
      depth.gain.exponentialRampToValueAtTime(Math.max(.1, frequency * .02), end);
      mod.connect(depth); depth.connect(carrier.frequency); voice.sources.push(mod);
    }
    let ended = 0;
    for (const source of voice.sources) {
      source.onended = () => {
        if (++ended !== voice.sources.length) return;
        for (const n of voice.nodes) {n.disconnect(); this.nodes.delete(n);}
        this.notes.delete(voice);
      };
      source.start(start); source.stop(end + .02);
    }
  }
  releaseNote(voice) {
    this.set(voice.envelope.gain, 0);
    for (const source of voice.sources) {try {source.stop(this.context.currentTime + .04);} catch (_) { /* ended */ }}
    this.notes.delete(voice);
  }
  peak() {
    if (this.disposed) return 0;
    this.meter.getFloatTimeDomainData(this.meterData);
    return this.meterData.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; for (const detach of [...this.sends]) detach();
    this.set(this.output.gain, 0); for (const voice of this.notes) this.releaseNote(voice);
    for (const osc of this.oscillators) {try {osc.stop(this.context.currentTime + .04);} catch (_) { /* ended */ }}
    const timer = setTimeout(() => {for (const n of this.nodes) n.disconnect(); this.nodes.clear(); this.oscillators.clear();}, 120);
    timer.unref?.();
  }
}
