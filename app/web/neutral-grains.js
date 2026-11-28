import {SCALE_NOTES} from './piano-scales.js';
const TAU=2*Math.PI,hz=n=>440*2**((n-69)/12),unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
const random=seed=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const cached=new WeakMap();
function cache(ctx){if(!cached.has(ctx))cached.set(ctx,{notes:new Map()});return cached.get(ctx);}
function smooth(param,value,at,tau){
 if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(at);else param.cancelScheduledValues(at);
 param.setTargetAtTime(value,at,tau);
}

// The selected glass audition's three voicings, adapted to the shared scale.
// Movement changes chord tones, never bends a held chord out of the key.
export function neutralChordNotes(music={},band=0){
 const scale=SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic,n=scale.length;
 const root=48+(Number.isInteger(music.root)?((music.root%12)+12)%12:0);
 const shape=n<=5?[[0,1,3,4],[0,3,n+1,n+2],[3,4,n+1,n+2]]:
  n===6?[[0,2,3,5],[0,3,7,8],[3,5,7,8]]:
  [[0,2,4,6],[0,4,n+1,n+2],[4,6,n+1,n+2]];
 // All-notes mode keeps consonant major colours rather than chromatic clusters.
 if(n===12)return [[0,4,7,11],[0,7,14,16],[7,11,14,16]][Math.max(0,Math.min(2,band))].map(x=>root+x);
 return shape[Math.max(0,Math.min(2,band))].map(d=>root+12*Math.floor(d/n)+scale[d%n]);
}

function glassMaterial(ctx,note){
 const notes=cache(ctx).notes;if(notes.has(note))return notes.get(note);
 const rate=Math.min(ctx.sampleRate,24000),b=ctx.createBuffer(1,Math.round(rate*2.4),rate),a=b.getChannelData(0),rnd=random(note*71);
 const modes=[[1,1,1.3],[2.006,.12,.85],[2.756,.08,.45],[5.404,.018,.23]];
 for(let i=0;i<a.length;i++){
  const t=i/rate,attack=1-Math.exp(-t/.019);let v=0;
  for(const [ratio,level,decay] of modes)v+=Math.sin(TAU*hz(note)*ratio*t)*level*Math.exp(-t/decay);
  a[i]=(v+(rnd()*2-1)*.012*Math.exp(-t/.08))*attack*.62;
 }
 // Bound cache after live key changes. Active sources retain their buffers.
 if(notes.size>=48)notes.delete(notes.keys().next().value);notes.set(note,b);return b;
}
function roomBuffer(ctx){
 const shared=cache(ctx);if(shared.room)return shared.room;
 // ConvolverNode requires its impulse rate to match this output context.
 // Material BufferSources above can resample; convolution impulses cannot.
 const rate=ctx.sampleRate,b=ctx.createBuffer(2,Math.round(rate*1.7),rate),rnd=random(62);
 for(let c=0;c<2;c++){let soft=0;const a=b.getChannelData(c);for(let i=0;i<a.length;i++){const t=i/rate;soft=.78*soft+.22*(rnd()*2-1);a[i]=t<.025?0:soft*Math.exp(-t*3.4)*(1-Math.exp(-(t-.025)*30));}}
 shared.room=b;return b;
}

export class NeutralPacketTone {
 constructor(ctx,output,{seed=27}={}){
  this.ctx=ctx;this.rnd=random(seed);this.lanes=new Map();this.active=new Set();this.scheduled=0;this.packetCount=0;this.energy=0;this.near=.5;this.band=null;
  this.bus=ctx.createGain();this.bus.gain.value=.95;
  const high=ctx.createBiquadFilter();high.type='highpass';high.frequency.value=125;high.Q.value=.4;
  this.filter=ctx.createBiquadFilter();this.filter.type='lowpass';this.filter.frequency.value=2200;this.filter.Q.value=.45;
  this.bus.connect(high);high.connect(this.filter);
  const room=ctx.createConvolver();room.buffer=roomBuffer(ctx);this.wet=ctx.createGain();this.wet.gain.value=.24;
  this.levelGain=ctx.createGain();this.levelGain.gain.value=0;this.swell=ctx.createGain();this.swell.gain.value=1;
  this.gate=ctx.createGain();this.gate.gain.value=0;this.pan=ctx.createStereoPanner();
  this.filter.connect(this.levelGain);this.filter.connect(room);room.connect(this.wet);this.wet.connect(this.levelGain);
  this.levelGain.connect(this.swell);this.swell.connect(this.gate);this.gate.connect(this.pan);this.pan.connect(output);
 }
 retire(at){
  for(const grain of this.active){smooth(grain.amp.gain,0,at,.012);try{grain.source.stop(at+.06);}catch{}}
  this.active.clear();this.lanes.clear();this.key=null;this.band=null;this.lastBurst=null;this.energy=0;this.expires=null;
 }
 grain(at,note,weight,amount,side){
  if(this.active.size>=28)return;
  const ctx=this.ctx,rnd=this.rnd,duration=.4-.19*amount+rnd()*(.32-.13*amount);
  const source=ctx.createBufferSource(),amp=ctx.createGain(),pan=ctx.createStereoPanner();source.buffer=glassMaterial(ctx,note);
  const offset=.04+rnd()*(.42+.1*amount),level=.23*weight*(.8+.2*rnd());
  const curve=new Float32Array(64);for(let i=0;i<curve.length;i++){const p=i/(curve.length-1);curve[i]=level*Math.sin(Math.PI*p)**(1+.55*amount)*(1-.28*p);}
  amp.gain.value=0;amp.gain.setValueCurveAtTime(curve,at,duration);pan.pan.value=Math.max(-.85,Math.min(.85,(rnd()-.5)*(.85+.15*amount)+side*.12));
  source.connect(amp);amp.connect(pan);pan.connect(this.bus);
  const grain={source,amp,pan,end:at+duration+.01};this.active.add(grain);
  source.onended=()=>{source.disconnect();amp.disconnect();pan.disconnect();this.active.delete(grain);};
  source.start(at,offset);source.stop(grain.end);this.scheduled++;
 }
 update({identity,now,expires,music={},level=.8,burst,closeness,balance=.5,brightness=.5,grainAmount=.55,packetResponse=.35}){
  const at=this.ctx.currentTime,dt=this.lastAt===undefined?0:Math.max(0,at-this.lastAt),interrupted=this.lastTick!==undefined&&(now<this.lastTick||now-this.lastTick>750);
  this.lastTick=now;this.lastAt=at;
  // Audio expiry stays tied to a new state receipt, not repeated cached ticks.
  if(!Number.isFinite(expires)||expires<=now)identity=null;
  if(interrupted||identity!==this.identity){this.retire(at);this.identity=identity;this.since=now;this.near=.5;smooth(this.gate.gain,0,at,.025);}
  if(!identity)return;
  if(this.expires!==expires){this.expires=expires;smooth(this.gate.gain,1,at,.035);this.gate.gain.setTargetAtTime(0,at+(expires-now)/1000,.03);}
  if(Number.isFinite(closeness))this.near=unit(closeness);
  const proposed=Math.min(2,Math.floor(this.near*3));
  if(this.band===null||this.near<this.band/3-.035||this.near>(this.band+1)/3+.035)this.band=proposed;
  const notes=neutralChordNotes(music,this.band),key=notes.join(',');
  if(key!==this.key){
   const initial=this.key===null;this.key=key;this.notes=notes;
   for(const lane of this.lanes.values())lane.target=0;
   notes.forEach((note,i)=>{const target=[.9,.78,.64,.48][i],lane=this.lanes.get(note);if(lane)lane.target=target;else this.lanes.set(note,{weight:initial?target:0,target,next:at+.006+i*.012});});
   if(this.lanes.size>12)for(const [note,lane] of this.lanes)if(!lane.target&&this.lanes.size>12)this.lanes.delete(note);
  }
  this.energy*=Math.exp(-dt/.38);const response=unit(packetResponse);
  const burstKey=burst?`${burst.id??''}|${burst.at}|${burst.bytes}`:null;
  if(burst&&burstKey!==this.lastBurst&&Number.isFinite(burst.at)&&burst.at*1000>=this.since&&now-burst.at*1000>=-30&&now-burst.at*1000<=250&&Number.isFinite(burst.bytes)&&burst.bytes>0){
   this.lastBurst=burstKey;this.packetCount++;this.energy=Math.max(this.energy,Math.min(1,Math.log1p(burst.bytes/64)/Math.log1p(24000/64)));
  }
  const activity=this.energy*response,amount=unit(grainAmount+.22*activity),close=unit((this.near-.75)/.25),side=(unit(balance)-.5)*2*close;
  smooth(this.levelGain.gain,unit(level),at,.1);
  this.swell.gain.setTargetAtTime(1+.32*activity,at,.07);
  this.filter.frequency.setTargetAtTime(1500+1200*unit(brightness)+350*this.near+500*activity+70*side,at,.12);
  this.pan.pan.setTargetAtTime(side*.2,at,.18);
  // Avoid retained finished nodes in offline/test contexts with delayed events.
  for(const grain of this.active)if(grain.end<at){grain.source.disconnect();grain.amp.disconnect();grain.pan.disconnect();this.active.delete(grain);}
  const horizon=Math.min(at+.09,at+(expires-now)/1000);let budget=12;
  for(const [note,lane] of this.lanes){
   lane.weight+=(lane.target-lane.weight)*(1-Math.exp(-dt/.3));
   if(!lane.target&&lane.weight<.01){this.lanes.delete(note);continue;}
   if(lane.next<at-.025)lane.next=at+.006; // Never replay missed grains in a burst.
   while(lane.next<horizon&&budget-->0){
    if(level>0&&lane.weight>.015)this.grain(Math.max(at+.002,lane.next),note,lane.weight,amount,side);
    lane.next+=(.26-.08*amount+this.rnd()*.22)/(1+.22*activity);
   }
  }
 }
}
