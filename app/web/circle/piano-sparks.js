import {drawInstrumentGlyphs} from './music-glyphs.js';
import {drawGuitarParticles} from './guitar-particles.js';
import {drawDrumParticles,drumParticleLife} from './drum-particles.js';
import {musicInstrument,musicColour} from './music-style.js';
import {noteFlight} from './piano-flight.js';
import {PianoFinish} from './piano-finish.js';
import {voiceSessions,voiceRadius} from './voice-trails.js';
import {callGeometry} from './call-traces.js';
const finishes=new WeakMap();
export function releasePianoFinish(canvas){
 const finish=finishes.get(canvas);
 finish?.dispose();finishes.delete(canvas);
 return finish?.canvas??canvas;
}
const TAU=Math.PI*2,clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
const point=(angle,r)=>({x:450+Math.cos(angle)*r,y:450+Math.sin(angle)*r});
const key=n=>n.phone+'/'+n.epoch;
export function recordingAnchors(note,{points=[],actions=[],time,period,range}){
 const turn=Math.floor(time/period)*period,at=Number.isFinite(note.sourceNowMs)?note.sourceNowMs:note.sourceMs;
 if(!Number.isFinite(at)||at<turn||at>time)return null;
 const session=voiceSessions(actions,time,period).find(s=>s.service==='whatsapp'&&
  (note.flow===null||String(s.flow)===note.flow)&&at>=s.start&&at<=s.end+300&&note.sourceMs>=s.first.time&&note.sourceMs<=s.last.time+500);
 if(!session)return null;
 const label=points.find(p=>p.voiceLabel&&(p.action.members||[p.action]).some(a=>a.key===session.first.key));
 const rail=label?.radius??voiceRadius(range),start=(session.start-turn)/period*TAU-Math.PI/2,angle=(at-turn)/period*TAU-Math.PI/2;
 return {session:session.first.key,remaining:Math.max(0,20000-(at-session.first.time)),origin:{...point(start,rail),angle:start,exact:false,sourceMs:session.start},
  current:{...point(angle,rail),angle,exact:false,sourceMs:at}};
}
export function pianoAnchor(note,{points=[],actions=[],time,period,range,bursts=null}){
 if(note.instrument==='guitar'&&note.part==='packet-bass'){
  const turn=Math.floor(time/period)*period,ids=new Set(note.packetIds||[]);
  // Match a real packet ID on this phone/stream, irrespective of app colour.
  // Missing geometry waits; it must never fall back to the current hand angle.
  for(const mark of points){
   if(!mark.arc||!mark.burst||mark.alpha<=0)continue;
   const packet=mark.burst.packets?.find(p=>ids.has(p[1])&&(note.flow==null||String(p[2])===note.flow)&&p[0]>=turn&&p[0]<=time);
   if(!packet)continue;
   const angle=(packet[0]-turn)/period*TAU-Math.PI/2;
   return {...point(angle,mark.arc.radius),angle,exact:true,packet:packet[1],sourceMs:packet[0]};
  }
  return null;
 }
 if(note.instrument==='neutral'&&note.kind==='kinetic'){
  const turn=Math.floor(time/period)*period,source=note.sourceMs,end=note.sourceEndMs??source;
  if(!Number.isFinite(source)||end<turn||source>time)return null;
  let nearest=null,delta=121;for(const p of points){if(!p.arc||!p.burst||p.burst.direction!==note.direction)continue;const d=Math.max(0,p.burst.start-end,source-p.burst.end);if(d<delta){nearest=p;delta=d;}}
  if(!nearest)return null;const at=Math.max(turn,Math.min(time,Math.max(nearest.burst.start,Math.min(end,nearest.burst.end)))),angle=(at-turn)/period*TAU-Math.PI/2;
  return {...point(angle,nearest.arc.radius),angle,exact:false,sourceMs:at,matchedWindow:true};
 }

 if(['guitar','drums'].includes(note.instrument)){
  const turn=Math.floor(time/period)*period,source=note.sourceMs,at=Math.max(turn,Math.min(time,Number.isFinite(source)?source:note.sourceNowMs));
  if(!Number.isFinite(at))return null;
  let nearest=null,delta=Infinity;
  if(note.trigger!=='accompaniment'&&Number.isFinite(source))for(const p of points){
   if(!p.arc||!p.burst||p.burst.service!==(note.service==='maps'?'google_maps':note.service)||note.direction&&p.burst.direction!==note.direction)continue;
   const d=Math.max(0,p.burst.start-(note.sourceEndMs??source),source-p.burst.end);
   if(d<delta&&d<=(note.trigger==='group'?100:850)){nearest=p;delta=d;}
  }
  const r=nearest?.arc.radius??((range?.inner??140)+((range?.outer??380)-(range?.inner??140))*.48),angle=(at-turn)/period*TAU-Math.PI/2;
  return {...point(angle,r),angle,exact:false,sourceMs:at,matchedWindow:!!nearest};
 }

 if(note.kind==='recording'){
  const recording=recordingAnchors(note,{points,actions,time,period,range});
  return recording?.origin||null;
 }
 const turn=Math.floor(time/period)*period;
 // Limit the search to displayed bursts that actually own a source packet.
 // Repeated IDs retain the original ordered search and flow checks.
 let candidates=null;
 if(bursts?.packetIds&&bursts.owners&&!note.packetIds.some(id=>bursts.duplicatePacketIds?.has(id))){
  candidates=new Map();
  for(const id of note.packetIds){
   const row=bursts.packetIds.get(id);
   if(!row||(note.flow!==null&&String(row[2])!==note.flow))continue;
   const owner=bursts.owners.get(row);
   if(owner)candidates.set(owner,candidates.has(owner)?null:row);
  }
 }
 for(const mark of candidates?.size===0?[]:points){
  if(candidates&&!candidates.has(mark.burst))continue;
  if(!mark.arc||!mark.burst||mark.burst.service!=='whatsapp')continue;
  const packet=candidates?.get(mark.burst)??mark.burst.packets.find(p=>note.packetIds.includes(p[1])&&
   (note.flow===null||String(p[2])===note.flow));
  if(packet&&packet[0]>=turn&&packet[0]<=time){
   const angle=(packet[0]-turn)/period*TAU-Math.PI/2;
   return {...point(angle,mark.arc.radius),angle,exact:true,packet:packet[1],sourceMs:packet[0]};
  }
 }
 // Call notes respond to a measured media-line level; generated recording
 // accompaniment responds to the recording cue. Neither names a fresh packet.
 if(!['audio','video','recording'].includes(note.kind)||!Number.isFinite(note.sourceMs)||note.sourceMs<turn||note.sourceMs>time)return null;
 const angle=(note.sourceMs-turn)/period*TAU-Math.PI/2;
 const {base,depth,mid}=callGeometry(range);
 const radius=note.kind==='recording'?voiceRadius(range):note.kind==='video'?base+depth*clamp(note.lineValue??.5):mid;
 return {...point(angle,radius),angle,exact:false,sourceMs:note.sourceMs};
}
export class PianoSparks{
 constructor(){this.pending=[];this.phrases=new Map();this.seen=new Set();this.identity=null;this.matched=0;this.unmatched=0;}
 clear(){this.pending=[];this.phrases.clear();this.seen.clear();}
 clearInstrument(instrument){if(!instrument){this.clear();return;}this.pending=this.pending.filter(n=>musicInstrument(n)!==instrument);for(const[id,p]of this.phrases)if(p.instrument===instrument)this.phrases.delete(id);}
 observe(note,context){
  if(!context.active)return 'paused';
  if(key(note)!==context.identity)return 'other-source';
  if(note.track!==context.track)return 'other-track';
  if(this.identity!==context.identity){this.clear();this.identity=context.identity;}
  if(this.seen.has(note.id))return 'duplicate';
  this.seen.add(note.id);if(this.seen.size>512)this.seen.delete(this.seen.values().next().value);
  // Unrelated/free-running music gets no invented causal burst.
  if(note.kind==='musical')return 'accompaniment';
  this.pending.push(note);if(this.pending.length>96)this.pending.shift();
  return 'queued';
 }
 frame(now,context){
  if(!context.active||context.identity!==this.identity){this.clear();this.identity=context.identity;return [];}
  const pending=[];
  for(const n of this.pending){
   if(now<n.at){pending.push(n);continue;}
   if(now-n.at>500){this.unmatched++;continue;}
   const recording=n.kind==='recording'?recordingAnchors(n,context):null;
   if(n.kind==='recording'&&!recording){pending.push(n);continue;}
   const instrumental=['guitar','drums','neutral'].includes(n.instrument);
   let id=musicInstrument(n)+'/'+(recording?key(n)+'/recording/'+recording.session:n.phrase?key(n)+'/'+n.phrase:key(n)+'/'+n.kind);
   let phrase=this.phrases.get(id);
   if(phrase&&!instrumental&&n.kind!=='recording'&&(now-phrase.last>1800||now-phrase.at>18000)){this.phrases.delete(id);phrase=null;}
   if(!phrase){
    const anchor=pianoAnchor(n,context);if(!anchor){pending.push(n);continue;}
    const margin=clamp(86*(context.emphasis??1),65,255);
    const fitted=n.instrument==='neutral'?{...anchor,sourceX:anchor.x,sourceY:anchor.y}:{...anchor,sourceX:anchor.x,sourceY:anchor.y,x:clamp(anchor.x,margin,900-margin),y:clamp(anchor.y,margin,900-margin)};
    phrase={id,anchor:fitted,kind:n.kind,instrument:musicInstrument(n),at:n.at,last:n.at,end:n.at+600,notes:[],strength:0,sequence:0,recordingSession:recording?.session,deadline:instrumental?Infinity:recording?n.at+recording.remaining:n.at+20000};
    this.phrases.set(id,phrase);
   }
   phrase.last=n.at;phrase.end=Math.min(phrase.deadline,Math.max(phrase.end,n.at+Math.max(n.kind==='recording'?recording.remaining:0,n.instrument==='drums'?drumParticleLife(n)*1000:0,(n.duration+Math.min(n.release,1.5))*1000+350)));
   phrase.strength=Math.max(phrase.strength,n.velocity);phrase.notes.push({...n,order:phrase.sequence++,anchor:recording?.current||(instrumental?pianoAnchor(n,context):n.kind==='recording'?phrase.anchor:undefined)});phrase.notes=phrase.notes.slice(-80);this.matched++;
  }
  this.pending=pending;
  const sessions=new Map(voiceSessions(context.actions||[],context.time,context.period).map(s=>[s.first.key,s]));
  for(const [id,p] of this.phrases){
   if(p.recordingSession){
    const session=sessions.get(p.recordingSession);
    if(!session){this.phrases.delete(id);continue;}
    if(session.stop)p.end=Math.min(p.end,now+Math.max(0,800-(context.time-session.stop.time)));
   }
   if(now>p.end||p.anchor.sourceMs<Math.floor(context.time/context.period)*context.period&&!['guitar','drums'].includes(p.instrument))this.phrases.delete(id);
  }
  while(this.phrases.size>18)this.phrases.delete(this.phrases.keys().next().value);
  return [...this.phrases.values()];
 }
}
export function drawPianoSparks(canvas,phrases,now,{strength=1,reduceMotion=false,bloom=.65,grain=.12,grainSpeed=.2,threshold=.65,radius=1,layers=[],particleFrameLimit=6000,particleAmount=1,particleSpread=1,musicalParticleSize=1,guitarVisualSize=1.8,drumVisualSize=1.2,drumParticleAmount=.55,musicScale=1}={}){
 let finish=finishes.get(canvas);
 if(!phrases.length&&!layers.length){finish?.clear();return {active:0,rays:0,passes:0};}
 if(!finish){finish=new PianoFinish(canvas);finishes.set(canvas,finish);}
 canvas=finish.canvas;
 const size=Math.max(1,Math.min(1440,Math.round(canvas.getBoundingClientRect().width*Math.min(globalThis.devicePixelRatio||1,1.5))));
 const ctx=finish.begin(size);
 const wrap=canvas.closest?.('.dial-wrap');
 if(!ctx){wrap?.classList.remove('circle-composite');return {active:0,rays:0,passes:0};}
 // Compose the existing square canvases once, keeping their hit areas intact.
 // Their original pixels are restored immediately if the GPU context is lost.
 const bounds=canvas.getBoundingClientRect();
 for(const layer of layers){
  if(!layer||layer.hidden||!layer.width||!layer.height)continue;
  const box=layer.getBoundingClientRect();
  ctx.drawImage(layer,(box.left-bounds.left)*900/bounds.width,(box.top-bounds.top)*900/bounds.height,box.width*900/bounds.width,box.height*900/bounds.height);
 }
 wrap?.classList.toggle('circle-composite',layers.length>0);
 let rays=0,attack=0;
 const rayLimit=Math.max(1,Math.min(128,Math.floor(384/phrases.length)));
 ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
 // Soft emitted light without grey drop shadows. All positions stay attached
 // to the accepted source anchor. Sparks travel away from that fixed emitter,
 // never following the advancing playhead.
 for(const p of phrases){
  if(['guitar','drums','neutral'].includes(p.instrument))continue;
  const age=(now-p.at)/1000;if(age<0)continue;
  const latest=p.notes.at(-1),fade=clamp((p.end-now)/450),v=p.strength;
  const tint=musicColour(p);
  const base=(p.kind==='photo'?42:p.kind==='send'?32:p.kind==='typing'?28:p.kind==='recording'?47:29)*(0.7+v*.7)*strength;
  const spread=reduceMotion?1:1-Math.exp(-age*4);
  const r=base*(.3+.7*spread),a=p.anchor,growth=p.kind==='recording'?clamp(age/8):0;
  attack=Math.max(attack,growth*.7);
  ctx.globalAlpha=fade*(.68+.22*Math.exp(-age*2)+growth*.1);ctx.strokeStyle=tint;ctx.lineWidth=p.kind==='recording'?2.2+growth*1.4:p.kind==='audio'?2.4:1.8;
  ctx.setLineDash(a.exact?[]:[2,4]);ctx.beginPath();ctx.arc(a.x,a.y,r,0,TAU);ctx.stroke();ctx.setLineDash([]);
  if(Math.hypot(a.x-a.sourceX,a.y-a.sourceY)>1){ctx.globalAlpha=fade*.45;ctx.lineWidth=.8;ctx.beginPath();ctx.moveTo(a.sourceX,a.sourceY);ctx.lineTo(a.x,a.y);ctx.stroke();}
  ctx.globalAlpha=fade*.9;ctx.fillStyle=tint;ctx.beginPath();ctx.arc(a.x,a.y,2+v*1.4,0,TAU);ctx.fill();
  // One expanding impact ring per phrase, not another large circle per note.
  if(age<1.1&&!reduceMotion){ctx.globalAlpha=(1-age/1.1)*.85;ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(a.x,a.y,r+age*32*strength,0,TAU);ctx.stroke();}
  let phraseRays=0;
  for(let i=p.notes.length-1;i>=0;i--){
   const n=p.notes[i],t=(now-n.at)/1000,life=Math.min(2.4,n.duration+Math.min(n.release,.8)+.35);
   if(t<0||t>life)continue;
   attack=Math.max(attack,n.velocity*Math.exp(-t*7));
   const decay=(1-t/life)**1.5,opening=clamp(Math.log(n.cutoff/120)/Math.log(20000/120));
   const tone=musicColour({...n,instrument:p.instrument});
   for(let j=0;j<n.notes.length&&phraseRays<rayLimit;j++,phraseRays++,rays++){
    const pitch=clamp((n.notes[j]-36)/60);
    // Higher send notes rise on screen and expand farther out. Typing notes
    // inhabit the original ring; no extra packet ownership is implied.
    const angle=p.kind==='send'?Math.PI*.15-pitch*Math.PI*1.25:
      (n.anchor?.angle??a.angle)+(n.order??i)*2.39996+j*TAU/Math.max(3,n.notes.length);
    const recording=p.kind==='recording',origin=recording?(n.anchor||a):a;
    const travel=reduceMotion?0:(1-Math.exp(-t*(recording?2.4:3))),flight=reduceMotion?0:noteFlight(t,recording?2.4:3,p.instrument);
    const inside=p.kind==='typing',distance=recording?(3+pitch*6+flight*(30+24*pitch+30*n.velocity))*strength:inside?r*(.18+.55*pitch):r*.65+flight*(12+32*pitch+20*n.velocity)*strength;
    const x=origin.x+Math.cos(angle)*distance,y=origin.y+Math.sin(angle)*distance;
    ctx.strokeStyle=tone;ctx.fillStyle=tone;ctx.globalAlpha=fade*decay*(.7+.3*opening);
    ctx.lineWidth=(recording?2.4:n.hand==='left'?2.2:1.5)*(0.65+n.velocity)*strength*(1+growth*.3);
    if(inside){ctx.beginPath();ctx.arc(x,y,(2.5+3.5*n.velocity)*(1+travel)*strength,0,TAU);ctx.stroke();}
    else{
     const tail=(recording?9+22*n.velocity+10*opening:5+16*n.velocity+9*opening)*(1-travel*.35)*strength*(1+growth*.35);
     ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(angle)*tail,y+Math.sin(angle)*tail);ctx.stroke();
     ctx.beginPath();ctx.arc(x,y,(n.hand==='left'?2:1.25)*strength,0,TAU);ctx.fill();
    }
   }
   // Filter colour makes recording rings denser and more scalloped. This
   // follows the current sound filter observation, not microphone amplitude.
   const texture=Math.max(n.filter,n.effects??0);
   if(p.kind==='recording'&&n===latest&&texture>.02){
    ctx.globalAlpha=decay*fade*.55*texture;ctx.strokeStyle=tone;ctx.lineWidth=.8;ctx.beginPath();
    for(let k=0;k<=80;k++){const b=k/80*TAU,rr=r*(.86+.1*texture*Math.sin(b*12));const x=a.x+Math.cos(b)*rr,y=a.y+Math.sin(b)*rr;k?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.stroke();
   }
  }
 }
 ctx.restore();
 const mixed=phrases.some(p=>p.instrument==='drums')&&phrases.some(p=>p.instrument==='guitar');
 const maxParticles=Math.floor(particleFrameLimit/(mixed?2:1));
 const drumParticles=drawDrumParticles(ctx,phrases,now,{maxParticles,reduceMotion,particleAmount,drumVisualSize,drumParticleAmount,particleSpread,musicalParticleSize,musicScale});
 const guitarParticles=drawGuitarParticles(ctx,phrases,now,{maxParticles,reduceMotion,particleAmount,particleSpread,musicalParticleSize,guitarVisualSize,musicScale});
 drawInstrumentGlyphs(ctx,phrases,now,{reduceMotion,guitarVisualSize,drumVisualSize,particleDrums:particleAmount>0&&drumParticleAmount>0,scale:musicScale});
 finish.finish(now,{bloom,grain,grainSpeed,threshold,radius,attack,reduceMotion});
 return {active:phrases.length,rays,drumParticles,guitarParticles,passes:finish.passes,size,bloomSize:finish.small||0,renderer:finish.gl?'GPU':'Plain'};
}
