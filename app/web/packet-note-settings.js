import {SCALE_NOTES} from './piano-scales.js';
export const PACKET_VOICES=['piano','direct','synth','bows'];
export const PACKET_KEY='airfield-packet-notes-v1';
export const LIMITS={field_steps:[0,3,1],buffer_ms:[300,750,10],repeat_ms:[0,2000,10],resonance:[.1,2,.05],drive:[.25,3,.05],filter_size:[0,2,.05],body:[0,1,.01],friction:[0,1,.01],feedback:[0,.75,.01],up_length:[.25,3,.05],down_length:[.25,3,.05],polyphony:[1,16,1],group_ms:[0,250,1],max_hz:[.5,20,.5],reference_up:[64,1048576,64],reference_down:[64,1048576,64],minimum:[1,65536,1],curve:[.2,3,.05],root:[0,11,1],base:[24,84,1],distance_span:[0,24,1],velocity:[.05,1,.01],dynamics:[0,1,.01],up_gain:[0,1.5,.05],down_gain:[0,1.5,.05],gate:[.04,.6,.01],length_size:[0,1,.05],attack:[.008,.45,.001],release:[.12,3,.01],glide:[0,.2,.005],echo:[0,.8,.01],brightness:[0,1,.01],pressure:[0,1,.01],volume:[0,1,.01],phrase_gap:[.1,3,.05]};
export function defaults(id){return {field_steps:1,buffer_ms:650,repeat_ms:['piano','synth'].includes(id)?350:0,resonance:1,drive:1,filter_size:.6,body:.6,friction:.35,feedback:.35,voice_min:id==='bows'?48:24,voice_max:id==='bows'?96:id==='synth'?100:108,enabled:false,group_ms:id==='synth'?80:50,max_hz:id==='synth'?2:id==='bows'?3.5:8,reference_up:id==='piano'?2048:4096,reference_down:id==='piano'?8192:32768,minimum:1,curve:1,scaling:'log',size_metric:'total',direction:'both',anchor:'distance',root:0,scale:'minor_pentatonic',base:id==='direct'?36:id==='synth'?60:id==='bows'?60:48,distance_span:12,up_map:id==='piano'?[-5,-4,-2,0,1,3,5]:id==='synth'?[-1,0,0,0,1]:[0,1,2,3,4],down_map:id==='piano'?[0,1,3,5,6,8,10]:id==='synth'?[-1,0,0,0,1]:[0,1,2,3,4],velocity:.65,dynamics:id==='piano'?.65:.5,up_gain:1,down_gain:.85,up_length:.8,down_length:1.2,polyphony:id==='piano'?10:8,gate:id==='bows'?.35:id==='piano'?.18:.14,length_size:.35,attack:id==='bows'?.055:.008,release:['piano','bows'].includes(id)?.85:.8,glide:.025,echo:id==='piano'?.12:.18,brightness:.52,pressure:.55,volume:.7,phrase_gap:.6,articulation:'separate'};}
export function clean(id,value={}){const d=defaults(id),p={...d};if(!value||typeof value!=='object')return p;p.enabled=value.enabled===true;
 for(const [k,[lo,hi,step]] of Object.entries(LIMITS))if(Number.isFinite(value[k]))p[k]=Math.max(lo,Math.min(hi,step===1?Math.round(value[k]):value[k]));
 for(const [k,choices] of Object.entries({scaling:['log','linear'],size_metric:['total','mean','largest'],direction:['both','up','down'],anchor:['fixed','distance','phrase'],articulation:['separate','connected']}))if(choices.includes(value[k]))p[k]=value[k];
 if(SCALE_NOTES[value.scale])p.scale=value.scale;
 for(const k of ['up_map','down_map'])if(Array.isArray(value[k])&&value[k].length>=2&&value[k].length<=12&&value[k].every(n=>Number.isInteger(n)&&n>=-12&&n<=24))p[k]=[...value[k]];
 return p;
}
let saved={};try{saved=JSON.parse(globalThis.localStorage?.getItem(PACKET_KEY)||'{}');}catch{}
const values=Object.fromEntries(PACKET_VOICES.map(id=>[id,clean(id,saved?.[id])])),listeners=new Set();
export const packetSettings=id=>values[id]||defaults(id);
export function savePacketSettings(id,patch){if(!PACKET_VOICES.includes(id))throw Error('Unknown packet instrument');const next=clean(id,{...values[id],...patch});const all={...values,[id]:next};globalThis.localStorage?.setItem(PACKET_KEY,JSON.stringify(all));values[id]=next;for(const fn of listeners)fn(id,next);return next;}
export const subscribePacketSettings=fn=>{listeners.add(fn);return ()=>listeners.delete(fn);};
export const packetMonitor=new Map();

// Explicit comparison preset: byte bands still select every pitch. Existing
// experiments are not migrated or overwritten when this module loads.
export function widePianoSettings(current=packetSettings('piano')){
 const scale=SCALE_NOTES[current.scale]||SCALE_NOTES.minor_pentatonic,octave=scale.length;
 const degree=semitones=>scale.reduce((best,n,i)=>Math.abs(n-semitones)<Math.abs(scale[best]-semitones)?i:best,0);
 const third=degree(3),fifth=degree(7);
 return clean('piano',{...current,enabled:true,base:48,buffer_ms:650,repeat_ms:350,group_ms:50,max_hz:8,
  reference_up:2048,reference_down:8192,minimum:1,curve:1,scaling:'log',size_metric:'total',
  up_map:[-octave,third-octave,fifth-octave,0,third,fifth,octave],
  down_map:[0,third,fifth,octave,octave+third,octave+fifth,octave*2],
  gate:.18,release:.85,echo:.12,dynamics:.65,polyphony:10});
}

// A gentler foreground; the original field supplies register, key and sound.
export function gentleFieldSettings(current=packetSettings('synth')){
 return clean('synth',{...current,enabled:true,anchor:'distance',field_steps:1,group_ms:80,max_hz:2,repeat_ms:350,buffer_ms:650,up_map:[-1,0,0,0,1],down_map:[-1,0,0,0,1]});
}
