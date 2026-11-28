// Pitch classes above the root, in semitones. Definitions checked against
// Tonal's scale-type data; listening descriptions are audition suggestions.
export const SCALE_CATALOG = {
  minor_pentatonic: {label:'Minor pentatonic', notes:[0,3,5,7,10], quality:'minor', help:'Five notes with open gaps; a spacious minor starting point.'},
  major_pentatonic: {label:'Major pentatonic', notes:[0,2,4,7,9], quality:'major', help:'Five notes with open gaps; try for a lighter, simple melody.'},
  minor: {label:'Natural minor', notes:[0,2,3,5,7,8,10], quality:'minor', help:'A familiar minor palette, with more melodic detail than pentatonic.'},
  major: {label:'Major', notes:[0,2,4,5,7,9,11], quality:'major', help:'A familiar, settled major palette.'},
  dorian: {label:'Dorian', notes:[0,2,3,5,7,9,10], quality:'minor', help:'Minor with a raised sixth. Try for warm, reflective phrases with a little light.'},
  lydian: {label:'Lydian', notes:[0,2,4,6,7,9,11], quality:'major', help:'Major with a raised fourth. Try for a floating, luminous or mystical colour.'},
  locrian: {label:'Locrian · fifths down', notes:[0,1,3,5,6,8,10], quality:'diminished', help:'Six perfect fifths down from your chosen root, gathered into one octave. The dark counterpart to Lydian; keeps the same root, with a lowered second and fifth.'},
  phrygian: {label:'Phrygian', notes:[0,1,3,5,7,8,10], quality:'minor', help:'Minor with a lowered second. Try for darker, close-note tension.'},
  harmonic_minor: {label:'Harmonic minor', notes:[0,2,3,5,7,8,11], quality:'minor', help:'Minor with a raised seventh. Try for dramatic phrases with a strong pull towards the root.'},
  whole_tone: {label:'Whole tone', notes:[0,2,4,6,8,10], quality:'augmented', help:'Six equally spaced notes. Try for a dreamlike, unsettled sound; far chords use augmented colours.'},
  hirajoshi: {label:'Hirajoshi', notes:[0,2,3,7,8], quality:'minor', help:'Five notes with close pairs and wide gaps. Try for sparse, enigmatic phrases.'},
  minor_blues: {label:'Minor blues', notes:[0,3,5,6,7,10], quality:'minor', help:'Minor pentatonic plus the flattened fifth: a blues colour with extra tension.'},
  major_blues: {label:'Major blues', notes:[0,2,3,4,7,9], quality:'major', help:'Major pentatonic plus the minor third: a brighter blues colour.'},
  free: {label:'All notes', notes:[0,1,2,3,4,5,6,7,8,9,10,11], quality:null, help:'All twelve pitch classes; the model has no scale restriction.'},
};
export const SCALE_NOTES = Object.fromEntries(Object.entries(SCALE_CATALOG).map(([id,scale])=>[id,scale.notes]));
export const SCALE_LABELS = Object.fromEntries(Object.entries(SCALE_CATALOG).map(([id,scale])=>[id,scale.label]));
export function scaleHelp(id) {
  return `${(SCALE_CATALOG[id] || SCALE_CATALOG.minor_pentatonic).help} Applies to all five melodies, Travel notes and chord voices.`;
}
