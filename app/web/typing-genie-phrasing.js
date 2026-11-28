import {pianoKeys} from './piano-clock.js';

export const typingDefaults = Object.freeze({phraseNotes:null, temperature:null, palette:'preset', speed:1, reach:0, rhythm:'preset', burstWidth:10});
// Listening edits live in this tab. They are deliberately outside the saved
// WhatsApp settings, whose signature also governs cue admission and resets.
export const typingPreview = {...typingDefaults};
if (new URLSearchParams(globalThis.location?.search).get('typing') === 'free') typingPreview.rhythm = 'free';

export function tuneTypingGenie(input, pitch, settings = typingPreview) {
  if (input.freeGenie) {
    const band = pitch.distanceAllowed ?? pitch.allowed;
    const span = Math.min(settings.burstWidth ?? 10, band.at(-1) - band[0]);
    let low = band[0] + ((band.at(-1) - band[0]) - span) * (pitch.position ?? .5);
    const tones = pitch.harmonyTones ?? pitch.chord.map(n => n % 12);
    const isChord = note => tones.includes(note % 12);
    const nearest = (notes, target) => notes.reduce((a,b) => Math.abs(a-target) <= Math.abs(b-target) ? a : b);
    const inBand = band.filter(isChord);
    // Slide inside the phone's own band if its edge would cut out all chord tones.
    if (inBand.length) {
      const anchor = nearest(inBand, low + span / 2);
      low = Math.max(anchor - span, Math.min(low, anchor));
    }
    const window = band.filter(n => n >= low - 1e-8 && n <= low + span + 1e-8);
    if (!window.length) window.push(nearest(band, low + span / 2));
    const chord = window.filter(isChord);
    const previous = input.previousTypingNote;
    const resolving = Number.isInteger(previous) && !isChord(previous);
    const onChord = input.chordAccent || resolving || input.previousTypingHarmony !== pitch.harmonyStep || !Number.isInteger(previous);
    let keys = onChord && chord.length ? chord : window;
    if (Number.isInteger(previous)) {
      // Passing notes move by a step. A new chord or a move across the room
      // takes precedence over voice leading from a now-distant last note.
      const close = keys.filter(n => Math.abs(n - previous) <= (resolving || !isChord(n) ? 2 : 5));
      keys = close.length ? close : [nearest(keys, previous)];
    }
    return {...input, keyList:keys, harmonyAllowed:keys, burstWindow:[window[0],window.at(-1)],
      temperature:settings.temperature ?? input.temperature, repeatLimit:0, soloFreedom:false, reportTypingChoice:true};
  }
  const wide = settings.palette === 'scale';
  let keys = wide ? (pitch.distanceAllowed ?? pitch.allowed) : input.keyList;
  const reach = settings.reach ?? 0;
  const chordTones = pitch.harmonyTones ?? pitch.chord?.map(n => n % 12);
  if (reach > 0) {
    const low = keys[0] - reach, high = keys.at(-1) + reach;
    const expanded = pianoKeys(pitch.genie).filter(n => n >= low && n <= high &&
      (wide || !pitch.harmonyTones || chordTones.includes(n % 12) || keys.includes(n)));
    if (expanded.length) keys = expanded;
  }
  if (input.typingLanding && chordTones?.length) {
    const landing = keys.filter(n => chordTones.includes(n % 12));
    if (landing.length) keys = landing;
    else if (pitch.chord?.length) keys = pitch.chord;
  }
  return {...input, keyList:keys, temperature:settings.temperature ?? input.temperature,
    ...((wide || reach || input.typingLanding) && input.harmonyAllowed ? {harmonyAllowed:keys} : {}),
    reportTypingChoice:true};
}

// Work on a newly admitted phrase, before the layer scheduler sets its end.
// The first attack remains on the cue. A pause cannot create another phrase.
export function shapeGeniePhrase(hits, scene, random = Math.random) {
  const settings = scene.typingPreview;
  if (!settings || !hits.length) return hits;
  const speed = settings.speed ?? 1;
  if (settings.rhythm === 'free') return freeBurstTiming(hits, scene, speed, random);
  const answer = settings.rhythm === 'answer';
  const count = hits.length;
  const beat = 60 / (scene.bpm || 120);
  const opening = scene.typingGap < 3 ? [.5, .25, .75] : [.75, .75];
  const continuation = [.5, .25, .25, .5];
  let at = hits[0].at, previousGap = hits[0].deltaTime;
  return hits.map((hit, i) => {
    const slot = {...hit, phraseStep:i, phraseCount:count};
    if (!answer && speed === 1) return slot;
    const last = i === count - 1;
    const beats = opening[i] ?? continuation[(i - opening.length) % continuation.length];
    const gap = answer ? beat * (last ? 1 : beats) :
      last ? hit.deltaTime : hits[i+1].at - hit.at;
    const actualGap = Math.max(.055, gap / speed);
    const scheduled = {...slot, at, deltaTime:previousGap,
      duration:answer ? actualGap * (last ? 1.15 : .82) : hit.duration * actualGap / gap};
    if (answer) Object.assign(scheduled, {
      role:last ? 'resolve' : i === 0 ? 'arrival' : 'passing',
      typingLanding:last, recallPair:false, mergeWindow:0,
      velocity:hit.velocity * (i === 0 ? 1.15 : last ? .92 : .82)
    });
    at += actualGap;
    previousGap = actualGap;
    return scheduled;
  });
}

// Sample beat subdivisions per burst. A short group can keep its pulse before
// the next changes pace. Nothing here chooses pitches or prescribes a cadence.
function freeBurstTiming(hits, scene, speed, random) {
  const pace = .75 + .5 * (scene.position ?? .5);
  const beat = 60 / ((scene.bpm || 120) * pace);
  let at = hits[0].at, elapsed = 0, step = 0, subdivisions = 0, groupLeft = 0;
  return hits.map((hit, i) => {
    if (!groupLeft) {
      const draw = random();
      subdivisions = draw < .46 ? 1 : draw < .85 ? 2 : 3;
      groupLeft = 1 + Math.floor(random() * 3);
    }
    groupLeft--;
    const breath = groupLeft === 0 && random() < .22 ? 2 : 0;
    const gap = Math.max(.06, (subdivisions + breath) * beat / (4 * speed));
    const touch = i === 0 ? 1.16 : step % 4 === 0 ? 1.03 : .91;
    const slot = {...hit, at, freeGenie:true, modelAtAttack:true, trialMelody:false,
      role:undefined, phraseStep:i, phraseCount:hits.length, chordAccent:i===0 || step%4===0 || i===hits.length-1, chordVoices:1, recallPair:false, mergeWindow:0,
      deltaTime:i ? elapsed : Math.min(1, scene.typingGap ?? 1), duration:Math.max(.06, gap * (breath ? .62 : .94)),
      velocity:hits[0].velocity * touch, accent:i === 0 ? .25 : step % 4 === 0 ? .12 : .04};
    elapsed = gap;
    step += subdivisions + breath;
    at += gap;
    return slot;
  });
}
