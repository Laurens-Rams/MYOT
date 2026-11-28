import {SCREEN_FILTERS,filterDefaults,normalizeScreenFilters} from './screen-filter-settings.js';

export const GRAIN_FINISH_KEY='airfield.grain-finish.v1';
export const GRAIN_STYLES={round:'Clean dots',soft:'Soft grains',pixel:'Pixels',diamond:'Diamonds'};
export const ORIGINAL_GRAIN_FINISH=Object.freeze({style:'pixel',size:1,contrast:0});
const cleanSettings={
  matrixRain:{cellSize:7,trailLength:8,glow:.3,threshold:.04,bgOpacity:1,speed:.45},
  ascii:{cellSize:6,spacing:.03},dithering:{size:1,levels:8,intensity:.3},
  halftone:{size:4,scale:1.15},dots:{size:3,scale:1.15},contour:{levels:12,width:.6},
  pixelSort:{length:16,intensity:.3,threshold:.1},blockify:{size:3},
  threshold:{levels:8,threshold:.4},edgeDetection:{width:1,threshold:.035},
  crosshatch:{size:3,layers:2,width:.1},waveLines:{count:120,amplitude:4,width:.15,speed:.35},
  noiseField:{amount:.003,speed:.2},voronoi:{size:8,width:.12},
  vhs:{distortion:.08,noise:.015,bleed:.04,scanlines:.08,tracking:0,speed:.3},
};
export function cleanFilterDefaults(id){
  const result={...filterDefaults(id),...cleanSettings[id]};
  if('colorMode' in result)result.colorMode='original';
  if('paper' in result)result.paper='#07080a';
  return result;
}
export function normalizeGrainFinish(value={}){
  const v=value&&typeof value==='object'?value:{};
  const defaults=Object.fromEntries(Object.keys(SCREEN_FILTERS).map(id=>[id,cleanFilterDefaults(id)]));
  const filterSettings=Object.fromEntries(Object.keys(SCREEN_FILTERS).map(id=>[id,{...defaults[id],...v.filterSettings?.[id]}]));
  return {style:Object.hasOwn(GRAIN_STYLES,v.style)?v.style:'round',
    size:Number.isFinite(v.size)?Math.max(.6,Math.min(1.6,v.size)):1,
    contrast:Number.isFinite(v.contrast)?Math.max(0,Math.min(1,v.contrast)):.2,
    ...normalizeScreenFilters({filterMix:.35,...v,filterSettings})};
}
export function loadGrainFinish(){
  try{return normalizeGrainFinish(JSON.parse(localStorage.getItem(GRAIN_FINISH_KEY)));}
  catch{return normalizeGrainFinish();}
}
// Contrast separates bright gathered grains from faint dust without clipping
// the highlights, changing density, or feeding anything back into motion.
export function grainLight(light,contrast=0){
  const l=Math.max(0,Math.min(1,light));
  return l*(1-contrast+contrast*l*(3-2*l));
}
