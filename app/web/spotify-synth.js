import {spotifyInput} from './spotify-input.js';
import {spotifyTrafficReadings} from './spotify-activity-model.js';
import {trackDevice} from './track-reading.js';

const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
const KEY='airfield-spotify-synth-v1';
export const SPOTIFY_SYNTH_DEFAULTS=Object.freeze({background:.75,pace:1,foreground:1});
export function cleanSpotifySynth(p={}){
 return Object.fromEntries(Object.entries(SPOTIFY_SYNTH_DEFAULTS).map(([k,v])=>[k,Number.isFinite(p[k])?clamp(p[k],k==='pace'?.5:0,k==='background'?1.5:2):v]));
}
export function spotifySynthSettings(){try{return cleanSpotifySynth(JSON.parse(globalThis.localStorage?.getItem(KEY)||'{}'));}catch{return cleanSpotifySynth();}}
export function saveSpotifySynthSettings(p){const v=cleanSpotifySynth({...spotifySynthSettings(),...p});globalThis.localStorage?.setItem(KEY,JSON.stringify(v));return v;}

// These are inferred traffic actions, never claimed Play/Pause/Next identities.
// Match the existing Spotify opening window, receiver health and phone scope.
export function spotifySynthInput(state,track,now,receivedAt){
 const route=state?.interaction?.routes?.find(r=>r.track===track);
 if(route?.label!=='spotify')return {selected:false};
 const device=trackDevice(state,track),phone=state.wifi?.phones?.find(p=>p.id===device?.id);
 const data=phone?.phone_activity??device?.wifi?.phone_activity,since=route.spotify_groove_only_until_ms??-Infinity;
 const source=`spotify|${device?.id}|${data?.stream_id}|${since}`,age=now-receivedAt;
 const empty={selected:true,source,available:false,sample:null,actions:[]};
 if(!route.valid||state.source?.mode!=='wifi'||!state.running||state.output?.panic||state.connection_lost||
    !device?.admitted||device.muted||!(phone?.associated??device.wifi?.associated)||!data||
    !Number.isFinite(age)||age<0||age>.75||data.now_ms<since)return empty;
 const r=spotifyTrafficReadings({...data,now_ms:data.now_ms+age*1000},true);
 if(!r.spotify_strength.available)return empty;
 const canonical={...state,devices:state.devices.map(d=>d===device?{...d,wifi:{...d.wifi,phone_activity:data}}:d)};
 const actions=['scroll','browse','control'].flatMap(kind=>{
  const event=r[`spotify_${kind}`].event;
  return event&&event.start_ms>=since?[{...event,kind,at:receivedAt-(data.now_ms-event.emitted_ms)/1000}]:[];
 });
 return {...empty,available:true,sample:spotifyInput(canonical,track,now*1000,receivedAt*1000,since).sample,actions};
}

// No periodic modulation: the existing upper bed voices are brought forward.
// Temporary render parameters leave every other app's saved sound untouched.
export function spotifySynthBed(params={},settings=spotifySynthSettings()){
 return {activityMode:true,bedBreathing:false,callFilter:0,bedCoreWeight:.55,bedUpperWeight:.85,
  bed_level:(params.bed_level??.28)*settings.background,trigger:false,onset:false};
}

export class SpotifySynthGesture {
 constructor(){this.source=null;this.cursors={};this.packet=0;this.clear();}
 clear(){this.queue=[];this.lastScroll=-Infinity;this.build=0;this.nextScroll=-Infinity;this.lastBurst=-Infinity;this.accentUntil=-Infinity;this.step=0;}
 take(input,now,bed,settings=spotifySynthSettings()){
  if(this.source!==input.source){this.source=input.source;this.cursors={};this.packet=0;this.clear();}
  if(!input.available||!Number.isFinite(now)||now<(this.at??-Infinity)||now-(this.at??now)>.75){
   this.clear();this.at=now;return [];
  }
  const dt=clamp(now-(this.at??now),0,.1);this.at=now;
  const fresh=input.actions.filter(e=>e.id>(this.cursors[e.kind]??0));
  for(const e of fresh)this.cursors[e.kind]=e.id;
  // A control accent may overlay the continuing line; simultaneous browse
  // evidence is consumed, so polling cannot play a delayed duplicate phrase.
  const control=fresh.find(e=>e.kind==='control'),browse=fresh.find(e=>e.kind==='browse');
  if(fresh.some(e=>e.kind==='scroll')){
   if(now-this.lastScroll>3)this.build=0;
   if(now-this.lastScroll>1.15)this.nextScroll=now;
   this.lastScroll=now;
  }
  if(control){
   this.accentUntil=now+1.7;
   this.queue=this.queue.filter(h=>h.kind!=='control'&&h.kind!=='browse');
   this.queue.push(...[0,.26,.43,.64,.91,1.34].map((offset,i)=>({at:now+offset,kind:'control',
    modelOnly:true,modelVoices:i===0?3:i===5?2:1,button:[4,5,6,7,5,3][i],deltaTime:i?[.26,.17,.21,.27,.43][i-1]:.7,
    strength:i===0?.94:i===5?.86:.72,duration:i===0?.65:i===5?.7:.25,release:.5,spotifyVoice:'control'})));
  }else if(browse){
   this.queue=this.queue.filter(h=>h.kind!=='browse');
   this.queue.push(...[0,.28,.76].map((offset,i)=>({at:now+offset,kind:'browse',modelOnly:true,modelVoices:1,
    button:[3,1,2][i],deltaTime:i===2?.48:.28,strength:i===2?.7:.8,duration:.115,release:.15,spotifyVoice:'browse'})));
  }
  const scrolling=now-this.lastScroll<=1.15;
  if(scrolling){
   this.build=clamp(this.build+dt/7);
   const gap=1/((2.4+5.2*this.build)*settings.pace);
   if(now>=this.nextScroll){
    // One note per tick, never catch up a missed timer in a loud cluster.
    const path=[0,2,1,3,2,4,1,3];
    this.queue.push({at:now,kind:'scroll',fraction:path[this.step++%path.length]/4,
     strength:(now<this.accentUntil?.22:.37)+.1*this.build,duration:clamp(gap*1.15,.12,.44),release:.24,brightnessLift:.08});
    this.nextScroll=now+gap;
   }
  }else if(now-this.lastScroll>3)this.build=0;
  const packets=(input.sample?.events||[]).filter(e=>e.id>this.packet);
  for(const e of packets)this.packet=Math.max(this.packet,e.id);
  if(packets.length&&now-this.lastBurst>.18){
   this.lastBurst=now;
   if(!fresh.length&&!scrolling&&now>=this.accentUntil){
    const bytes=packets.reduce((n,e)=>n+e.up,0),size=clamp(Math.sqrt(bytes/24000));
    this.queue.push({at:now,kind:'burst',fraction:.2+.5*size,strength:.3+.25*size,duration:.15,release:.3,brightnessLift:.08});
   }
  }
  const due=this.queue.filter(h=>h.at<=now+.015&&h.at>=now-.15);this.queue=this.queue.filter(h=>h.at>now+.015).slice(-24);
  const core=bed.bedNotes||[],upper=bed.bedUpperNotes||[];
  const palette=[...new Set([...core.slice(1),...upper])].filter(Number.isInteger).sort((a,b)=>a-b);
  if(!palette.length)return [];
  return due.map(h=>{
   // Fold the mallet into one octave before lifting Control. Intermediate
   // distance voicings can span more than an octave; merely adding 12 to
   // both raw chords allowed their ranges to overlap again.
   const browseKeys=core.slice(0,3).map(n=>core[0]+12+((n-core[0])%12+12)%12);
   const keys=h.kind==='control'?[...browseKeys.map(n=>n+12),...core.slice(-1).map(n=>n+12)]:browseKeys;
   const keyList=[...new Set(keys)].filter(n=>n>=24&&n<=100).sort((a,b)=>a-b);
   return {...h,...(h.modelOnly?{keyList}:{note:palette[Math.round(h.fraction*(palette.length-1))]}),layer:`spotify-${h.kind}`,delay:Math.max(0,h.at-now),
    strength:clamp(h.strength*settings.foreground),burstBlend:bed.burstBlend??.5,resonantSize:.65};
  }).filter(h=>h.strength>0);
 }
}
