import {instrumentOutput} from './audio-output.js';
import {nearestSample,pianoVoiceProfile} from './piano-audio.js';
import {loadTransformBank} from './guitar-transform-audio.js';
import {appOpeningPlan} from './app-opening-model.js';
import {contactMotifPlan} from './secondary-service-motif.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
async function synthBuffer(ctx){
 const worker=new Worker(new URL('./app-opening-worker.js',import.meta.url),{type:'module'});
 try{return await new Promise((resolve,reject)=>{worker.onerror=e=>reject(Error(e.message));worker.onmessage=({data})=>{const b=ctx.createBuffer(2,data.channels[0].length,data.rate);data.channels.forEach((c,i)=>b.copyToChannel(c,i));resolve(b);};worker.postMessage({});});}finally{worker.terminate();}
}
export async function prepareOpeningBank(ctx,piano){
 const [guitar,synth,,drums]=await Promise.all([loadTransformBank(ctx),synthBuffer(ctx),piano.load(()=>{},ctx.sampleRate),import('./app-opening-drums.js').then(({OPENING_DRUMS})=>Promise.all(['rim','tom'].map(name=>ctx.decodeAudioData(Uint8Array.from(atob(OPENING_DRUMS[name]),c=>c.charCodeAt(0)).buffer))))]);
 return {piano:{samples:piano.samples,buffers:new Map(piano.buffers)},guitar,synth,drums};
}
export class AppOpeningAudio {
 constructor({router=instrumentOutput,piano,prepare=ctx=>prepareOpeningBank(ctx,piano),onError=()=>{}}={}){Object.assign(this,{router,prepare,onError});this.buses=new Map();this.voices=new Set();this.epoch=0;}
 start(){
  if(this.loading||this.ready)return this.loading||Promise.resolve();
  const epoch=++this.epoch,ctx=this.context=this.router.createContext();
  this.loading=Promise.all([ctx.resume(),this.router.prepare(ctx),this.prepare(ctx)]).then(([,,bank])=>{if(epoch===this.epoch){this.bank=bank;this.ready=true;}}).catch(e=>{if(epoch===this.epoch){this.stop();this.onError(e.message);}}).finally(()=>{if(epoch===this.epoch)this.loading=null;});
  return this.loading;
 }
 bus(track,instrument){
  const key=track+'|'+instrument;if(this.buses.has(key))return this.buses.get(key);
  const bus=this.context.createGain();
  // Deliberately bypass only the instrument's crossfade, never the phone route.
  this.router.connectPhone(this.context,bus,track,{traffic:false,transition:false,texture:instrument!=='room-mic',instrument});this.buses.set(key,bus);return bus;
 }
 play(event,state,{level=.7,beat=0,group='opening'}={}){
  const ctx=this.context;if(!this.ready||ctx?.state!=='running'&&typeof ctx?.startRendering!=='function')return false;
  const {track,cue:instrument}=event,studio=state.graph.graph.studio,params=state.graph.graph.nodes.find(n=>n.id===instrument)?.params||{};
  const music={...studio.shared,...studio.overrides?.[track-1]},volume=clamp(params.volume??(instrument==='piano'?.55:instrument==='guitar'?.5:.65),0,2);
  const options={music,closeness:event.closeness,beat};
  const hits=group==='contact'?contactMotifPlan(instrument,event.contactService,options):appOpeningPlan(instrument,options);
  if(!hits.length)return false;
  this.cancel(track,group);if(!(volume>0&&level>0))return true;
  const bus=this.bus(track,instrument),base=ctx.currentTime+.006;
  for(const hit of hits){
   let buffer,rate=1;
   if(hit.kind==='piano'){const sample=nearestSample(hit.note,this.bank.piano.samples);buffer=this.bank.piano.buffers.get(sample.midi);rate=2**((hit.note-sample.midi)/12);}
   else if(hit.kind==='guitar')buffer=this.bank.guitar.note(hit.note);
   else if(hit.kind==='synth'){buffer=this.bank.synth;rate=2**((hit.note-72)/12);}
   else {buffer=this.bank.drums[hit.kind==='drum-tom'?1:0];rate=hit.rate??1;}
   if(!buffer)continue;
   const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner(),filter=ctx.createBiquadFilter(),at=base+hit.delay;
   source.buffer=buffer;source.playbackRate.value=rate;pan.pan.value=hit.pan;filter.type='lowpass';filter.Q.value=.4;
   filter.frequency.value=hit.kind==='piano'?pianoVoiceProfile({note:hit.note,softness:params.softness??.7,sampleRate:ctx.sampleRate}).cutoffHz:hit.kind==='guitar'?5500:hit.kind==='drum-rim'?8500:hit.kind==='drum-tom'?7000:9000;
   const amount=hit.gain*volume*level,hold=at+hit.duration,end=Math.min(at+buffer.duration/rate,hold+hit.release);
   gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(amount,at+(hit.kind.startsWith('drum-')?.001:.004));gain.gain.setValueAtTime(amount,Math.min(hold,end-.005));gain.gain.linearRampToValueAtTime(0,end);
   source.connect(filter).connect(gain).connect(pan).connect(bus);
   const v={source,gain,filter,pan,track,at,end,group};this.voices.add(v);source.onended=()=>{for(const n of [source,gain,filter,pan])n.disconnect();this.voices.delete(v);};source.start(at);source.stop(end+.005);
  }
  this.last={track,instrument,at:base,hits:hits.length};return true;
 }
 cancel(track,group){
  const at=this.context?.currentTime??0;
  for(const v of this.voices)if((track===undefined||v.track===track)&&(!group||v.group===group)){
   if(v.at>=at){v.gain.gain.cancelScheduledValues(at);v.gain.gain.setValueAtTime(0,at);}else if(v.gain.gain.cancelAndHoldAtTime)v.gain.gain.cancelAndHoldAtTime(at);else v.gain.gain.cancelScheduledValues(at);
   v.gain.gain.setTargetAtTime(0,at,.008);try{v.source.stop(at+.04);}catch{}
  }
 }
 stop(){++this.epoch;this.cancel();const ctx=this.context;this.context=null;this.ready=false;this.loading=null;this.bank=null;this.buses.clear();this.voices.clear();if(ctx){this.router.disconnect(ctx);if(ctx.state!=='closed')void ctx.close().catch(()=>{});}}
}
