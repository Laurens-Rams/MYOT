import {normalizeNumberLook} from './number-look.js';

export const PIANO_LOOK_KEY='airfield.piano-look.v1';
export const DEFAULT_PIANO_LOOK=Object.freeze({matchNumbers:true,grains:null,color:'#0082fc',fade:1.6,height:1,bubbleSize:1,
  regularLight:1,accentLight:1.4,strikeResponse:.7,fastClarity:.75});
const grainKeys=['inside','contour','border','motion'];
export function normalizePianoLook(value={}) {
  const result={...DEFAULT_PIANO_LOOK};
  if(!value||typeof value!=='object')return result;
  if(typeof value.matchNumbers==='boolean')result.matchNumbers=value.matchNumbers;
  if(value.grains&&typeof value.grains==='object'){
    const look=normalizeNumberLook(value.grains);
    result.grains=Object.fromEntries(grainKeys.map(key=>[key,look[key]]));
  }
  if(typeof value.color==='string'&&/^#[\da-f]{6}$/i.test(value.color))result.color=value.color.toLowerCase();
  for(const [key,min,max]of [['fade',.3,4],['height',.5,1.75],['bubbleSize',0,2],['regularLight',0,2],['accentLight',0,2],['strikeResponse',0,1],['fastClarity',0,1]])
    if(Number.isFinite(value[key]))result[key]=Math.max(min,Math.min(max,value[key]));
  return result;
}
export function pianoStrikeLight(note,settings={}) {
  const movement=['change','travel'].includes(String(note.reason).toLowerCase());
  const level=settings[movement?'accentLight':'regularLight']??DEFAULT_PIANO_LOOK[movement?'accentLight':'regularLight'];
  const response=settings.strikeResponse??DEFAULT_PIANO_LOOK.strikeResponse;
  const velocity=Number.isFinite(note.velocity)?Math.max(0,Math.min(1,note.velocity)):.5;
  const accent=Number.isFinite(note.accent)?Math.max(0,Math.min(1,note.accent)):0;
  // Match the sound's velocity/accent gain, with 0.5 as the reference strike.
  const strength=Math.min(1.5,velocity/.5*(1+.15*accent));
  return level*(1-response+response*strength);
}
export function pianoGrainLook(piano,numbers) {
  return normalizeNumberLook({...numbers,...(!piano.matchNumbers&&piano.grains?piano.grains:{})});
}
export function setPianoMatching(piano,numbers,matchNumbers) {
  const grains=piano.grains||Object.fromEntries(grainKeys.map(key=>[key,numbers[key]]));
  return normalizePianoLook({...piano,grains,matchNumbers});
}
export function pianoColorRGB(color) {
  return [1,3,5].map(start=>parseInt(color.slice(start,start+2),16)/255);
}
export function loadPianoLook() {
  try{return normalizePianoLook(JSON.parse(localStorage.getItem(PIANO_LOOK_KEY)));}
  catch{return normalizePianoLook();}
}
