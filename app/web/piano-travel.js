// A short authored piano run follows a real distance change. It is not a stream
// of invented radio readings and does not alter the continuous control value.
import {distancePosition, pitchWindow} from './piano-phrasing.js';
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export function travelGoal(keys, target, rhythm, genie, previous = null, direction = 0) {
  const window = pitchWindow(keys, distancePosition(target * 10, rhythm), genie);
  if (!window.length) return null;
  const centre = window[Math.floor((window.length - 1) / 2)];
  if (!direction || !Number.isFinite(previous)) return centre;
  const directional = window.filter(note => direction * (note - previous) > 0);
  // A falling observation must never manufacture an ascending run merely
  // because the previous model note happened to sit low in its broad window.
  return directional.length ? directional.reduce((best,note) => Math.abs(note-centre) < Math.abs(best-centre) ? note : best) : null;
}
export function travelKeys(keys, previous, goal) {
  if (!Number.isFinite(previous) || !Number.isFinite(goal)) return [];
  const direction = Math.sign(goal - previous);
  if (!direction) return [];
  const ahead = keys.filter(note => direction * (note - previous) > 0 && direction * (goal - note) >= 0);
  if (direction < 0) ahead.reverse();
  // The real model picks one of the next two scale notes, keeping the descent or
  // ascent directional without replacing its generated result with a fixed note.
  return ahead.slice(0, 2).sort((a, b) => a - b);
}
export function travelRate(rhythm) {
  return Math.min(clamp(rhythm.travel_rate || 8, 1, 12), clamp(rhythm.max_hz || 8, 1, 16));
}
export const travelStyle = rhythm => rhythm.travel_style || 'staircase';
export const travelPhraseBudget = rhythm => 3 + Math.round(clamp(rhythm.travel_amount ?? .35, 0, 1) * 9);
export function makeTravel(keys, previous, target, rhythm, genie, now, startLevel = target, remaining = Infinity) {
  if (rhythm.travel_notes !== true || !(genie.pitch_span > 0) || !Number.isFinite(previous)) return null;
  const goal = travelGoal(keys, target, rhythm, genie, previous, Math.sign(target - startLevel));
  if (goal === previous || goal === null) return null;
  const steps = keys.filter(note => note >= Math.min(goal, previous) && note <= Math.max(goal, previous)).length;
  const controlTime = Math.abs(target - startLevel) * (target > startLevel ? rhythm.approach_s ?? .35 : rhythm.response_s ?? 2);
  const style = travelStyle(rhythm), amount = clamp(rhythm.travel_amount ?? .35, 0, 1);
  const maxHits = style === 'staircase' ? Infinity : Math.min(remaining, 2 + Math.round(amount * 6));
  if (maxHits <= 0) return null;
  const duration = style === 'staircase' ? Math.min(12, Math.max(1, controlTime + steps / travelRate(rhythm) + .5))
    : Math.min(4, Math.max(.7, controlTime * .7 + (maxHits - 1) / travelRate(rhythm) * 1.5 + .3));
  return {goal, target, startLevel, startNote: previous, nextAt: now, style, maxHits, requested: 0,
    expiresAt: now + duration};
}

export function travelProgressKeys(keys, previous, travel, level, rhythm) {
  const start = distancePosition(travel.startLevel * 10, rhythm);
  const target = distancePosition(travel.target * 10, rhythm);
  const current = distancePosition(level * 10, rhythm);
  const progress = Math.abs(target - start) < 1e-8 ? 1 : clamp((current - start) / (target - start), 0, 1);
  const direction = Math.sign(travel.goal - travel.startNote);
  const desired = travel.startNote + (travel.goal - travel.startNote) * progress;
  if (!travel.style || travel.style === 'staircase')
    return travelKeys(keys, previous, travel.goal).filter(note => direction * (note - desired) <= 1e-8);
  // No movement yet: leave the Change accent to the clock, not a repeated run.
  if (progress < .01) return [];
  const nearest = note => keys.reduce((best, n, i) => Math.abs(n - note) < Math.abs(keys[best] - note) ? i : best, 0);
  if (!keys.length) return [];
  const centre = nearest(desired), last = nearest(previous), goal = nearest(travel.goal);
  const leaps = clamp(rhythm.travel_leaps ?? .45, 0, 1);
  const radius = travel.style === 'free' ? 3 + Math.round(leaps * 5) : 1 + Math.round(leaps * 2);
  const maxLeap = 1 + Math.round(leaps * (2 + Math.abs(travel.target - travel.startLevel) * 6));
  // The model can repeat or turn locally. The moving window, not a mandatory
  // next note, supplies the broad direction. Large observations allow wider jumps.
  return keys.filter((note, i) => {
    if (travel.style === 'free') return Math.abs(i - centre) <= radius;
    const step = direction * (i - last);
    const reachableCentre = clamp(centre, last - maxLeap, last + maxLeap);
    return Math.abs(i - reachableCentre) <= radius && step >= -Math.round(leaps * 2)
      && step <= maxLeap && direction * (i - goal) <= 0;
  });
}
