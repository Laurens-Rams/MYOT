// At far distances one model note becomes the root of a single block chord.
// The model remains monophonic; its chosen pitch stays in the voiced chord.
import {SCALE_CATALOG} from './piano-scales.js';
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const pitchClass = note => ((note % 12) + 12) % 12;
const HARMONIES = [
  {quality:'major', core:[0,4,7], intervals:[0,4,7,9,2], preference:.15},
  {quality:'major', core:[0,4,7], intervals:[0,4,7,11,2], preference:.35},
  {quality:'minor', core:[0,3,7], intervals:[0,3,7,10,5], preference:.15},
  {quality:'minor', core:[0,3,7], intervals:[0,3,7,10,2], preference:.35},
  {quality:'major', core:[0,4,7], intervals:[0,4,7,10,2], preference:.55},
  {quality:'sus', core:[0,5,7], intervals:[0,5,7,10,2], preference:.65},
  {quality:'major', core:[0,4,7], intervals:[0,4,7,11], preference:0},
  {quality:'minor', core:[0,3,7], intervals:[0,3,7,10], preference:0},
  {quality:'major', core:[0,4,7], intervals:[0,4,7,10], preference:.25},
  {quality:'major', core:[0,4,7], intervals:[0,4,7,2], preference:.2},
  {quality:'minor', core:[0,3,7], intervals:[0,3,7,2], preference:.2},
  {quality:'sus', core:[0,5,7], intervals:[0,5,7,2], preference:.75},
  {quality:'major', core:[0,4,7], intervals:[0,4,7], preference:0},
  {quality:'minor', core:[0,3,7], intervals:[0,3,7], preference:0},
  {quality:'sus', core:[0,5,7], intervals:[0,5,7], preference:.8},
  {quality:'sus', core:[0,2,7], intervals:[0,2,7], preference:.8},
  {quality:'diminished', core:[0,3,6], intervals:[0,3,6,10,2], preference:.6},
  {quality:'diminished', core:[0,3,6], intervals:[0,3,6,9], preference:.7},
  {quality:'augmented', core:[0,4,8], intervals:[0,4,8,11,2], preference:.6},
];
// Whole tone has no perfect fifths: use its own augmented foundations instead
// of treating every chord as a partially missing major/minor voicing.
const WHOLE_TONE_HARMONIES = [
  {quality:'augmented', core:[0,4,8], intervals:[0,4,8,2,10], preference:0},
  {quality:'augmented', core:[0,4,8], intervals:[0,4,8,2,6], preference:.15},
  {quality:'augmented', core:[0,4,8], intervals:[0,4,8,6,10], preference:.15},
];
const validNote = note => Number.isInteger(note) && note >= 21 && note <= 108;
const signature = notes => [...notes].sort((a,b)=>a-b).join(',');
const classSignature = notes => signature([...new Set(notes.map(pitchClass))]);
function mudCost(note, otherNotes) {
  return otherNotes.reduce((cost,other)=>{
    const gap=Math.abs(note-other),low=Math.min(note,other),high=Math.max(note,other);
    return cost + (high<48&&gap<7 ? (7-gap)*8 : low<48&&high<55&&gap<5 ? (5-gap)*3 : high<60&&gap<3 ? (3-gap)*3 : 0);
  },0);
}

export function chordNotes(leadNote, hit = {}, previousNotes = []) {
  if (!validNote(leadNote)) return [];
  const lead = [{note:leadNote,gain:1}];
  const maxVoices = Number.isFinite(hit.maxChordVoices) ? clamp(Math.floor(hit.maxChordVoices), 1, 5) : 5;
  const amount = Number.isFinite(hit.harmonyAmount) ? clamp(hit.harmonyAmount,0,1) : 0;
  const reason=String(hit.reason || 'Beat').toLowerCase();
  if (!amount || maxVoices === 1 || !['entry','beat','change','movement','traffic'].includes(reason)) return lead;
  const keys = [...new Set((hit.harmonyKeys || hit.keyList || [leadNote]).filter(validNote))].sort((a,b)=>a-b);
  if (!keys.includes(leadNote)) return lead;
  const leadClass = pitchClass(leadNote), available = new Set(keys.map(pitchClass));
  const register = clamp(Number.isFinite(hit.chordRegister) ? hit.chordRegister : 48, keys[0], keys.at(-1));
  const previous = [...new Set(previousNotes.map(value => typeof value === 'number' ? value : value?.note).filter(note=>validNote(note)&&keys.includes(note)))];
  const motion=Number.isFinite(hit.chordMotion) ? clamp(hit.chordMotion,0,1) : .85;
  const index=Number.isInteger(hit.chordIndex) ? Math.max(0,hit.chordIndex) : 0;
  // Evenly spread change/hold choices are deterministic and independent of the
  // sensor update rate. At .85 most chord hits change; zero preserves a voicing.
  const change=motion>0&&((index*.61803398875+.13)%1)<motion;
  const oldSignature=signature(previous),oldClasses=classSignature(previous);
  const scaleQuality = SCALE_CATALOG[hit.scale]?.quality || null;
  const harmonies = hit.scale === 'whole_tone' ? WHOLE_TONE_HARMONIES : HARMONIES;
  // Fullness controls extensions, not a quiet backing layer: any enabled far
  // hit is already a balanced chord, with more voices deeper in the far zone.
  const companions = Math.min(maxVoices - 1, 2 + (amount >= .25 ? 1 : 0) + (amount >= .6 ? 1 : 0));
  const voice = (classes,variant) => {
    const ordered=classes.slice(variant%classes.length).concat(classes.slice(0,variant%classes.length));
    const notes=[];
    for(const [slot,pc] of ordered.entries()) {
      const all=keys.filter(note=>pitchClass(note)===pc);
      const nearby=all.filter(note=>note>=register-8&&note<=register+24);
      const choices=nearby.length ? nearby : all;
      const target=register-4+slot*7+([0,0,3,-3,7,-7,12,-12][variant] || 0);
      const oldVoice=previous.filter(note=>pitchClass(note)===pc);
      const cost=note=>Math.abs(note-target)*.45+mudCost(note,[leadNote,...notes])+
        (oldVoice.length ? Math.min(...oldVoice.map(old=>Math.abs(note-old)))*.25*(1-motion*.5) : 0);
      notes.push(choices.reduce((best,note)=>cost(note)<cost(best) ? note : best));
    }
    return notes.sort((a,b)=>a-b);
  };
  const candidates = new Map();
  const root = leadClass;
  for (const harmony of harmonies) {
    const classes = harmony.intervals.map(interval=>(root+interval)%12);
    if (!classes.includes(leadClass)) continue;
    // Extensions need a consonant foundation. A narrow C/C-sharp range must
    // not become a harsh dyad merely because both fit a partial seventh chord.
    if(harmony.core.filter(interval=>available.has((root+interval)%12)).length<2)continue;
    const others = classes.filter(pc=>pc!==leadClass && available.has(pc)).slice(0, companions);
    if (!others.length) continue;
    const options=Array.from({length:8},(_,variant)=>voice(others,variant));
    if(previous.includes(leadNote)&&previous.length===others.length+1&&previous.every(note=>classes.includes(pitchClass(note))))
      options.push(previous.filter(note=>note!==leadNote).sort((a,b)=>a-b));
    for(const notes of options) {
      const all=[leadNote,...notes],same=signature(all)===oldSignature,sameClasses=classSignature(all)===oldClasses;
      const movement=previous.length ? notes.reduce((sum,note)=>sum+Math.min(...previous.map(old=>Math.abs(note-old))),0)/notes.length : 0;
      const missing=classes.filter(pc=>!available.has(pc)).length;
      const mud=notes.reduce((sum,note,i)=>sum+mudCost(note,[leadNote,...notes.slice(0,i)]),0);
      const missingCore=harmony.core.filter(interval=>!available.has((root+interval)%12)).length;
      const score=(companions-notes.length)*1.3+missing*.65+missingCore*3+harmony.preference+
        (scaleQuality&&harmony.quality!==scaleQuality ? .2 : 0)+
        movement*.045*(1-motion*.5)+mud+
        (change ? (same ? 20*motion : 0)+(sameClasses ? 2*motion : 0) : (same ? -12 : 0));
      const id=signature(all),existing=candidates.get(id);
      if(!existing||score<existing.score)candidates.set(id,{notes,score});
    }
  }
  const availableChords=[...candidates.values()];
  const minimumCompanions=Math.min(2,Math.max(0,...availableChords.map(chord=>chord.notes.length)));
  const ranked=availableChords.filter(chord=>chord.notes.length>=minimumCompanions).sort((a,b)=>a.score-b.score);
  let best=ranked[0];
  if (!best) return lead;
  if(change&&previous.length) {
    // Walk through several comparably gentle harmonies, rather than toggling
    // the same two winners. The band retains the register, scale and movement
    // costs above; it never admits arbitrary pitches to obtain variation.
    const choices=ranked.filter(candidate=>candidate.score<=best.score+motion*2).slice(0,12);
    best=choices[Math.floor(((index*.38196601125)%1)*choices.length)];
  }
  // Equal voice strength makes this one chord attack. Chord level controls the
  // whole chord; RMS normalization bounds energy independently of voice count.
  const level = Number.isFinite(hit.chordLevel) ? clamp(hit.chordLevel,.5,1.5) : 1.25;
  const gain = Math.min(1, level / Math.sqrt(1 + best.notes.length));
  return [leadNote,...best.notes].map(note=>({note,gain}));
}
