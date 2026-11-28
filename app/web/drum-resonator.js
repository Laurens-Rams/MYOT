import {SCALE_CATALOG} from './piano-scales.js';
import {musicFor} from './harmonic-structure.js';

export const RESONATOR_INSTRUMENTS=['drums','beat'];
export const RESONATOR_MOTION_DEFAULTS=Object.freeze({threshold:.6,attack:1.2,decay:4});
const bounded=(value,fallback,min,max)=>Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;
// Accumulate deliberate movement; every pause fades from its current level.
// Renewed shaking continues that level instead of restarting the attack.
export class ResonatorEnvelope {
 constructor(){this.level=0;this.at=null;this.fadeAt=null;this.fadeFrom=0;}
 update(input,settings,now){
  const threshold=bounded(settings.threshold,RESONATOR_MOTION_DEFAULTS.threshold,0,.95);
  const attack=bounded(settings.attack,RESONATOR_MOTION_DEFAULTS.attack,.05,8);
  const decay=bounded(settings.decay,RESONATOR_MOTION_DEFAULTS.decay,.2,15);
  if(this.at===null){this.at=now;return 0;}
  const elapsed=Math.max(0,(now-this.at)/1000);
  const strength=Number.isFinite(input)?Math.max(0,Math.min(1,(input-threshold)/(1-threshold))):0;
  // A suspended timer cannot turn one resumed reading into a long shake.
  if(strength>0&&elapsed<=.5){
   this.level=Math.min(1,this.level+Math.min(.25,elapsed)*strength/attack);
   this.fadeAt=null;
  }else{
   if(this.fadeAt===null){this.fadeAt=this.at;this.fadeFrom=this.level;}
   this.level=this.fadeFrom*Math.max(0,1-(now-this.fadeAt)/(decay*1000));
  }
  this.at=now;
  return this.level;
 }
}
export function resonatorSetting(state,track,previews={}){
 const graph=state?.graph?.graph,instrument=graph?.studio?.assignments?.[track-1];
 const node=graph?.nodes?.find(n=>n.id===instrument),p={...node?.params,...previews[instrument]};
 const amount=Number.isFinite(p.resonator_amount)?Math.max(0,Math.min(1,p.resonator_amount)):0;
 return {track,enabled:RESONATOR_INSTRUMENTS.includes(instrument)&&node?.params.enabled!==false&&p.resonator_enabled===true&&(amount>0||p.resonator_min_amount>0),amount,minimum:bounded(p.resonator_min_amount,0,0,1),source:['speed','front','back'].includes(p.resonator_source)?p.resonator_source:'manual',
  threshold:bounded(p.resonator_threshold,RESONATOR_MOTION_DEFAULTS.threshold,0,.95),attack:bounded(p.resonator_attack_s,RESONATOR_MOTION_DEFAULTS.attack,.05,8),decay:bounded(p.resonator_decay_s,RESONATOR_MOTION_DEFAULTS.decay,.2,15)};
}
export function resonatorChord(state,track){
 const music=musicFor(state,track),quality=SCALE_CATALOG[music.scale]?.quality;
 const root=36+(Number.isInteger(music.root)&&music.root>=0&&music.root<=11?music.root:0);
 // A low held triad supplies pitch only. Incoming drum audio excites the effect.
 return [root,root+(['minor','diminished'].includes(quality)?3:4),root+(quality==='diminished'?6:quality==='augmented'?8:7)];
}
export function resonatorHarmonies(state,tracks,readSetting){
 return [...tracks].sort((a,b)=>a-b).filter(track=>readSetting(track)?.enabled).map(track=>({track,notes:resonatorChord(state,track)}));
}
