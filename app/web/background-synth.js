import {fieldVoicing,fieldUpperNotes} from './synth-field-gesture.js';
import {musicFor} from './harmonic-structure.js';
import {spotifySynthBed} from './spotify-synth.js';
export const BACKGROUND_KEY='airfield-background-synth-v1';
export const BACKGROUND_DEFAULTS=Object.freeze({enabled:true,volume:.8,duck:true});
export function backgroundSettings(value={}){return {enabled:value.enabled!==false,volume:Number.isFinite(value.volume)?Math.max(0,Math.min(1.5,value.volume)):.8,duck:value.duck!==false};}
export function loadBackgroundSettings(){try{return backgroundSettings(JSON.parse(localStorage.getItem(BACKGROUND_KEY)||'{}'));}catch{return backgroundSettings();}}
export function saveBackgroundSettings(patch){const p=backgroundSettings({...loadBackgroundSettings(),...patch});localStorage.setItem(BACKGROUND_KEY,JSON.stringify(p));return p;}
export function joinedPhones(state){
 // Membership, not packet density, controls the dip. Muting a phone does not
 // make its visitor leave; simulation and remembered/disassociated rows do.
 return (state?.devices||[]).filter(d=>d.admitted&&!d.simulation&&(state.wifi?.phones||[]).some(p=>p.id===d.id&&p.associated)).length;
}
export function backgroundPlan(state,settings={},chord={},colour={}){
 const p=backgroundSettings(settings),saved=state?.graph?.graph?.nodes?.find(n=>n.id==='synth')?.params||{};
 // No per-phone override or invented traffic. Follow a sounding Synth chord
 // when supplied, otherwise hold the existing field's central voicing.
 const music=musicFor({studio:{shared:state?.graph?.graph?.studio?.shared}}),phones=joinedPhones(state);
 const tune=notes=>!chord.harmony?.tones?.length?notes:[...new Set(notes.map(n=>{
  const pool=Array.from({length:13},(_,i)=>n+i-6).filter(x=>x>=24&&x<=100&&chord.harmony.tones.includes(x%12));
  return pool.reduce((a,b)=>Math.abs(b-n)<Math.abs(a-n)?b:a,pool[0]??n);
 }))];
 const bedNotes=chord.bedNotes?.length?chord.bedNotes:tune(fieldVoicing(music,0,4)),bedUpperNotes=chord.bedNotes?.length?(chord.bedUpperNotes||[]):tune(fieldUpperNotes(music,0,4));
 const spotify=(state?.interaction?.routes||[]).some(r=>{
  const assigned=state?.graph?.graph?.studio?.assignments?.[r.track-1],device=state.devices?.find(d=>d.track===r.track-1&&d.admitted&&!d.muted);
  return r.valid&&r.label==='spotify'&&(assigned==='synth'||assigned==='auto'&&r.instrument==='synth')&&device&&state.wifi?.phones?.some(p=>p.id===device.id&&p.associated);
 });
 return {phones,gain:p.enabled?p.volume*(saved.volume??.65)*.8*.825*(p.duck&&phones?10**(-3/20):1)*(spotify?.8:1):0,
  message:{...saved,...colour,voice:'synth',voice_mode:'field',morph:.5,bpm:music.bpm,bedNotes,bedUpperNotes,
   ...(spotify?spotifySynthBed(saved):{}),
   activityMode:true,callFilter:0,packetMode:false,packetForeground:false,fieldActivity:false,manualBedAmount:0,detailAmount:0,
   trigger:false,onset:false,ringing:false,burst_level:0,dub_burst_level:0,leaseMs:1000}};
}
