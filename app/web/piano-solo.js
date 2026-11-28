// Authored rhythm/input constraints; Genie creates pitches, with optional motif recall.
import {motifMode, motifProfile, motifDecision} from './piano-motifs.js';
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const SOLO_DEFAULTS = {close_build: true, close_build_s: 12, close_max_hz: 12, close_space: .55, close_reach: .25};
export function resetSolo(track) {
  track.closeHeld = 0; track.closeBuild = 0; track.closeAt = null;
  track.soloNext = null; track.soloInterval = null;
  track.soloButton = null; track.soloPhrase = null; track.soloPhraseCount = 0;
  track.soloMotif = null; track.soloMotifTiming = null; track.soloMotifEmphasis = false;
}
export function advanceSolo(track, now, rhythm, enabled) {
  const elapsed = track.closeAt == null ? 0 : now - track.closeAt;
  track.closeAt = now;
  if (!enabled || rhythm.close_build === false || !track.active || elapsed > .3 || elapsed < 0) {
    resetSolo(track); track.closeAt = now; return;
  }
  const seconds = clamp(rhythm.close_build_s ?? 12, 4, 40);
  track.closeHeld = clamp((track.closeHeld || 0) + (track.level >= 9.5 ? elapsed : -elapsed * seconds / 3), 0, seconds);
  track.closeBuild = track.closeHeld / seconds;
}
export function soloProfile(track, rhythm) {
  if (motifMode(rhythm)) return motifProfile(track, rhythm);
  const build = track.closeBuild || 0, beat = 60 / (rhythm.bpm || 60);
  if (build < .15) return null;
  const target = build < .4 ? 4 : build < .75 ? 6 : 8;
  const ceiling = clamp(rhythm.close_max_hz ?? 12, 4, 32);
  const division = [1, 2, 4, 6, 8].filter(n => n <= target && n / beat <= ceiling).at(-1) || 1;
  return {interval: beat / division, rate: division / beat, beat, build,
    label: `Close solo · ${Math.round(build * 100)}% · phrases`};
}
export function soloDecision(track, at, rhythm, profile, random = Math.random) {
  if (motifMode(rhythm)) return motifDecision(track, at, profile);
  let phrase = track.soloPhrase;
  if (!phrase || at >= phrase.until - 1e-8) {
    const beats = 2 + Math.floor(random() * 3), space = clamp(rhythm.close_space ?? .55, 0, 1);
    const restBeats = .5 + Math.round(space * (1 + random() * 2) * 2) / 2;
    const answer = (track.soloPhraseCount++ || 0) % 2 === 1;
    phrase = track.soloPhrase = {start: at, end: at + beats * profile.beat,
      until: at + (beats + restBeats) * profile.beat, answer,
      run: !answer && profile.build >= .25 && random() < Math.min(1, .3 + profile.build),
      runBeats: profile.build < .4 ? .5 : profile.build < .75 ? 1 : 1.5};
  }
  if (at >= phrase.end - 1e-8) return {play: false, rest: true};
  const step = Math.round((at - phrase.start) / profile.interval);
  const stride = phrase.answer ? 4 : 2;
  const run = phrase.run && at >= phrase.end - profile.beat * phrase.runBeats - 1e-8;
  const play = run || step % stride === 0;
  return {play, rest: false, phraseStart: step === 0,
    interval: profile.interval * (run ? 1 : stride),
    accent: (phrase.answer ? .72 : step === 0 ? 1 : .86) * (run ? .85 : 1)};
}
export function soloArticulation(profile, sound, decision = {}) {
  const interval = decision.interval || profile.interval;
  if (profile.patterned) return {
    duration: Math.min(sound.note_length ?? .45, Math.max(.1, interval * (1.05 + .2 * profile.build), decision.ending ? (profile.beat || interval * 4) * .9 : 0)),
    release: Math.min(sound.release ?? 2.5, .22 + .23 * profile.build),
    softness: clamp(sound.softness ?? .7, 0, 1) * (1 - clamp(profile.build, 0, 1)),
    accent: clamp((decision.accent ?? 1) * .65, 0, 1)};
  return {duration: Math.min(sound.note_length ?? .45, Math.max(.08, interval * .8)),
    release: Math.min(sound.release ?? 2.5, Math.max(.12, Math.min(.3, interval * .7))),
    softness: Math.min(sound.softness ?? .7, .42), accent: decision.phraseStart ? .35 : .12};
}
// Mostly retain or nudge the virtual input. No stored input or pitch contour.
export function soloButton(track, position, random = Math.random) {
  const previous = track.soloButton ?? Math.round(position * 5);
  const roll = random(), step = roll < .52 ? 0 : roll < .74 ? -1 : roll < .96 ? 1 : (random() < .5 ? -2 : 2);
  track.soloButton = clamp(previous + step, 0, 7);
  return track.soloButton;
}
export function soloKeys(keys, position, genie, build, previous = null, reach = .25) {
  if (!keys.length) return keys;
  reach = clamp(reach, 0, 1);
  const low = keys[0], high = keys.at(-1), range = high - low;
  const width = genie.pitch_span > 0 ? Math.min(range, genie.pitch_span + build * (6 + 12 * reach)) : range;
  const start = low + (range - width) * position;
  const region = keys.filter(note => note >= start - 1e-8 && note <= start + width + 1e-8);
  if (!Number.isFinite(previous) || !region.length) return region.length ? region : keys;
  const nearest = region.reduce((best, note, i) => Math.abs(note - previous) < Math.abs(region[best] - previous) ? i : best, 0);
  const radius = 2 + Math.round(reach * 2);
  return region.filter((_, i) => Math.abs(i - nearest) <= radius);
}
