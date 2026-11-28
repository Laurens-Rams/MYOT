// Musical structure around the unchanged Piano Genie model. These are musical
// decisions, never generated sensor readings. A shared sixteenth-note grid keeps
// independent distance densities in time with each other.
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const STEPS = {'1n':16, '2n':8, '4n':4, '8n':2, '16n':1};
const LABELS = ['Whole', 'Half', 'Quarter', 'Eighth', 'Sixteenth'];
const CONTOURS = [[0,1,2,1,-1,0,1,0], [0,-1,1,2,1,0,-1,0], [0,1,0,-1,-2,-1,1,0]];
// Repeatable rhythmic choices: polling frequency and timing do not change them.
const chance = (bar, step, track, salt = 0) => {
  let n = Math.imul(bar + 1, 374761393) ^ Math.imul(step + 1, 668265263) ^ Math.imul(track, 1597334677) ^ salt;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
export function distancePosition(level, rhythm = {}) {
  const closeness = clamp(level / 10, 0, 1);
  // Old patches/fixtures without this control retain their linear mapping.
  if (!Number.isFinite(rhythm.distance_floor)) return closeness;
  const floor = clamp(rhythm.distance_floor, 0, .99);
  const position = clamp((closeness - floor) / (1 - floor), 0, 1);
  return position * position * (3 - 2 * position);
}
export function pitchWindow(keys, position, genie = {}) {
  const span = Number.isFinite(genie.pitch_span) ? clamp(genie.pitch_span, 0, 48) : 0;
  if (!span || !keys.length) return [...keys];
  const low = genie.note_min ?? keys[0], high = genie.note_max ?? keys.at(-1);
  const width = Math.min(span, Math.max(0, high - low));
  const start = low + (high - low - width) * clamp(position, 0, 1), end = start + width;
  const selected = keys.filter(note => note >= start - 1e-8 && note <= end + 1e-8);
  if (selected.length) return selected;
  // A window narrower than a scale step still admits one original scale note.
  const centre = (start + end) / 2;
  return [keys.reduce((nearest, note) => Math.abs(note - centre) < Math.abs(nearest - centre) ? note : nearest)];
}
export function harmonyAmount(level, genie = {}, reason = 'Beat') {
  if (!['entry','beat','change'].includes(String(reason).toLowerCase())) return 0;
  const amount = clamp(genie.chord_amount ?? 0, 0, 1);
  const below = clamp(genie.chord_below ?? .5, .01, 1);
  const position = clamp((below - level / 10) / below, 0, 1);
  return amount * position * position * (3 - 2 * position);
}
export function distanceRhythm(level, rhythm = {}) {
  const far = Math.log2(16 / (STEPS[rhythm.far_division] || 16));
  const near = Math.log2(16 / (STEPS[rhythm.near_division] || 1));
  const density = far + distancePosition(level, rhythm) * (near - far);
  const low = Math.floor(density + 1e-8), high = Math.ceil(density - 1e-8);
  return {density, interval: 60 / (rhythm.bpm || 60) * 4 / 2 ** density,
    label: low === high ? LABELS[low] : `${LABELS[low]} → ${LABELS[high]}`};
}
export function rhythmDecision(level, rhythm, gridStep, track = 1) {
  const profile = distanceRhythm(level, rhythm);
  const bar = Math.floor(gridStep / 16), step = ((gridStep % 16) + 16) % 16, phraseBar = bar % 4;
  const contrast = clamp(rhythm.phrase_contrast ?? .5, 0, 1);
  const variation = clamp(rhythm.rhythm_variation ?? .35, 0, 1);
  // A short breath after the second bar, a longer answer/pause after the fourth.
  // Anchors at the start of each bar remain, including at admitted zero.
  const restSteps = contrast === 0 ? 0 : phraseBar === 3 ? Math.ceil(contrast * 8) : phraseBar === 1 ? Math.ceil(contrast * 4) : 0;
  const rest = restSteps > 0 && step >= 16 - restSteps;
  // Every fourth bar has a lighter response. This subtraction is shared across
  // distances, so closer still means a denser pattern over the same phrase.
  const density = clamp(profile.density - (phraseBar === 3 ? contrast * 1.5 : 0), 0, 4);
  const coarse = Math.max(1, 16 / 2 ** Math.floor(density));
  const finer = Math.max(1, coarse / 2), fraction = density - Math.floor(density);
  const candidate = step % coarse === 0 || (step % finer === 0 && chance(bar,step,track) < fraction);
  // Thin occasional weak subdivisions; keep strong beats. No uniform white-noise
  // choice of timing: all starts still lie on the same grid.
  const omitted = step % 4 !== 0 && chance(bar,step,track,99371) < variation * .45;
  return {...profile, play: candidate && !rest && !omitted, rest,
    phraseStart: step === 0 && phraseBar === 0,
    phrase: rest ? 'Rest' : phraseBar === 3 && contrast > 0 ? 'Breath' : 'Playing',
    breathId: rest ? bar : null,
    accent: (step % 4 === 0 ? 1 : .76 + .12 * chance(bar,step,track,7919)) * (phraseBar === 3 ? 1 - contrast * .25 : 1),
  };
}
export function melodicButton(level, index, motion = 0) {
  const closeness = clamp(level / 10,0,1), centre = closeness * 7;
  if (motion <= 0) return Math.min(7, Math.floor(closeness * 8));
  const contour = CONTOURS[Math.floor(index / 8) % CONTOURS.length];
  const span = clamp(motion,0,1) * (1.2 + closeness * 1.8);
  let key = centre + contour[index % contour.length] * span / 2;
  // Reflect at the keyboard boundaries rather than flattening the phrase at 0/7.
  if (key < 0) key = -key;
  if (key > 7) key = 14 - key;
  return clamp(Math.round(key),0,7);
}
export function phraseArticulation(interval, sound = {}) {
  const gate = clamp(sound.phrase_gate ?? 0,0,1);
  if (gate === 0) return {duration:sound.note_length ?? .45};
  return {duration:Math.min(sound.note_length ?? .45, Math.max(.05,interval * (1.35 - gate))),
    release:Math.min(sound.release ?? 2.5, Math.max(.08,interval * (1.5 - gate)))};
}
