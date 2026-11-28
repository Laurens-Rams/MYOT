import {musicPermission} from './signal-bridge.js';
import {simulatedTracks} from './movement-simulation.js';

const clamp=value=>Math.max(0,Math.min(1,value));
export const distanceDrums=params=>params?.movement_mode==='distance';

// Selecting Funk in Distance is an approach experiment. Leave the first 10%
// techno, then travel through the existing continuous genre blend to full
// funk in the middle (50%). The message palette enters only at 60–100%.
// Other saved style choices retain the original distance-led techno mapping.
export const distanceDrumStyle=(style,near)=>style==='funk'?.5*(1-clamp(((Number.isFinite(near)?near:0)-.1)/.4)):.5;
export const distanceDrumStyleOptions=style=>({techno:'Techno throughout',funk:'Techno → funk',...(['movement','jazz'].includes(style)?{[style]:'Techno throughout (original)'}:{})});

// One musical position drives level, groove and sound together. Approaching
// takes effect on the next frame; retreat traverses the full range in the
// selected seconds. A first reading starts in place, never from an old phone.
export class DrumDistanceTravel {
 constructor(){this.value=null;}
 update(target,dt,release=0){
  if(!Number.isFinite(target))return this.value;
  target=clamp(target);release=Number.isFinite(release)?Math.max(0,Math.min(6,release)):0;
  if(this.value===null||target>=this.value||release===0)this.value=target;
  else this.value=Math.max(target,this.value-Math.max(0,Math.min(.1,dt||0))/release);
  return this.value;
 }
}

// Keep the far rhythm intact and lift its presence by about 1.4 dB. The lift
// tapers to zero at halfway; the stronger close rhythm remains unchanged.
export function distanceDrumEnergy(near){
 const x=clamp((near-.1)/.9),rise=x*x*(3-2*x);
 return {ornaments:1+.3*rise,velocity:1+.12*rise,gain:1+.18*(1-clamp(near/.5))};
}

// Proximity has its own qualified input. Missing antenna movement must not
// prevent a stationary, freshly received phone from playing distance drums.
export function drumDistanceFrame(state,track,instrument,now,receivedAt,motion=null){
 const {row,device,hard}=musicPermission(state,track,instrument,motion?.id);
 if(!row||!device)return null;
 const simulation=simulatedTracks(state,instrument).has(track);
 const fresh=!hard&&!state.connection_lost&&now-receivedAt<.75&&
  (simulation||state.source?.state!=='error')&&device.admitted&&device.wifi?.associated!==false&&row.fresh&&Number.isFinite(row.closeness);
 return {track,id:device.id,identity:`${device.id}|${row.generation??''}|distance`,
  connected:!!device.admitted,fresh,rateFresh:false,deadline:(receivedAt+.75)*1000,
  at:receivedAt,closeness:Number.isFinite(row.closeness)?clamp(row.closeness):null,
  balance:motion?.id===device.id&&motion?.fresh&&motion?.connected&&now*1000<motion.deadline&&Number.isFinite(motion.balance)?clamp(motion.balance):null,controlRate:null,controlLevel:null,guarded:false,simulation,
  networkBurst:fresh&&Number.isFinite(row.network_burst)?clamp(row.network_burst):0};
}

// Distance selects a stage, rather than accumulating gestures. Three percent
// hysteresis keeps a phone near a boundary from repeatedly changing levels.
// Every admitted endpoint is audible; departure is handled by the input gate.
export class DistanceDrumLevel {
 constructor(instrument='drums'){
  this.instrument=instrument;this.maximum=instrument==='beat'?4:6;
  this.level=1;this.active=true;this.initialized=false;this.lastTrigger=-Infinity;
  this.progress=0;this.required=0;this.window=0;this.sustained=0;
 }
 get musicalLevel(){return this.instrument==='beat'?[0,1,2,4,6][this.level]:this.level;}
 update(frame){
  if(!frame?.fresh||!Number.isFinite(frame.closeness))return false;
  const near=clamp(frame.closeness),steps=this.maximum-1;
  if(!this.initialized){this.level=1+Math.round(near*steps);this.initialized=true;}
  else{
   while(this.level<this.maximum&&near>(this.level-.5)/steps+.03)this.level++;
   while(this.level>1&&near<(this.level-1.5)/steps-.03)this.level--;
  }
  this.progress=near;return false;
 }
}
