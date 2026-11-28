// Authored phrase/rhythm forms. New pitches come from Genie; a reply recalls
// only pitches actually returned for this phone's preceding generated motif.
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const motifMode = rhythm => rhythm.close_style === 'motifs';
function phraseSteps(count, build, answer) {
  // Keep the straight pulse, introducing offbeats across the phrase in stages.
  // Even full intensity never switches to a surprise double-speed grid.
  return Array.from({length: count}, (_, i) => i).filter(i => {
    if (answer && i >= count - 3 && i % 2) return false;
    return i % 2 === 0 || build >= ({7: .3, 3: .45, 5: .6, 1: .75}[i % 8]);
  });
}
export function prepareMotif(track, now, rhythm, random = Math.random, anchor = 0) {
  if ((track.closeBuild || 0) < .15) {
    track.soloPhrase = null; track.soloMotif = null; track.soloMotifTiming = null; track.soloMotifEmphasis = false; track.soloPhraseCount = 0; return;
  }
  const previous = track.soloPhrase;
  if (previous && now < previous.until - 1e-8) return;
  if (previous?.kind === 'make') {
    track.soloMotif = previous.notes.length >= 3 && new Set(previous.notes).size >= 3 ? [...previous.notes] : null;
    track.soloMotifTiming = track.soloMotif ? {steps: [...previous.playedSteps], count: previous.count} : null;
    track.soloMotifEmphasis = !!track.soloMotif && previous.emphasis && previous.notes[0] === previous.notes[1];
  }
  const beat = 60 / (rhythm.bpm || 60), build = track.closeBuild;
  const id = track.soloPhraseCount++, cycle = Math.floor(id / 4);
  let kind = ['make', 'repeat', 'fall', 'answer'][id % 4];
  if (kind === 'repeat' && !track.soloMotif) kind = 'make';
  const ceiling = clamp(rhythm.close_max_hz ?? 12, 4, 32);
  const division = [1, 2, 4].filter(n => n / beat <= ceiling).at(-1) || 1;
  const replay = kind === 'repeat' ? [...track.soloMotif] : null;
  const count = replay ? track.soloMotifTiming.count : kind === 'make' ? (build >= .8 ? 16 : build >= .45 ? 12 : 8) : 8;
  const steps = replay ? [...track.soloMotifTiming.steps] : phraseSteps(count, build, kind === 'answer');
  const start = previous && now - previous.until < .12 ? previous.until : anchor + Math.ceil((now - anchor - 1e-8) / beat) * beat;
  const end = start + count * beat / division;
  const rest = (.5 + Math.round(clamp(rhythm.close_space ?? .55, 0, 1) * (1 + random()) * (1 - .35 * build) * 2) / 2) * beat;
  const emphasis = kind === 'repeat' ? track.soloMotifEmphasis : kind === 'make' && build >= .75 && cycle % 2 === 0;
  track.soloPhrase = {id, kind, start, end, until: end + rest, division, count, steps, replay, emphasis, notes: [], playedSteps: [], answer: kind === 'answer'};
  track.soloNext = null; track.soloInterval = null;
}
export function motifProfile(track, rhythm) {
  if ((track.closeBuild || 0) < .15) return null;
  const beat = 60 / (rhythm.bpm || 60), division = track.soloPhrase?.division || 1;
  return {interval: beat / division, rate: division / beat, beat, build: track.closeBuild, patterned: true,
    label: {make: 'Genie motif', repeat: 'Motif reply', fall: 'Descending run', answer: 'Spaced answer'}[track.soloPhrase?.kind] || 'Genie motif'};
}
export function motifDecision(track, at, profile) {
  const phrase = track.soloPhrase;
  if (!phrase || at < phrase.start - 1e-8 || at >= phrase.end - 1e-8) return {play: false, rest: true};
  const step = Math.round((at - phrase.start) / profile.interval);
  if (step >= phrase.count) return {play: false, rest: true};
  const index = phrase.steps.indexOf(step);
  if (index < 0) return {play: false, rest: false};
  const energy = clamp(profile.build, 0, 1), progress = step / Math.max(1, phrase.count - 1);
  const accents = [1, .76, .9, .72];
  const paired = phrase.emphasis && step < 2;
  const accent = (paired ? (step === 0 ? 1 : .48) : accents[step % accents.length]) *
    (step === 0 ? 1 : .82 + .18 * progress) * (.76 + .4 * energy) * (phrase.answer ? .88 + .1 * energy : 1);
  const ending = index === phrase.steps.length - 1;
  return {play: true, rest: false, phraseStart: step === 0, ending,
    interval: ((phrase.steps[index + 1] ?? phrase.count) - step) * profile.interval, accent,
    motifId: phrase.id, motifKind: phrase.kind, motifStep: step,
    replayNote: phrase.replay?.[index] ?? (paired && step === 1 ? phrase.notes[0] : undefined),
    emphasis: paired, descending: phrase.kind === 'fall',
    lift: profile.build >= .55 && ['make', 'answer'].includes(phrase.kind) && step % 4 === 0};
}
export function motifKeys(keys, previous, decision, recorded = []) {
  if (Number.isInteger(decision.replayNote)) return keys.includes(decision.replayNote) ? [decision.replayNote] : [];
  const nearest = Number.isFinite(previous) ? keys.reduce((best, note, i) => Math.abs(note - previous) < Math.abs(keys[best] - previous) ? i : best, 0) : -1;
  if (decision.descending && nearest >= 0) {
    const lower = keys.filter(note => note < previous).slice(-2);
    // Straight four-note groups; at the bottom, leave a rest.
    if (decision.motifStep % 4) return lower;
    // Start the next group near the previous tone, with room to fall again.
    const head = keys.filter((note, i) => note !== previous && i >= nearest - 1 && i <= nearest + 2);
    if (head.length) return head;
  }
  const fresh = keys.filter(note => note !== previous);
  if (decision.motifKind === 'make' && recorded.length >= 3 && new Set(recorded).size < 3) {
    const varied = fresh.filter(note => !recorded.includes(note));
    if (varied.length) return varied;
  }
  // Let Genie choose a nearby higher tone at occasional fresh phrase heads.
  // Never transpose a result or change the exact pitches of a recalled motif.
  if (decision.lift) {
    const higher = fresh.filter(note => note > previous).slice(0, 2);
    if (higher.length) return higher;
  }
  return fresh.length ? fresh : keys;
}
export function rememberMotif(track, event, note) {
  if (Number.isInteger(note) && event.motifKind === 'make' && event.motifId === track.soloPhrase?.id && track.soloPhrase.kind === 'make') {
    track.soloPhrase.notes.push(note);
    track.soloPhrase.playedSteps.push(event.motifStep);
  }
}
