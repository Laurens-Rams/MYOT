/* Optional Track 1 piano colours. All wet paths return through the existing
 * track's distance, pan and room controls. No feedback loops or third-party DSP. */
import {ELECTRONIC_COLOURS, ELECTRONIC_DEFAULTS, electronicSettings, electronic, ElectronicColour} from './piano-electronics.js';
export {ELECTRONIC_COLOURS, ELECTRONIC_DEFAULTS, electronic};
export const EFFECT_IDS = ['drift', 'echo', 'resonance', 'bell', 'metal', 'tuning', 'felt', 'tremolo', 'wide', 'warm', ...Object.keys(ELECTRONIC_COLOURS)];
export const COLOUR_DEFAULTS = {colour: 'original', colour_amount: .35, colour_movement: .3, ...ELECTRONIC_DEFAULTS, ...Object.fromEntries(EFFECT_IDS.map(id => [`mix_${id}`, 0]))};
export const PIANO_COLOURS = {
  ...ELECTRONIC_COLOURS,
  original: {name: 'Original piano', description: 'Your current piano. Effects bypassed; notes, rhythm and sound settings stay unchanged.'},
  drift: {name: 'Soft drift', description: 'A detuned double. Amount moves from subtle layering to a pronounced drifting piano; Movement increases its wandering.'},
  echo: {name: 'Signal echoes', description: 'Two filtered onset repeats, stronger on new readings. Amount lifts them; Movement spreads them apart.'},
  resonance: {name: 'Metallic resonance', description: 'A tuned, bell-like overtone. Amount adds ringing; Movement makes it brighter and longer.'},
  bell: {name: 'High glass · ding', description: 'A clear upper-octave bell attack over the piano. Amount adds glass; Movement lengthens its tuned ring. Follows the played notes, with no random pitches.'},
  metal: {name: 'Struck metal', description: 'A hard steel-like strike over the piano, with a tuned body and short, clanging upper partials. Amount brings it forward; Movement opens a longer, brighter ring. The played note stays in your scale; the metallic partials are timbre.'},
  felt: {name: 'Felt veil', description: 'A dark, intimate low-pass piano layer. Movement opens its tone.'},
  tremolo: {name: 'Tremolo', description: 'A gently pulsing piano layer; Movement controls its speed.'},
  wide: {name: 'Stereo sway', description: 'A piano layer moving between left and right; Movement controls its width and speed.'},
  warm: {name: 'Warm tape', description: 'Soft saturation and a rounded top end. Movement increases the drive.'},
  tuning: {name: 'Tuning texture', description: 'A fading radio colour. Amount moves from the original piano towards a filtered signal; Movement widens and speeds its sweep.'},
};
const clamp = (value, fallback) => Number.isFinite(Number(value)) ? Math.max(0, Math.min(1, Number(value))) : fallback;
export function colourSettings(params = {}) {
  return {colour: (params.colour === 'mix' || Object.hasOwn(PIANO_COLOURS, params.colour)) ? params.colour : 'original',
    ...electronicSettings(params),
    colour_amount: clamp(params.colour_amount, .35), colour_movement: clamp(params.colour_movement, .3),
    ...Object.fromEntries(EFFECT_IDS.map(id => [`mix_${id}`, clamp(params[`mix_${id}`], 0)]))};
}
export function echoEmphasis(reason) {
  return reason === 'Change' ? 1 : reason === 'Travel' ? .65 : .42;
}

export function colourDryLevel(settings) {
  const {colour, colour_amount: amount} = colourSettings(settings);
  if (colour === 'mix') {
    const layers = effectLayers(settings);
    const acoustic = layers.filter(layer => !electronic(layer.colour));
    const electronicAmount = Math.max(0, ...layers.filter(layer => electronic(layer.colour)).map(layer => layer.colour_amount));
    return (1 - electronicAmount) * Math.max(.15, 1 - acoustic.reduce((sum, layer) => sum + (1 - colourDryLevel(layer)), 0) / Math.max(1, acoustic.reduce((sum, layer) => sum + layer.colour_amount, 0)));
  }
  if (electronic(colour)) return 1 - amount;
  return 1 - amount * ({felt: .85, tremolo: .65, wide: .55, warm: .7, drift: .65, echo: .15, resonance: .15, bell:.42, metal:.45, tuning: .9}[colour] || 0);
}

export function effectLayers(params) {
  const settings = colourSettings(params);
  if (settings.colour === 'original' || !settings.colour_amount) return [];
  return settings.colour === 'mix' ? EFFECT_IDS.filter(id => settings[`mix_${id}`] > 0).map(id =>
    ({...settings, colour: id, colour_amount: settings.colour_amount * settings[`mix_${id}`]})) : [settings];
}
export function createPianoColour(context, destination, settings) {
  return electronic(settings.colour) ? new ElectronicColour(context, destination, settings) : new PianoColour(context, destination, settings);
}
// A single dry piano plus bounded, parallel effect returns. These are timbre
// processors of generated notes, not another note generator.
export class PianoColourMix {
  constructor(context, destination, settings) {
    this.context = context; this.destination = destination; this.layers = new Map(); this.voices = new Set();
    this.output = context.createGain(); this.output.connect(destination); this.update(settings);
  }
  update(settings) {
    this.settings = colourSettings(settings);
    const selected = effectLayers(settings), ids = selected.map(layer => layer.colour);
    for (const [id, layer] of this.layers) if (!ids.includes(id)) {layer.dispose(); this.layers.delete(id);}
    this.output.gain.setTargetAtTime(1 / Math.sqrt(Math.max(1, selected.reduce((sum, layer) => sum + layer.colour_amount ** 2, 0))), this.context.currentTime, .025);
    for (const setting of selected) {
      let layer = this.layers.get(setting.colour);
      if (layer) layer.update(setting);
      else {
        layer = createPianoColour(this.context, this.output, setting); this.layers.set(setting.colour, layer);
        for (const voice of this.voices) voice.detaches.push(layer.attach(...voice.args));
      }
    }
  }
  attach(...args) {
    const voice = {args, detaches: [...this.layers.values()].map(layer => layer.attach(...args))}; this.voices.add(voice);
    return () => {voice.detaches.forEach(detach => detach()); this.voices.delete(voice);};
  }
  note(note) {for (const layer of this.layers.values()) layer.note(note);}
  peak() {return Math.max(0, ...[...this.layers.values()].map(layer => layer.peak()));}
  dispose() {
    this.disposed = true;
    for (const voice of this.voices) voice.detaches.forEach(detach => detach());
    this.voices.clear(); for (const layer of this.layers.values()) layer.dispose(); this.layers.clear();
    this.output.gain.setTargetAtTime(0, this.context.currentTime, .025);
    const timer = setTimeout(() => this.output.disconnect(), 150); timer.unref?.();
  }
}

export class PianoColour {
  constructor(context, destination, settings) {
    this.context = context; this.settings = colourSettings(settings);
    this.nodes = new Set(); this.oscillators = new Set(); this.sends = new Set(); this.notes = new Set();
    this.disposed = false;
    this.output = this.node('createGain'); this.output.gain.value = 0;
    this.meter = this.node('createAnalyser'); this.meter.fftSize = 256; this.meterData = new Float32Array(256);
    this.output.connect(this.meter); this.meter.connect(destination);
    this.input = this.node('createGain');
    const movement = this.settings.colour_movement;
    if (['felt', 'warm'].includes(this.settings.colour)) {
      this.filter = this.node('createBiquadFilter'); this.filter.type = 'lowpass'; this.filter.Q.value = .4;
      if (this.settings.colour === 'warm') {
        this.shaper = this.node('createWaveShaper'); this.shaper.oversample = '2x';
        this.input.connect(this.shaper); this.shaper.connect(this.filter);
      } else this.input.connect(this.filter);
      this.filter.connect(this.output);
    } else if (['tremolo', 'wide'].includes(this.settings.colour)) {
      this.lfo = this.oscillator(1); this.modulation = this.node('createGain');
      this.lfo.connect(this.modulation);
      if (this.settings.colour === 'tremolo') {
        this.fader = this.node('createGain'); this.fader.gain.value = .65;
        this.modulation.connect(this.fader.gain); this.input.connect(this.fader); this.fader.connect(this.output);
      } else {
        this.pan = this.node('createStereoPanner'); this.modulation.connect(this.pan.pan);
        this.input.connect(this.pan); this.pan.connect(this.output);
      }
    } else if (this.settings.colour === 'drift') {
      this.delay = this.node('createDelay', .1); this.delay.delayTime.value = .022;
      this.filter = this.node('createBiquadFilter'); this.filter.type = 'lowpass'; this.filter.frequency.value = 5600; this.filter.Q.value = .3;
      this.lfo = this.oscillator(.17 + .8 * movement);
      this.modulation = this.node('createGain'); this.modulation.gain.value = .0006 + .0034 * movement;
      this.lfo.connect(this.modulation); this.modulation.connect(this.delay.delayTime);
      this.input.connect(this.delay); this.delay.connect(this.filter); this.filter.connect(this.output);
    } else if (this.settings.colour === 'echo') {
      this.filter = this.node('createBiquadFilter'); this.filter.type = 'lowpass'; this.filter.frequency.value = 4800; this.filter.Q.value = .4;
      this.lowCut = this.node('createBiquadFilter'); this.lowCut.type = 'highpass'; this.lowCut.frequency.value = 70; this.lowCut.Q.value = .4;
      this.input.connect(this.lowCut); this.lowCut.connect(this.filter);
      this.taps = [1, 2].map((multiple, i) => {
        const delay = this.node('createDelay', 1), level = this.node('createGain');
        delay.delayTime.value = multiple * (.18 + .3 * movement); level.gain.value = i ? .48 : 1;
        this.filter.connect(delay); delay.connect(level); level.connect(this.output);
        return delay;
      });
    } else if (this.settings.colour === 'tuning') {
      this.filter = this.node('createBiquadFilter'); this.filter.type = 'bandpass'; this.filter.frequency.value = 1500; this.filter.Q.value = 1.4;
      this.fader = this.node('createGain'); this.fader.gain.value = .72;
      this.lfo = this.oscillator(.12 + .65 * movement);
      this.modulation = this.node('createGain'); this.modulation.gain.value = 100 + 950 * movement;
      this.fadeMod = this.node('createGain'); this.fadeMod.gain.value = .05 + .2 * movement;
      this.lfo.connect(this.modulation); this.modulation.connect(this.filter.frequency);
      this.lfo.connect(this.fadeMod); this.fadeMod.connect(this.fader.gain);
      this.input.connect(this.filter); this.filter.connect(this.fader); this.fader.connect(this.output);
    }
    this.update(this.settings);
  }
  node(method, ...args) {const node = this.context[method](...args); this.nodes.add(node); return node;}
  oscillator(frequency) {
    const oscillator = this.node('createOscillator'); oscillator.type = 'sine'; oscillator.frequency.value = frequency;
    oscillator.start(); this.oscillators.add(oscillator); return oscillator;
  }
  set(param, value) {
    const now = this.context.currentTime;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now); else param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, .025);
  }
  update(settings) {
    if (this.disposed) return;
    this.settings = colourSettings(settings);
    const {colour, colour_amount: amount, colour_movement: movement} = this.settings;
    this.set(this.output.gain, amount * ({felt: 1.1, warm: .85, tremolo: 1.2, wide: .95, drift: .95, echo: 1.35, resonance: .34, bell:.52, metal:.9, tuning: 1.8}[colour] || 0));
    if (colour === 'felt') this.set(this.filter.frequency, 500 + movement * 3300);
    else if (colour === 'warm') {
      this.set(this.filter.frequency, 3200 + movement * 2800);
      const drive = 1 + movement * 5, curve = new Float32Array(2048);
      for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i * 2 / (curve.length - 1) - 1) * drive) / Math.tanh(drive);
      this.shaper.curve = curve;
    } else if (colour === 'tremolo' || colour === 'wide') {
      this.set(this.lfo.frequency, colour === 'tremolo' ? .8 + movement * 6 : .08 + movement * .8);
      this.set(this.modulation.gain, colour === 'tremolo' ? .1 + movement * .24 : .2 + movement * .75);
    } else if (colour === 'drift') {
      this.set(this.lfo.frequency, .17 + .8 * movement);
      this.set(this.modulation.gain, .0006 + .0034 * movement);
    } else if (colour === 'echo') this.taps.forEach((tap, i) => this.set(tap.delayTime, (i + 1) * (.18 + .3 * movement)));
    else if (colour === 'tuning') {
      this.set(this.lfo.frequency, .12 + .65 * movement);
      this.set(this.modulation.gain, 100 + 950 * movement);
      this.set(this.fadeMod.gain, .05 + .2 * movement);
    }
  }
  attach(source, reason, start = this.context.currentTime, attack = .06) {
    if (this.disposed || ['resonance','bell','metal'].includes(this.settings.colour)) return () => {};
    const send = this.node('createGain'); send.gain.value = this.settings.colour === 'echo' ? echoEmphasis(reason) : 1;
    if (this.settings.colour === 'echo') {
      // Repeat the onset, rather than a long sustain that hides the echo.
      const at = Math.max(start, this.context.currentTime), peak = echoEmphasis(reason);
      send.gain.setValueAtTime(0, at); send.gain.linearRampToValueAtTime(peak, at + .005);
      send.gain.setValueAtTime(peak, at + Math.max(.08, attack) + .08);
      send.gain.linearRampToValueAtTime(0, at + Math.max(.08, attack) + .32);
    }
    source.connect(send); send.connect(this.input);
    const detach = () => {
      if (!this.sends.delete(detach)) return;
      try {source.disconnect(send);} catch (_) { /* source may already have ended */ }
      send.disconnect(); this.nodes.delete(send);
    };
    this.sends.add(detach); return detach;
  }
  note({note, gain, start, attack}) {
    if (this.disposed || !['resonance','bell','metal'].includes(this.settings.colour)) return;
    if(this.settings.colour==='metal'){this.metalNote({note,gain,start});return;}
    // Twelve short harmonic layers maximum. Chord voiceGain is already in gain.
    if (this.notes.size >= 12) this.releaseNote(this.notes.values().next().value);
    const movement = this.settings.colour_movement, fundamental = 440 * 2 ** ((note - 69) / 12);
    const envelope = this.node('createGain'), sources = [];
    const glass=this.settings.colour==='bell';
    const peak = start + (glass?.004:Math.min(.08, Math.max(.008, attack * .4)));
    const end = peak + (glass?.5+1.8*movement:.25+.85*movement);
    envelope.gain.setValueAtTime(0, start); envelope.gain.linearRampToValueAtTime(gain, peak);
    envelope.gain.exponentialRampToValueAtTime(.000001, end); envelope.connect(this.output);
    const layer = {envelope, sources}; this.notes.add(layer);
    const octave = Math.max(2, 2 ** Math.ceil(Math.log2((glass?850:300) / fundamental)));
    for (const [harmonic, weight] of (glass?[[octave,.85],[octave*2,.18],[octave*4,.035]]:[[octave, .8], [octave * 1.5, .15 + .35 * movement]])) {
      if (fundamental * harmonic >= this.context.sampleRate * .45) continue;
      const oscillator = this.node('createOscillator'), level = this.node('createGain');
      oscillator.type = 'sine'; oscillator.frequency.value = fundamental * harmonic; level.gain.value = weight;
      oscillator.connect(level); level.connect(envelope); sources.push({oscillator, level});
      oscillator.onended = () => {
        oscillator.disconnect(); level.disconnect(); this.nodes.delete(oscillator); this.nodes.delete(level);
        if (sources.every(source => source.ended)) return;
        sources.find(source => source.oscillator === oscillator).ended = true;
        if (sources.every(source => source.ended)) {envelope.disconnect(); this.nodes.delete(envelope); this.notes.delete(layer);}
      };
      oscillator.start(start); oscillator.stop(end + .02);
    }
  }
  metalNote({note,gain,start}) {
    if(this.notes.size>=12)this.releaseNote(this.notes.values().next().value);
    const f=440*2**((note-69)/12),m=this.settings.colour_movement;
    const envelope=this.node('createGain'),sources=[];
    envelope.gain.value=gain;envelope.connect(this.output);
    const layer={envelope,sources};this.notes.add(layer);
    // A definite tuned body outlasts the deliberately inharmonic metal edge.
    // Upper modes decay independently, rather than becoming another pad.
    const modes=[[1,.8,.45+1.7*m],[2,.22,.2+.65*m],[2.756,.46,.065+.38*m],[4.07,.3,.04+.25*m],[5.43,.2,.025+.18*m],[7.15,.12,.018+.1*m]];
    for(const [ratio,weight,decay] of modes){
      if(f*ratio>=this.context.sampleRate*.43)continue;
      const oscillator=this.node('createOscillator'),level=this.node('createGain');
      oscillator.type='sine';oscillator.frequency.value=f*ratio;
      level.gain.setValueAtTime(0,start);level.gain.linearRampToValueAtTime(weight,start+.002);
      level.gain.exponentialRampToValueAtTime(.000001,start+decay);
      oscillator.connect(level);level.connect(envelope);const source={oscillator,level};sources.push(source);
      oscillator.onended=()=>{source.ended=true;oscillator.disconnect();level.disconnect();this.nodes.delete(oscillator);this.nodes.delete(level);if(sources.every(s=>s.ended)){envelope.disconnect();this.nodes.delete(envelope);this.notes.delete(layer);}};
      oscillator.start(start);oscillator.stop(start+decay+.02);
    }
  }
  releaseNote(layer) {
    const now = this.context.currentTime;
    this.set(layer.envelope.gain, 0);
    for (const {oscillator} of layer.sources) {try {oscillator.stop(now + .04);} catch (_) { /* ended */ }}
    this.notes.delete(layer);
  }
  peak() {
    if (this.disposed) return 0;
    this.meter.getFloatTimeDomainData(this.meterData);
    let peak = 0; for (const value of this.meterData) peak = Math.max(peak, Math.abs(value));
    return peak;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    // Disconnect sends now, fade the return, then free the bounded tail and LFO.
    for (const detach of [...this.sends]) detach();
    this.set(this.output.gain, 0);
    for (const layer of this.notes) this.releaseNote(layer);
    for (const oscillator of this.oscillators) {try {oscillator.stop(this.context.currentTime + .04);} catch (_) { /* ended */ }}
    this.cleanupTimer = setTimeout(() => {
      for (const node of this.nodes) node.disconnect();
      this.nodes.clear(); this.oscillators.clear(); this.notes.clear();
    }, 120);
    this.cleanupTimer.unref?.();
  }
}
