import {clamp} from './guitar-model.js';
// Calibrated to the user's accepted 6% setting: 50% now has that same level.
export const TRANSFORM_OUTPUT_TRIM=.12;
// Preserve the earlier background's proportions and drive, with one quieter
// output scale. Brushes overlay it without chopping holes in its envelope.
export const TRANSFORM_LAYER_TRIM=.7;
let preparedBank;
// Samples survive a switch without retaining the previous hardware AudioContext.
export function loadTransformBank(ctx){
 const rate=ctx.sampleRate;
 if(preparedBank?.rate===rate)return preparedBank.promise;
 const promise=prepareTransformBank(rate).catch(error=>{
  if(preparedBank?.promise===promise)preparedBank=null;
  throw error;
 });
 preparedBank={rate,promise};
 return promise;
}
async function prepareTransformBank(rate){
 const response=await fetch(new URL('./assets/guitar/transform-source.wav',import.meta.url));
 if(!response.ok)throw Error('Acoustic transformation sample unavailable');
 const decoder=new OfflineAudioContext(2,1,rate);
 const source=await decoder.decodeAudioData(await response.arrayBuffer());
 const channels=Array.from({length:source.numberOfChannels},(_,i)=>source.getChannelData(i));
 const cache=new Map(),pending=new Map(),pitches=new WeakMap();
 const key=(note,body)=>note+':'+body;
 async function render(entries){
  const worker=new Worker(new URL('./guitar-bank-worker.js',import.meta.url),{type:'module'});
  try{
   await new Promise((resolve,reject)=>{
    worker.onerror=event=>reject(Error(event.message||'Guitar sample preparation failed'));
    worker.onmessage=({data})=>{
     if(data.done){resolve();return;}
     try{
      const buffer=new AudioBuffer({numberOfChannels:data.channels.length,length:data.channels[0].length,sampleRate:rate});
      data.channels.forEach((channel,i)=>buffer.copyToChannel(channel,i));
      cache.set(key(data.note,data.body),buffer);pitches.set(buffer,data.note);
     }catch(error){reject(error);}
    };
    worker.postMessage({rate,sourceRate:source.sampleRate,channels,entries});
   });
  }finally{worker.terminate();}
 }
 function ensure(entries){
  const waiting=new Set(),missing=[];
  for(const [note,body] of entries){
   const id=key(note,body);
   if(pending.has(id))waiting.add(pending.get(id));
   else if(!cache.has(id))missing.push([note,body]);
  }
  if(missing.length){
   const batch=render(missing).finally(()=>{for(const pair of missing)pending.delete(key(...pair));});
   for(const pair of missing)pending.set(key(...pair),batch);
   waiting.add(batch);
  }
  return waiting.size?Promise.all(waiting):null;
 }
 const usual=[];
 for(let note=36;note<=76;note++)usual.push([note,false],[note,true]);
 await ensure(usual);
 return {
  pitch:buffer=>pitches.get(buffer),
  note:(note,body=false)=>cache.get(key(clamp(Math.round(note),24,96),body)),
  prepareBrush(notes){
   const pitches=notes.map(n=>clamp(Math.round(n),24,96));
   const normal=[...new Set(pitches)],bodies=[...new Set([pitches[0],pitches[1],pitches[2],pitches[4]].map(n=>n??24))];
   return ensure([...normal.map(n=>[n,false]),...bodies.map(n=>[n,true])]);
  }
 };
}

const gain=(ctx,value=1)=>{const n=ctx.createGain();n.gain.value=value;return n;};
function filter(ctx,type,hz){const n=ctx.createBiquadFilter();n.type=type;n.frequency.value=hz;return n;}
function shape(ctx,drive,level){const n=ctx.createWaveShaper(),curve=new Float32Array(32769);for(let i=0;i<curve.length;i++)curve[i]=Math.tanh((i*2/(curve.length-1)-1)*drive)*level;n.curve=curve;n.oversample='4x';return n;}
export class GuitarTransformAudio {
 constructor(ctx,bank){
  Object.assign(this,{ctx,bank,voices:new Set(),index:0,quiet:true,finishing:false,stats:{brushes:0,chops:0,kicks:0,steals:0}});
  this.mix=gain(ctx);this.direct=gain(ctx);this.direct.connect(this.mix);this.dry=gain(ctx,.72);this.dry.connect(this.direct);
  // A release gate only: new brushes never duck the continuous texture.
  this.layers=gain(ctx);this.layers.connect(this.mix);
  this.pick=gain(ctx);this.pick.connect(this.dry);const grit=shape(ctx,3.2,1/1.8),cab=filter(ctx,'lowpass',4200),wet=gain(ctx,.28);this.pick.connect(grit);grit.connect(cab);cab.connect(wet);wet.connect(this.direct);
  this.power=gain(ctx);const pre=filter(ctx,'lowpass',2800),dist=shape(ctx,11,.28),post=filter(ctx,'lowpass',3800),high=filter(ctx,'highpass',65);this.heavy=gain(ctx,0);this.power.connect(pre);pre.connect(dist);dist.connect(post);post.connect(high);high.connect(this.heavy);this.heavy.connect(this.layers);
  this.cut=gain(ctx);const chopDrive=shape(ctx,3.5,1/2.3);this.cut.connect(chopDrive);this.cutFilter=filter(ctx,'lowpass',4700);chopDrive.connect(this.cutFilter);this.cutLevel=gain(ctx,TRANSFORM_LAYER_TRIM);this.cutFilter.connect(this.cutLevel);this.cutLevel.connect(this.layers);
  this.echo=gain(ctx,.12);const delay=ctx.createDelay(2);this.delay=delay;delay.delayTime.value=.375;const fb=gain(ctx,.28),low=filter(ctx,'lowpass',3600);this.direct.connect(delay);this.cutLevel.connect(delay);delay.connect(low);low.connect(fb);fb.connect(delay);low.connect(this.echo);this.echo.connect(this.mix);
  this.room=ctx.createConvolver();const ir=ctx.createBuffer(2,Math.ceil(ctx.sampleRate*2.7),ctx.sampleRate);let seed=140;for(let c=0;c<2;c++)for(let k=0;k<360;k++){seed=(seed*1664525+1013904223)>>>0;const sec=.035+2.615*seed/4294967296;ir.getChannelData(c)[Math.floor(sec*ctx.sampleRate)]+=(seed%2?1:-1)*Math.exp(-sec*2.1)*.05;}this.room.buffer=ir;this.room.normalize=false;this.roomGain=gain(ctx,.45);this.direct.connect(this.room);this.room.connect(this.roomGain);this.roomGain.connect(this.mix);
  this.comp=ctx.createDynamicsCompressor();this.comp.threshold.value=-8;this.comp.knee.value=9;this.comp.ratio.value=4;this.comp.attack.value=.004;this.comp.release.value=.14;
  this.gate=gain(ctx,0);this.level=gain(ctx,.9*TRANSFORM_OUTPUT_TRIM);this.guard=ctx.createWaveShaper();const guard=new Float32Array(32769);for(let i=0;i<guard.length;i++){const x=i*2/(guard.length-1)-1,a=Math.abs(x);guard[i]=a<=.85?x:Math.sign(x)*(.85+.15*Math.tanh((a-.85)/.15));}this.guard.curve=guard;this.guard.oversample='2x';this.output=gain(ctx);this.mix.connect(this.comp);this.comp.connect(this.gate);this.gate.connect(this.level);this.level.connect(this.guard);this.guard.connect(this.output);
 }
 set(p,state,bpm=120,at=this.ctx.currentTime){
  this.p=p;this.state=state;const set=(a,v)=>a.setTargetAtTime(v,at,.12);
  // Keep every string, but let the original guitar gently recede as the new
  // layers develop. Distance alone never fades the opening brush.
  set(this.level.gain,(p.volume??.5)*.9/.65*TRANSFORM_OUTPUT_TRIM);set(this.direct.gain,1-.28*clamp(state.build)-.07*clamp(state.chaos));
  set(this.heavy.gain,TRANSFORM_LAYER_TRIM*state.heavy*1.25/(1+.4*state.heavy));set(this.echo.gain,.12+(p.echo??.1)*.35+state.chaos*.08);set(this.roomGain.gain,.3+(p.space??.18));
  set(this.cutFilter.frequency,2800+state.techno*1900+state.chaos*1700);set(this.delay.delayTime,Math.min(1.8,60/clamp(bpm,20,200)*.75));
 }
 visualNote(event){try{this.onVisualNote?.(event);}catch{}}
 open(at){if(this.quiet||this.finishing){this.layers.gain.cancelAndHoldAtTime(at);this.layers.gain.setTargetAtTime(1,at,.008);}this.quiet=false;this.finishing=false;this.finishAt=Infinity;this.gate.gain.cancelAndHoldAtTime(at);this.gate.gain.setTargetAtTime(1,at,.008);}
 release(v,at,seconds=.035){if(v.released)return;v.released=true;v.gain.gain.cancelAndHoldAtTime(at);v.gain.gain.linearRampToValueAtTime(0,at+seconds);try{v.source.stop(at+seconds+.005);}catch{}}
 voice(buffer,at,destination,level,{offset=0,duration=buffer.duration,pan=0,rate=1,kind='string',note=this.bank.pitch?.(buffer)}={}){
  const ctx=this.ctx,t=Math.max(ctx.currentTime,at),length=Math.min(duration,(buffer.duration-offset)/rate);if(length<=0)return;
  const active=[...this.voices].filter(v=>!v.released&&v.start<=t&&v.end>t);while(active.length>=320){this.release(active.shift(),t,.025);this.stats.steals++;}
  if(buffer.numberOfChannels===2)level*=Math.SQRT1_2;
  const source=ctx.createBufferSource(),g=gain(ctx,0),stereo=ctx.createStereoPanner();source.buffer=buffer;source.playbackRate.value=rate;stereo.pan.value=pan;source.connect(g);g.connect(stereo);stereo.connect(destination);
  const attack=kind==='chop'?.005:.001,release=Math.min(kind==='chop'?.025:.08,length*.35);
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(level,t+Math.min(attack,length*.2));g.gain.setValueAtTime(level,t+length-release);g.gain.linearRampToValueAtTime(0,t+length);
  const v={source,gain:g,pan:stereo,kind,note,start:t,end:t+length,shakeInfo:Number.isFinite(note)?{note,rate,level,destination,pan,offset}:null};this.voices.add(v);source.onended=()=>{source.disconnect();g.disconnect();stereo.disconnect();this.voices.delete(v);};source.start(t,offset,length*rate);source.stop(t+length+.005);
 }
 brush(notes,strength,at=this.ctx.currentTime+.006){
  const version=this.brushVersion=(this.brushVersion||0)+1;
  const loading=this.bank.prepareBrush?.(notes);
  if(loading){
   loading.then(()=>{
    if(this.brushVersion===version)this.brush(notes,strength,Math.max(at,this.ctx.currentTime+.006));
   }).catch(error=>this.onError?.(error));
   return;
  }
  this.open(at);this.notes=notes;this.stats.brushes++;const slots=[0,1,2,3,4,5];if(this.index%2)slots.reverse();this.index++;
  const level=.27*(.8+.2*clamp(strength));
  slots.forEach((slot,j)=>{const buffer=this.bank.note(notes[slot]),pan=(j/Math.max(1,slots.length-1)-.5)*.7;this.voice(buffer,at+j*.042,this.pick,level,{pan});this.visualNote({note:notes[slot],time:at+j*.042,velocity:clamp(strength),duration:buffer.duration,part:'string',pan});this.voice(buffer,at+j*.042+.013,this.pick,level*.28,{pan:-pan,rate:1.003});});
  for(const n of [notes[2],notes[4]])this.voice(this.bank.note(n,true),at,this.direct,.045);
  if(this.state.heavy>.001)for(const [i,n]of [notes[0],notes[1],notes[2]].entries()){this.voice(this.bank.note(n),at+i*.02,this.power,.40,{duration:3.4,pan:i===1?.3:-.3});this.voice(this.bank.note(n,true),at,this.power,.14,{pan:i===1?-.3:.3});}
 }
 pulse(h,at){
  if(!this.notes)return;this.open(Math.max(this.ctx.currentTime,at-.005));
  if(h.kind==='chop'){
   const note=this.notes[(Math.floor(h.at*8)%4)+2],b=this.bank.note(note),sr=this.ctx.sampleRate,offset=Math.min(h.offset,b.duration-h.duration*2),len=Math.ceil(h.duration*sr),cut=this.ctx.createBuffer(2,len,sr);
   for(let c=0;c<2;c++){const a=b.getChannelData(c),o=cut.getChannelData(c);for(let i=0;i<len;i++){const j=Math.floor(offset*sr)+(h.reverse?len-1-i:i);o[i]=a[Math.min(a.length-1,j)];}}
   this.voice(cut,at,this.cut,h.gain*1.8,{duration:h.duration,pan:Math.sin(h.at*13)*h.chaos*.8,rate:2**(h.octave/12),kind:'chop',note:note+(h.octave||0)});this.stats.chops++;this.visualNote({note:note+(h.octave||0),time:at,velocity:clamp(h.gain),duration:h.duration,part:'chop',pan:Math.sin(h.at*13)*h.chaos*.8});
  }else if(h.kind==='bass'){this.voice(this.bank.note(this.notes[0]),at,this.layers,.5*TRANSFORM_LAYER_TRIM*h.gain,{duration:.2,kind:'chop'});this.visualNote({note:this.notes[0],time:at,velocity:clamp(h.gain),duration:.2,part:'bass'});}
  else {const b=this.ctx.createBuffer(1,Math.ceil(.36*this.ctx.sampleRate),this.ctx.sampleRate),a=b.getChannelData(0);for(let i=0;i<a.length;i++){const t=i/b.sampleRate;a[i]=Math.sin(2*Math.PI*(47*t+85*.022*(1-Math.exp(-t/.022))))*Math.exp(-t/.095)*Math.min(1,t/.002);}
   this.voice(b,at,this.layers,.37*TRANSFORM_LAYER_TRIM*h.gain,{kind:'kick'});this.stats.kicks++;this.visualNote({note:36,time:at,velocity:clamp(h.gain),duration:.36,part:'pulse'});}
 }
 finish(at=this.ctx.currentTime){
  this.brushVersion=(this.brushVersion||0)+1;
  if(this.quiet||this.finishing)return;this.finishing=true;
  // New rhythmic notes stop with the lease; the last acoustic strings finish.
  this.layers.gain.cancelAndHoldAtTime(at);this.layers.gain.linearRampToValueAtTime(0,at+.35);
  const end=Math.max(at,...[...this.voices].filter(v=>!v.released).map(v=>v.end));this.finishAt=end+.65;this.gate.gain.cancelAndHoldAtTime(at);this.gate.gain.setValueAtTime(1,end+.15);this.gate.gain.linearRampToValueAtTime(0,this.finishAt);
 }
 silence(at=this.ctx.currentTime){this.brushVersion=(this.brushVersion||0)+1;if(this.quiet)return;this.quiet=true;this.finishing=false;this.finishAt=-Infinity;for(const v of this.voices)this.release(v,at);this.gate.gain.cancelAndHoldAtTime(at);this.gate.gain.linearRampToValueAtTime(0,at+.035);this.index=0;}
}
