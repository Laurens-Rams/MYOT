import {instrumentOutput} from './audio-output.js';
const trackCurve=[[0,0],[16,.003613024],[32,.01824303],[48,.05893005],[64,.1219109],[98,.3202447],[112,.4760334],[127,.728]];
function trackGain(value){
 if(!Number.isFinite(value)||value<=0)return 0;
 for(let i=1;i<trackCurve.length;i++)if(value<=trackCurve[i][0]){
  const [a,x]=trackCurve[i-1],[b,y]=trackCurve[i],mix=(value-a)/(b-a);
  return x>0?x*(y/x)**mix:y*mix;
 }return .728;
}

// The exhibition's rhythm scheduler and prepared Maps layers remain unchanged.
// This small Web Audio kit replaces the residual native MIDI drum destination.
// Its synthesized base-kit timbre is deliberately recorded as a portability change.
export class BrowserDrums {
 constructor(router=instrumentOutput.scoped('drums')){this.router=router;this.voices=new Set();this.levels=new Map();this.owner=null;this.sequence=0;}
 async start(){
  if(!this.ctx){
   this.ctx=this.router.createContext();this.outputs=Array.from({length:5},(_,i)=>{
    const g=this.ctx.createGain();g.gain.value=.65;this.router.connectPhone(this.ctx,g,i+1);return g;
   });
   const pcm=new Float32Array(this.ctx.sampleRate);let seed=571;
   for(let i=0;i<pcm.length;i++){seed=(1664525*seed+1013904223)>>>0;pcm[i]=seed/2147483648-1;}
   this.noise=this.ctx.createBuffer(1,pcm.length,this.ctx.sampleRate);this.noise.copyToChannel(pcm,0);
  }
  await Promise.all([this.ctx.resume(),this.router.prepare(this.ctx)]);
 }
 clear(track,at=this.ctx?.currentTime){
  for(const v of [...this.voices])if(track===undefined||v.track===track){
   try{v.gain.gain.cancelScheduledValues(at);v.gain.gain.setTargetAtTime(0,at,.008);v.source.stop(at+.04);}catch{}
  }
 }
 stop(){this.clear();this.owner=null;clearInterval(this.watchdog);this.watchdog=null;}
 async request(body={}){
  const {action}=body;
  if(action==='start'){
   await this.start();this.clear();this.owner=body.owner;this.sequence=0;this.last=performance.now();
   clearInterval(this.watchdog);this.watchdog=setInterval(()=>{if(performance.now()-this.last>1600)this.clear();},300);
   return {state:'ready',engine:'browser',model:null};
  }
  if(action==='status')return {state:this.ctx?.state==='running'?'ready':'off',engine:'browser'};
  if(action==='stop'||action==='panic'){if(!body.owner||body.owner===this.owner)this.stop();return {state:'off'};}
  if(action==='audition')return {token:'browser',tracks:body.tracks||[]};
  if(action!=='batch')throw Error('This edition uses prepared browser drums. Live native generation is unavailable.');
  if(!this.owner||body.owner!==this.owner)throw Error('Drum session changed. Restart sound.');
  if(!Number.isInteger(body.sequence)||body.sequence<=this.sequence)return {accepted:0};
  this.sequence=body.sequence;this.last=performance.now();
  for(const t of body.clear||[])this.clear(t);
  if(!Array.isArray(body.events)||body.events.length>160)throw Error('Invalid drum batch.');
  for(const e of body.events){
   if(!Number.isInteger(e.track)||e.track<1||e.track>5||!Number.isFinite(e.delay)||e.delay<0||e.delay>.5)continue;
   const at=this.ctx.currentTime+e.delay;
   if(e.type==='release'){this.clear(e.track,at);continue;}
   if(e.type==='cc'){if(e.cc===7)this.levels.set(e.track,trackGain(e.value));continue;}
   if(['note','bass','tone','reference','intro','genre'].includes(e.type))this.hit(e,at);
  }
  return {accepted:body.events.length,engine:'browser'};
 }
 hit(e,at){
  if(!Number.isFinite(e.note)||!Number.isFinite(e.velocity)||e.velocity<=0)return;
  if(this.voices.size>=96){const old=this.voices.values().next().value;try{old.source.stop();}catch{}}
  const c=this.ctx,n=e.note,velocity=Math.min(1,e.velocity/127),gain=c.createGain();
  const melodic=['bass','tone','reference','intro'].includes(e.type);
  const kick=!melodic&&n===36,tom=!melodic&&[40,41,43,45,47,48,50].includes(n),hat=!melodic&&[37,42,44,46].includes(n);
  const length=melodic?Math.min(1.5,Math.max(.08,e.length||.25)):kick?.38:tom?.25:hat?(n===46?.32:.065):.16;
  let source;
  if(melodic||kick||tom){
   source=c.createOscillator();source.type=melodic?'triangle':'sine';
   const hz=melodic?440*2**((n-69)/12):kick?145:110*2**((n-40)/12);
   source.frequency.setValueAtTime(hz,at);if(!melodic)source.frequency.exponentialRampToValueAtTime(kick?45:hz*.55,at+length*.6);
   source.connect(gain);
  }else{
   source=c.createBufferSource();source.buffer=this.noise;
   const filter=c.createBiquadFilter();filter.type=hat?'highpass':'bandpass';filter.frequency.value=hat?6500:1800;filter.Q.value=.7;
   source.connect(filter);filter.connect(gain);source.onended=()=>filter.disconnect();
  }
  const level=velocity*(this.levels.get(e.track)??.7)*(kick?.6:tom?.35:hat?.12:.24);
  gain.gain.setValueAtTime(.0001,at);gain.gain.linearRampToValueAtTime(Math.max(.0001,level),at+.003);gain.gain.exponentialRampToValueAtTime(.0001,at+length);
  gain.connect(this.outputs[e.track-1]);const voice={source,gain,track:e.track};this.voices.add(voice);
  const previous=source.onended;source.onended=()=>{previous?.();source.disconnect();gain.disconnect();this.voices.delete(voice);};
  source.start(at);source.stop(at+length+.015);
 }
}
export const browserDrums=new BrowserDrums();
