import {styleWeights} from './drum-style.js';
const unit=(v,d=0)=>Number.isFinite(v)?Math.max(0,Math.min(1,v)):d;
export const DRUM_SPACE_KEY='airfield-drum-space-v1';
export const DRUM_SPACE_EVENT='airfield-drum-space-change';
export function drumSpaceSettings(p={}){
 return {enabled:p.enabled===true,technoOnly:p.technoOnly===true,zone:Math.max(.05,Math.min(.4,Number.isFinite(p.zone)?p.zone:.15)),spectralDistance:p.spectralDistance===true,spectralNear:unit(p.spectralNear),spectralFar:unit(p.spectralFar)};
}
export function loadDrumSpace(storage=globalThis.localStorage){try{return drumSpaceSettings(JSON.parse(storage?.getItem(DRUM_SPACE_KEY)||'{}'));}catch{return drumSpaceSettings();}}
export function saveDrumSpace(change,storage=globalThis.localStorage){const p=drumSpaceSettings({...loadDrumSpace(storage),...change});storage?.setItem(DRUM_SPACE_KEY,JSON.stringify(p));globalThis.dispatchEvent?.(new CustomEvent(DRUM_SPACE_EVENT));return p;}
const smooth=x=>{x=unit(x);return x*x*(3-2*x);};
// A listening override is deliberately temporary and never saved as a mapping.
let kitListen=null;
export function auditionDrumKit(kit,track,now=performance.now()/1000){kitListen=['techno','funk','jazz'].includes(kit)?{kit,track,until:now+12}:null;}
export function drumKitAudition(track,now){return kitListen?.track===track&&now<kitListen.until?kitListen:null;}
export function closeGenreStyle(near,balance,zone=.15){
 if(!Number.isFinite(near)||!Number.isFinite(balance))return .5;
 // Reach the side kit within the entrance of the close zone, rather than
 // requiring perfect 100% proximity AND an extreme lateral reading.
 const depth=smooth((near-(1-zone))/(zone*.25)),side=balance<.35?-smooth((.35-balance)/.2):balance>.65?smooth((balance-.65)/.2):0;
 return .5+.5*side*depth;
}
// Keep kick/downbeats intact. Jazz leans toward a triplet swing; funk delays
// the off-sixteenths a little. Only packet percussion takes this displacement.
export function genrePacketHit(hit,style,timing){
 if(hit.foundation||!hit.traffic||!Number.isFinite(style)||Math.abs(style-.5)<.01)return hit;
 const sec=60/timing.bpm,beat=timing.beat+(hit.at-timing.now)/sec,step=Math.round(beat*4);
 const weight=Math.abs(style-.5)*2,jazz=style>.5;
 const offset=(step%2?sec*(jazz?1/12:.035):0)*weight;
 return {...hit,at:hit.at+offset,velocity:Math.max(1,Math.round(hit.velocity*(1-weight*.14*(step%4===0?0:1))))};
}
export function drumSpaceState(state,p=loadDrumSpace()){
 const graph=state?.graph?.graph;if(!graph||!p.spectralDistance)return state;
 return {...state,graph:{...state.graph,graph:{...graph,nodes:graph.nodes.map(n=>n.id!=='drums'?n:{...n,params:{...n.params,resonator_enabled:true,resonator_amount:p.spectralFar,resonator_min_amount:p.spectralNear,resonator_source:'front'}})}}};
}

// The deep Techno layer otherwise masks the soft side kits even when their
// main bank has changed. Keep only a modest body in Funk and none in Jazz.
export function genreDrumDepth(params,style){
 const w=styleWeights(style),weight=w.techno+w.funk*.16;
 return {...params,close_low_kick:(params.close_low_kick??.55)*weight,close_low_bass:(params.close_low_bass??.7)*weight};
}
