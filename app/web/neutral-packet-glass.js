import {neutralChordNotes} from './neutral-grains.js';
import {NeutralGlassPhrase} from './neutral-glass-phrase.js';
const unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
const cached=new WeakMap();
const hold=(p,value,at,tau)=>{if(p.cancelAndHoldAtTime)p.cancelAndHoldAtTime(at);else p.cancelScheduledValues(at);p.setTargetAtTime(value,at,tau);};

// A distinct struck-glass reply above the held chord. Packet size chooses a
// chord tone, rather than bending a sample through unrelated pitches.
export function neutralGlassReply(bytes,music={},closeness=.5){
 if(!Number.isFinite(bytes)||bytes<48)return null;
 const strength=unit(Math.log1p(bytes/64)/Math.log1p(8000/64));
 const notes=neutralChordNotes(music,Math.min(2,Math.floor(unit(closeness)*3))).map(n=>n+12);
 return {strength,note:notes[Math.min(3,Math.floor(strength*4))],gain:.22+.32*strength};
}
export function neutralGlassMaterial(ctx,note){
 if(!cached.has(ctx))cached.set(ctx,new Map());const cache=cached.get(ctx);if(cache.has(note))return cache.get(note);
 const rate=Math.min(ctx.sampleRate,24000),b=ctx.createBuffer(1,Math.round(rate*.95),rate),a=b.getChannelData(0),hz=440*2**((note-69)/12);
 for(let i=0;i<a.length;i++){
  const t=i/rate,attack=1-Math.exp(-t/.004),tail=Math.min(1,(.95-t)/.05);
  a[i]=attack*tail*.8*(Math.sin(2*Math.PI*hz*t)*Math.exp(-t/.22)+.23*Math.sin(2*Math.PI*hz*2.756*t)*Math.exp(-t/.095)+.07*Math.sin(2*Math.PI*hz*4.07*t)*Math.exp(-t/.045));
 }
 if(cache.size>=48)cache.delete(cache.keys().next().value);cache.set(note,b);return b;
}
export class NeutralPacketGlass {
 constructor(ctx,output){
  this.ctx=ctx;this.active=new Set();this.played=0;this.near=.5;this.lastHit=-Infinity;this.phrase=new NeutralGlassPhrase();
  this.level=ctx.createGain();this.level.gain.value=0;this.gate=ctx.createGain();this.gate.gain.value=0;
  const low=ctx.createBiquadFilter();low.type='lowpass';low.frequency.value=6200;low.Q.value=.4;
  this.level.connect(low);low.connect(this.gate);this.gate.connect(output);
 }
 clear(at){
  for(const v of this.active){hold(v.amp.gain,0,at,.015);try{v.source.stop(at+.065);}catch{}}
  this.active.clear();this.lastBurst=null;this.lastHit=-Infinity;this.expires=null;this.near=.5;this.phrase.reset();
 }
 update({identity,now,expires,burst,music={},closeness,level=.8}){
  const ctx=this.ctx,at=ctx.currentTime,interrupted=this.lastTick!==undefined&&(now<this.lastTick||now-this.lastTick>750);this.lastTick=now;
  if(!Number.isFinite(expires)||expires<=now)identity=null;
  if(interrupted||identity!==this.identity){this.clear(at);this.identity=identity;this.since=now;hold(this.gate.gain,0,at,.015);}
  if(!identity)return;
  if(Number.isFinite(closeness))this.near=unit(closeness);
  hold(this.level.gain,unit(level),at,.035);
  if(this.expires!==expires){this.expires=expires;hold(this.gate.gain,1,at,.015);this.gate.gain.setTargetAtTime(0,at+(expires-now)/1000,.025);}
  for(const v of this.active)if(v.end<at){v.source.disconnect();v.amp.disconnect();v.pan.disconnect();this.active.delete(v);}
  const key=burst?`${burst.id??''}|${burst.at}|${burst.bytes}`:null;
  if(!burst||key===this.lastBurst||!Number.isFinite(burst.at)||burst.at*1000<this.since||now-burst.at*1000< -30||now-burst.at*1000>250)return;
  // Consume even inaudible/too-close hits. Quiet never drains a pending queue.
  this.lastBurst=key;const baseReply=neutralGlassReply(burst.bytes,music,this.near);
  if(!baseReply||level<=0||at-this.lastHit<.22||this.active.size>=6)return;
  const reply=this.phrase.next(baseReply,{bytes:burst.bytes,music,closeness:this.near,at});
  const source=ctx.createBufferSource(),amp=ctx.createGain(),pan=ctx.createStereoPanner();source.buffer=neutralGlassMaterial(ctx,reply.note);amp.gain.value=reply.gain;
  const incoming=!!burst.sources?.down,outgoing=!!burst.sources?.up;pan.pan.value=incoming&&!outgoing?-.18:outgoing&&!incoming?.18:0;
  source.connect(amp);amp.connect(pan);pan.connect(this.level);
  const v={source,amp,pan,end:at+.954};this.active.add(v);source.onended=()=>{source.disconnect();amp.disconnect();pan.disconnect();this.active.delete(v);};
  source.start(at+.004);source.stop(v.end);this.lastHit=at;this.lastReply=reply;this.played++;
 }
}
