// Only optional voice colour. These keys never participate in drum scheduling.
export const VOICE_EFFECT_DEFAULTS={
 intro_fx_grain:0,intro_fx_glitch:0,intro_fx_warmth:0,intro_fx_echo:0,
 intro_fx_grain_ms:65,intro_fx_slice:.25,
};
export const VOICE_EFFECT_PRESETS={
 off:{...VOICE_EFFECT_DEFAULTS},
 soft:{...VOICE_EFFECT_DEFAULTS,intro_fx_grain:.35,intro_fx_echo:.12,intro_fx_warmth:.15},
 digital:{...VOICE_EFFECT_DEFAULTS,intro_fx_grain:.15,intro_fx_glitch:.7,intro_fx_grain_ms:35,intro_fx_slice:.25},
 warm:{...VOICE_EFFECT_DEFAULTS,intro_fx_warmth:.65,intro_fx_echo:.4},
};
export function voiceEffects(values={}){
 return Object.fromEntries(Object.entries(VOICE_EFFECT_DEFAULTS).map(([key,fallback])=>{
  let value=Number.isFinite(values[key])?values[key]:fallback;
  if(key==='intro_fx_slice')value=[.125,.25,.5].includes(value)?value:fallback;
  else value=Math.max(key==='intro_fx_grain_ms'?20:0,Math.min(key==='intro_fx_grain_ms'?120:1,value));
  return [key,value];
 }));
}
