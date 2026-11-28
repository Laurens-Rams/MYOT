import registry from './instrument-effect-profiles.json' with {type:'json'};

// The same JSON drives Python graph validation, MIDI and native rack generation.
// The first profile for an instrument is its default; old selector values stay fixed.
export function parseRegistry(data){
 if(!data||data.version!==1||!Array.isArray(data.profiles)||!data.profiles.length)throw new Error('Invalid instrument effect registry.');
 const profiles=Object.create(null),instruments=Object.create(null),selectors=new Set();
 for(const entry of data.profiles){
  if(!entry||typeof entry!=='object'||['id','instrument'].some(key=>typeof entry[key]!=='string'||!/^[a-z][a-z0-9_]*$/.test(entry[key])))throw new Error('Invalid instrument effect identifier.');
  if(['label','instrument_label','recipe'].some(key=>typeof entry[key]!=='string'||!entry[key].trim()))throw new Error('Instrument effect labels and recipe are required.');
  if(!Number.isInteger(entry.selector)||entry.selector<0||entry.selector>127||selectors.has(entry.selector)||profiles[entry.id])throw new Error('Instrument effect IDs and MIDI selectors must be unique.');
  const peers=instruments[entry.instrument]??=[];
  if(peers.length&&profiles[peers[0]].instrument_label!==entry.instrument_label)throw new Error('Instrument effect labels must agree for one instrument.');
  profiles[entry.id]=Object.freeze({...entry});peers.push(entry.id);selectors.add(entry.selector);
 }
 for(const profiles of Object.values(instruments))Object.freeze(profiles);
 return {profiles:Object.freeze(profiles),instruments:Object.freeze(instruments)};
}
const parsed=parseRegistry(registry);
export const PROFILE_REGISTRY=parsed.profiles;
export const PROFILE_SELECTORS=Object.freeze(Object.fromEntries(Object.values(PROFILE_REGISTRY).map(p=>[p.id,p.selector])));
export const INSTRUMENT_PROFILES=parsed.instruments;
export const INSTRUMENT_LABELS=Object.freeze(Object.fromEntries(Object.entries(INSTRUMENT_PROFILES).map(([id,profiles])=>[id,PROFILE_REGISTRY[profiles[0]].instrument_label])));
export function profileLabel(id){const p=PROFILE_REGISTRY[id];return p?(p.label===p.instrument_label?p.label:`${p.instrument_label} · ${p.label}`):id;}
