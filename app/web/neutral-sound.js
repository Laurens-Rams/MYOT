import {PROFILE_REGISTRY} from './instrument-effect-profiles.js';
export const NEUTRAL_EFFECT_PROFILES=Object.keys(PROFILE_REGISTRY);
const effectSources=['manual','speed','speed_reverse','left','right','front','back'];
export const NEUTRAL_KEY='airfield-neutral-sound-v1';
export const NEUTRAL_DEFAULTS={mode:'drone',character:'light',kinetic:true,kineticLevel:.42,packetLevel:.8,grainAmount:.55,packetResponse:.35,glassAccentLevel:.8,volume:.3,drone:.78,acid:.55,tone:.22,pitchSpan:3,brightness:.5,drift:.45,space:.6,effectProfile:'direct',effectAmount:0,effectSource:'manual',effectThreshold:.2,effectAttack:.08,effectDecay:.35,glitchAmount:0,glitchSource:'speed',glitchThreshold:.2,glitchAttack:.05,glitchDecay:.25};
export const NEUTRAL_PRESETS={
 'Airy balance':{...NEUTRAL_DEFAULTS},
 'Deep drift':{...NEUTRAL_DEFAULTS,character:'deep',drone:.9,acid:.32,tone:.3,pitchSpan:2,brightness:.27,drift:.7,space:.75},
 'Charged air':{...NEUTRAL_DEFAULTS,drone:.65,acid:.7,tone:.18,pitchSpan:3,brightness:.68,drift:.55,space:.48},
};
export const unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
export function neutralSettings(values={}){
 const p={...NEUTRAL_DEFAULTS};
 for(const key of Object.keys(p))if(typeof p[key]==='number'&&Number.isFinite(values[key]))p[key]=Math.max(0,Math.min(key==='pitchSpan'?7:/Attack|Decay/.test(key)?8:1,values[key]));
 for(const [key,choices] of Object.entries({effectProfile:NEUTRAL_EFFECT_PROFILES,effectSource:effectSources,glitchSource:effectSources}))if(choices.includes(values[key]))p[key]=values[key];
 p.mode=values.mode==='tone'?'tone':'drone';p.character=values.character==='deep'?'deep':'light';p.kinetic=values.kinetic!==false;return p;
}
export function loadNeutralSettings(){try{return neutralSettings(JSON.parse(localStorage.getItem(NEUTRAL_KEY))||{});}catch{return neutralSettings();}}
export function saveNeutralSettings(values){const p=neutralSettings({...loadNeutralSettings(),...values});localStorage.setItem(NEUTRAL_KEY,JSON.stringify(p));return p;}
