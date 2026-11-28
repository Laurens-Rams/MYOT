// Each app on each phone has its own allowance, independent of track.
// A receiver recovery is not a new Wi-Fi connection. Persist starts across reloads.
// v1 pooled all apps; those starts cannot be attributed to individual apps.
export const VOICE_USAGE_KEY='airfield-app-voice-usage-v2';
export const VOICE_WINDOW_MS=20000;
// Older adjustable counts migrate to the fixed one-play allowance.
export function voiceLimitSettings(v={}){return {voiceFrequency:['always','connection'].includes(v.voiceFrequency)?v.voiceFrequency:'window',voicePerWindow:1};}
export function voiceConnection(state,device){return device?.id?{phone:JSON.stringify([state.graph?.session,device.id]),connection:String(device.wifi?.association_epoch??0)}:null;}
export class AppVoiceLimits {
 constructor({now=()=>Date.now(),storage=globalThis.localStorage}={}){
  Object.assign(this,{now,storage});this.records=new Map();this.pending=new Set();
  try{for(const [key,r] of JSON.parse(storage?.getItem(VOICE_USAGE_KEY)||'[]'))if(typeof key==='string'&&typeof r.connection==='string'&&Array.isArray(r.times))this.records.set(key,{...r,played:Math.max(0,Number(r.played)||0)});}catch{}
 }
 key(row){return JSON.stringify([row.phone,row.app]);}
 record(row){
  const key=this.key(row);
  let r=this.records.get(key);
  if(!r){r={connection:row.connection,played:0,times:[]};this.records.set(key,r);}
  if(r.connection!==row.connection){r.connection=row.connection;r.played=0;}
  const now=this.now();r.times=r.times.filter(t=>Number.isFinite(t)&&t>now-VOICE_WINDOW_MS&&t<=now);r.seen=now;
  return r;
 }
 reserve(row,settings){
  const key=this.key(row),r=this.record(row),p=voiceLimitSettings(settings),pending=[...this.pending].filter(t=>t.key===key);
  if(p.voiceFrequency==='connection'&&(r.played||pending.some(t=>t.connection===row.connection)))return {reason:'This app voice already played for this phone connection.'};
  if(p.voiceFrequency==='window'&&r.times.length+pending.length>=p.voicePerWindow)return {reason:`Voice limit reached · 1 per 20 seconds for ${row.app} on this phone.`};
  const token={key,phone:row.phone,app:row.app,connection:row.connection};this.pending.add(token);return {token};
 }
 commit(token){
  if(!this.pending.delete(token))return;
  const r=this.records.get(token.key);if(!r||r.connection!==token.connection)return;
  r.played++;r.times.push(this.now());r.seen=this.now();
  const rows=[...this.records].sort((a,b)=>(b[1].seen||0)-(a[1].seen||0)).slice(0,100);this.records=new Map(rows);
  try{this.storage?.setItem(VOICE_USAGE_KEY,JSON.stringify(rows));}catch{}
 }
 release(token){this.pending.delete(token);}
}
