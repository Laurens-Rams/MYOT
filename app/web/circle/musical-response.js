import {bandPoint} from './radial-band.js';
import {cubicPoint,clamp,hash01} from './scene-geometry.js';
import {musicColour,musicRgb} from './music-style.js';
export const responseSpecs=[
 ['responseGather','Gather nearby grains',.35],['responseEnvelope','Note attack & decay',.5],
 ['responseLight','Musical light pool',.35],['responseFlow','Natural grain flow',.25],
 ['responseConnection','Light along source connection',.65],['responsePitch','Pitch character',.25],
 ['responseGuitar','Guitar phrase continuity',.6],['responseTyping','Typing tension & release',.4],
 ['responseHandover','Instrument grain handover',.3],['responseForward','Musical forward depth',.35],
 ['responseTrails','Short grain trails',.12]
];
export const responseDefaults={responseEnabled:true,...Object.fromEntries(responseSpecs.map(([k,,v])=>[k,v]))};
export function responseSettings(v={}){return {responseEnabled:v.responseEnabled!==false,...Object.fromEntries(responseSpecs.map(([k,,d])=>[k,Number.isFinite(v[k])?clamp(v[k]):d]))};}
export const responseValue=(v,k)=>v.responseEnabled===false?0:v[k]??responseDefaults[k]??0;
// Bounded analytic fields, evaluated only on free grains. Source marks stay put.
export const RESPONSE_GLSL=`uniform vec4 responseFields[4];uniform vec3 responseColours[4];
uniform float responseGather;uniform float responseLight;uniform float responseFlow;
uniform float responseLightLevels[4];
vec2 responseDisplace(vec2 p){vec2 d=vec2(0.);float weight=0.;if(responseGather<=0.)return d;
 for(int i=0;i<4;i++){vec2 delta=responseFields[i].xy-p;float r=max(1.,responseFields[i].z);
  float w=pow(max(0.,1.-length(delta)/r),1.25)*responseFields[i].w*responseGather*2.8;
  d+=delta*w;weight+=w;
 }return d*min(1.,.82/max(.001,weight));}
float responseGatherPresence(vec2 p){float a=0.;if(responseGather<=0.)return a;
 for(int i=0;i<4;i++){float d=length(p-responseFields[i].xy)/max(1.,responseFields[i].z);
  a=max(a,max(0.,1.-d)*responseFields[i].w*responseGather*2.5);
 }return min(.85,a);}
vec3 responseLighting(vec2 p){vec3 c=vec3(0.);if(responseLight<=0.)return c;
 for(int i=0;i<4;i++){float r=max(1.,responseFields[i].z),d=length(p-responseFields[i].xy)/r;
  c+=responseColours[i]*pow(max(0.,1.-d),1.5)*responseLightLevels[i]*responseLight*1.5;
 }return min(c,vec3(.8));}
// Curl of a small smooth stream function: bounded shared currents, no solver.
vec2 responseCurrent(vec2 p,float t){float x=p.x*.013,y=p.y*.017;
 return vec2(.7*cos(y+t*.23)*sin(x+t*.17)+.3*cos(x+y-t*.11),
 -.7*cos(x+t*.17)*sin(y+t*.23)-.3*cos(x+y-t*.11));}
`;
export const responseUniforms=()=>({responseFields:{value:new Float32Array(16)},responseLightLevels:{value:new Float32Array(4)},responseColours:{value:new Float32Array(12)},responseGather:{value:0},responseLight:{value:0},responseFlow:{value:0}});
export function applyResponse(material,frame,v,calm=false,gatherGain=1){const u=material.uniforms;
 u.responseFields.value=frame.fields;u.responseLightLevels.value=frame.lightLevels;u.responseColours.value=frame.colours;
 u.responseGather.value=calm?0:responseValue(v,'responseGather')*gatherGain;u.responseLight.value=responseValue(v,'responseLight');u.responseFlow.value=calm?0:responseValue(v,'responseFlow');}
export function matchedConnection(note,ops=[]){
 if(note.trigger==='accompaniment')return null;
 const ids=new Set(note.packetIds||[]),service=note.service==='maps'?'google_maps':note.service;
 if(!ids.size&&(!service||note.flow==null||!Number.isFinite(note.sourceMs)))return null;
 let best=null,delta=Infinity;
 for(const op of ops){if(op.type!=='curve'||!(op.point.opacity>0))continue;const p=op.point,ex=p.exchange;if(!ex)continue;
  const bursts=[ex.from,ex.to];
  for(let side=0;side<2;side++){const b=bursts[side];if(!b)continue;
   const exact=ids.size>0&&b.packets?.some(packet=>ids.has(packet[1])&&(note.flow==null||String(packet[2])===String(note.flow)));
   const gap=Number.isFinite(note.sourceMs)?Math.max(0,b.start-(note.sourceEndMs??note.sourceMs),note.sourceMs-b.end):Infinity;
   const windowMatch=!ids.size&&service&&b.service===service&&note.flow!=null&&String(b.flow)===String(note.flow)&&gap<=120;
   const score=exact?(Number.isFinite(gap)?gap:0):gap;
   if((exact||windowMatch)&&score<delta){best={curve:p.curve.map(q=>({...q})),widths:[...p.widths],side,fromUp:ex.from.direction==='up',toUp:ex.to.direction==='up',ink:p.ink};delta=score;}
  }
 }return best;
}
export const connectionLightLife=1.05;
export function connectionPath(link,age){const progress=clamp(age/connectionLightLife),head=link.side?1-progress:progress;
 const lift=34+Math.min(42,Math.hypot(link.curve[3].x-link.curve[0].x,link.curve[3].y-link.curve[0].y)*.13);
 return Array.from({length:9},(_,i)=>{const t=clamp(head+(link.side?1:-1)*i/8*.24),p=cubicPoint(link.curve,t,lift);p.z+=(link.fromUp?5:0)*(1-t)+(link.toUp?5:0)*t+1;return p;});}
// Bounded source events. No timers, audio writes, packet changes or synthetic notes.
const smooth=(lo,hi,x)=>{const t=clamp((x-lo)/(hi-lo));return t*t*(3-2*t);};
export function sourceResponse(age,velocity=1){const strength=Math.sqrt(clamp(velocity));return {
 gather:smooth(0,.24,age)*(1-smooth(.36,1.15,age))*strength,
 light:smooth(0,.035,age)*Math.pow(1-smooth(.12,1.35,age),1.5)*strength
};}
// CPU mirror for measurable motion checks; GPU evaluates this for existing grains.
export function attractionOffset(p,fields,amount){let x=0,y=0,total=0;for(let i=0;i<4;i++){
 const k=i*4,dx=fields[k]-p.x,dy=fields[k+1]-p.y,r=Math.max(1,fields[k+2]);
 const w=Math.pow(Math.max(0,1-Math.hypot(dx,dy)/r),1.25)*fields[k+3]*amount*2.8;x+=dx*w;y+=dy*w;total+=w;
 }const scale=Math.min(1,.82/Math.max(.001,total));return {x:x*scale,y:y*scale};}
export class MusicalResponse{
 constructor(){this.reset();}
 reset(){this.seen=new Set();this.events=[];this.typing=null;this.interactionAt=-Infinity;this.last=null;this.handover=null;this.lastOps=null;this.fields=new Float32Array(16);this.lightLevels=new Float32Array(4);this.colours=new Float32Array(12);}
 frame(phrases,now,ops,v={},band=null,calm=false){
  const fresh=[];for(const p of phrases)for(const n of p.notes){const id=p.id+'/'+(n.id??n.order??n.at);if(n.at>now||now-n.at>1500||this.seen.has(id))continue;
   this.seen.add(id);fresh.push({p,n,id});}
  fresh.sort((a,b)=>a.n.at-b.n.at);
  for(const {p,n,id}of fresh){const a=n.anchor||p.anchor;if(!a)continue;const origin={x:a.sourceX??a.x,y:a.sourceY??a.y},instrument=p.instrument||n.instrument||'piano';
   if(!this.last||n.at>=this.last.at){
   if(this.last&&(this.last.instrument!==instrument||this.last.service&&n.service&&this.last.service!==n.service)&&n.at-this.last.at<2500)this.handover={from:this.last.origin,to:origin,fromColour:this.last.rgb,toColour:musicRgb({...n,instrument}),at:n.at,instrument};
   this.last={instrument,service:n.service,origin,at:n.at,rgb:musicRgb({...n,instrument})};
   }
   this.events.push({id,origin,at:n.at,colour:musicColour({...n,instrument}),rgb:musicRgb({...n,instrument}),strength:clamp(n.velocity??.5)* (n.trigger==='accompaniment'?.35:1),link:matchedConnection(n,ops),note:n});
   const kind=n.kind||p.kind;
   if(['typing','send','photo'].includes(kind)){if(n.at<this.interactionAt)continue;this.interactionAt=n.at;}
   if(kind==='typing'){
    if(!this.typing||this.typing.releaseAt||n.at>this.typing.until)this.typing={origin,at:n.at,colour:musicColour({...n,instrument}),progress:0};
    this.typing.progress=clamp(n.progress||0);this.typing.until=n.at+Math.min(2200,Math.max(650,((n.duration??.3)+(n.release??.3))*1000));
   }else if(['send','photo'].includes(kind)&&this.typing&&!this.typing.releaseAt){this.typing.releaseAt=n.at;this.typing.sent=true;}
  }
  while(this.seen.size>2048)this.seen.delete(this.seen.values().next().value);
  this.events=this.events.filter(e=>now-e.at<1400).slice(-24);
  // A note can arrive one feed tick before its packet geometry. Retry only when
  // that geometry changes, preserving the note's original clock and source.
  if(this.lastOps!==ops){for(const e of this.events)if(!e.link&&now-e.at<650)e.link=matchedConnection(e.note,ops);this.lastOps=ops;}
  if(this.typing&&!this.typing.releaseAt&&now>this.typing.until){this.typing.releaseAt=this.typing.until;this.typing.sent=false;}
  if(this.typing?.releaseAt&&now-this.typing.releaseAt>900)this.typing=null;
  if(this.handover&&now-this.handover.at>1100)this.handover=null;
  this.fields.fill(0);this.colours.fill(0);this.lightLevels.fill(0);
  // Merge repeated notes at one source: light/pull renew without four stacked pools.
  const sources=[];
  for(const e of this.events){const q=bandPoint(e.origin,band),level=sourceResponse((now-e.at)/1000,e.strength);
   if(level.gather+level.light<.001)continue;
   let source=sources.find(p=>Math.hypot(p.x-q.x,p.y-q.y)<28);
   if(source){source.gather=Math.max(source.gather,level.gather);source.light=Math.max(source.light,level.light);}
   else sources.push({x:q.x,y:q.y,...level,rgb:e.rgb});
  }
  sources.sort((a,b)=>Math.max(b.gather,b.light)-Math.max(a.gather,a.light));
  sources.slice(0,4).forEach((s,i)=>{this.fields.set([s.x-450,450-s.y,160,s.gather],i*4);this.lightLevels[i]=s.light;this.colours.set(s.rgb,i*3);});
  const shapes=[];let highlights=0;
  if(responseValue(v,'responseConnection')>0)for(const e of this.events.slice(-8)){
   const age=(now-e.at)/1000;if(!e.link||age>=connectionLightLife)continue;
   const amount=responseValue(v,'responseConnection'),path=connectionPath(e.link,calm?0:age),fade=1-smooth(.65,connectionLightLife,age),width=1.8+Math.min(4,e.link.widths[e.link.side]||1)*.45;
   // Broad app-coloured shoulder plus a bright musical core, rendered above grains.
   shapes.push({path,width:width*2.8,colour:e.link.ink,alpha:fade*amount*.3,band:true,overlay:true});
   shapes.push({path,width:width*(.7+.7*amount),colour:e.colour,alpha:fade*Math.sqrt(amount)*.95,band:true,overlay:true});
   shapes.push({dot:path[0],size:width*(.6+.6*amount),colour:e.colour,alpha:fade*Math.sqrt(amount),band:true,overlay:true});highlights++;
  }
  const t=this.typing;
  if(t&&responseValue(v,'responseTyping')>0){const q=bandPoint(t.origin,band),released=t.releaseAt?clamp((now-t.releaseAt)/900):0;
   const r=calm?12:12+12*(1-t.progress)+(t.sent?released*24:released*5),alpha=(1-released)*responseValue(v,'responseTyping')*.7;
   for(let j=0;j<2;j++){const path=[];for(let i=0;i<=22;i++){const a=(j*.55+i/22*.7)*Math.PI*2+(calm?0:(now-t.at)*.00035);path.push({x:q.x+Math.cos(a)*r,y:q.y+Math.sin(a)*r,z:12});}shapes.push({path,width:.8,colour:t.colour,alpha});}
  }
  const h=this.handover;
  if(h&&!calm&&responseValue(v,'responseHandover')>0){const t=clamp((now-h.at)/1100),s=t*t*(3-2*t),a=bandPoint(h.from,band),b=bandPoint(h.to,band);
   const colour='#'+h.fromColour.map((x,i)=>Math.round((x+(h.toColour[i]-x)*s)*255).toString(16).padStart(2,'0')).join('');
   for(let i=0;i<32;i++){const seed=hash01(i+'/handover'),angle=i*2.39996;
    const radius=(h.instrument==='guitar'?20:12)*Math.sqrt(seed),tx=Math.cos(angle)*radius*(h.instrument==='guitar'?2:1),ty=Math.sin(angle)*radius*(h.instrument==='guitar'?.12:1);
    const x=a.x+(b.x-a.x)*s+tx+Math.sin(t*Math.PI)*Math.sin(angle)*18,y=a.y+(b.y-a.y)*s+ty;
    shapes.push({dot:{x,y,z:20+Math.sin(Math.PI*t)*22},size:.75,colour,alpha:Math.sin(Math.PI*t)*responseValue(v,'responseHandover')});}
  }
  return {fields:this.fields,lightLevels:this.lightLevels,pools:Math.min(4,sources.length),highlights,colours:this.colours,shapes,events:this.events.length,typing:!!this.typing,handover:!!this.handover};
 }
}
