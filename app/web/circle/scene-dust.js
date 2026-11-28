import {RESPONSE_GLSL,responseUniforms,responseValue} from './musical-response.js';
import {guitarEmission} from './guitar-emission.js';
import {guitarParticleCount,guitarParticleLife,GUITAR_GRAIN_SCALE} from './guitar-particles.js';
import {musicRgb,musicWeight} from './music-style.js';
import {PIANO_FLIGHT_GLSL} from './piano-flight.js';
import {drumParticleCount,drumParticleLife,drumParticleAngle,drumParticleShape,drumVoiceOffset,DRUM_MOTION_GLSL,DRUM_TEXTURE_FOOTPRINT,DRUM_TEXTURE_GRAIN_SCALE} from './drum-particles.js';
import * as THREE from '/circle/vendor/three/three.module.min.js';
import {hash01,clamp} from './scene-geometry.js';
import {BAND_GLSL,bandUniforms} from './radial-band.js';
// Fixed slots, immutable origins and finite lives. The shader evaluates the
// path; there are no per-frame JS particle objects, physics or audio calls.
export const DUST_LIMIT=65536;
// One slot per pitch in every retained phrase/note/chord, rather than a
// decorative density budget. PianoSparks retains at most 18 × 80 × 16 pitches.
export const SPARK_LIMIT=18*80*16;
function unit(n){n=Math.imul((n>>>0)^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);return ((n^(n>>>16))>>>0)/4294967296;}
export function noteDustCount(note,kind,amount=1){return Math.round((kind==='typing'?140:kind==='photo'?600:kind==='recording'?360:390)*(.35+.65*clamp(note.velocity))*Math.max(1,note.notes.length)*amount);}
export function noteSparkCount(note){return note.notes.length;}
export const pitchLevel=midi=>clamp((midi-21)/87);
export function pitchAngle(midi,kind){
 // Chromatic spokes around the source; sending keeps its ascending fan.
 return kind==='send'?Math.PI*(.12+.76*pitchLevel(midi)):Math.PI/2-(midi%12)*Math.PI/6;
}
export function dustLife(note){return Math.min(4,Math.max(.65,note.duration+Math.min(note.release??0,1.5)+.65));}
// A brief source flash leaves the longer-lived note particles unobscured.
export function noteRingEnvelope(age){return age<0||age>=.42?0:Math.min(1,age/.025)*Math.pow(1-age/.42,1.6);}
const VERTEX=`uniform float crisp;attribute vec3 emitter;attribute vec4 launch;attribute vec4 shape;attribute vec4 expression;attribute vec4 noteEnvelope;attribute vec3 tint;
uniform float guitarScale;uniform float drumVisualScale;uniform float clock;uniform float depth;uniform float spread;uniform float pixels;uniform float calm;uniform float streaks;uniform float particleSize;uniform float performanceScale;
uniform float responseEnvelope;uniform float responsePitch;uniform float responseForward;uniform float responseTrails;
varying float vTrail;varying vec4 vTint;varying vec2 vAxis;varying float vWidth;
${DRUM_MOTION_GLSL}
${PIANO_FLIGHT_GLSL}
${BAND_GLSL}
${RESPONSE_GLSL}
void main(){
 float age=clock-launch.x,life=launch.y,t=clamp(age/life,0.,1.);
 float visible=step(0.,age)*(1.-step(life,age));
 vTrail=0.;vTint=vec4(0.);vAxis=vec2(1.,0.);vWidth=.06;
 if(visible<.5){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}
 float seed=launch.w,kind=shape.z,pitch=shape.x,velocity=shape.y;
 float angle=launch.z;float pitchWeight=1.+(pitch-.5)*.3*responsePitch;
 // Notes open into coherent curved fans. Shared handedness keeps a phrase
 // flowing together; seed controls how far each fine point travels along it.
 float opening=1.-exp(-max(0.,age)*mix(11.,1./max(.02,noteEnvelope.x),responseEnvelope));
 float radius=(8.+19.*velocity)*opening*spread;
 float travel=(.18+.82*pow(seed,.65))*(48.+118.*velocity)*(1.+expression.z*.25)
  *noteFlight(age-.035,mix(2.35,1.3,expression.z),noteEnvelope.w)*spread;
 if(kind<.5){radius*=.7;travel*=.28;}
 float handed=expression.w<.5?-1.:1.;
 float bend=handed*(.035+.055*seed+.035*expression.y)*(1.-exp(-max(0.,age)*1.7));
 // Keep the early fans coherent, then open their tips into a wider cloud.
 // A second fixed seed spreads the tail without changing the source or count.
 float late=smoothstep(.22,.82,t)*(1.-calm);
 bend+=(shape.w*2.-1.)*.14*late;
 bend*=mix(1.,.35,streaks);
 // Piano's last grains fan gently instead of nearly doubling their reach.
 travel*=1.+late*(.35+.55*seed)*mix(1.,.2,noteEnvelope.w);
 if(streaks>.5){
  // The one bright head follows actual pitch, never a random fan arm.
  float flight=noteFlight(age,3.+3.*pitch,noteEnvelope.w);
  radius=13.*opening;
  travel=(12.+32.*pitch+20.*velocity)*flight*1.35;
  bend=(pitch-.5)*.035*flight*(1.-calm);
 }
 // Sending still rises: its fans curve toward the upper half of the note.
 if(streaks<.5&&kind>1.5&&kind<2.5)angle=mix(angle,1.5707963,.35*(1.-exp(-max(0.,age)*2.)));
 bool drum=kind>5.5&&kind<6.5,guitar=kind>6.5;
 bool textureDrum=drum&&kind>6.1;
 float drumScale=min(1.,spread)*(.6+.38*sqrt(max(0.,spread)));
 float visualScale=drum?drumVisualScale*(textureDrum?${DRUM_TEXTURE_FOOTPRINT}:1.):guitar?guitarScale:1.;
 float front=0.;
 if(drum){
  // Tight filaments flow together first; the tip gradually opens like the
  // Piano dust. Staggered travel fills the path instead of a firework shell.
  float flight=max(0.,age-min(.1,life*.16)-shape.w*life*.16)*(1.-calm);
  radius=0.;travel=drumParticleReach(flight,velocity,seed,drumScale,t);
  bend=drumParticleBend(flight,t,shape.w,handed)*(.3+.7*seed)*(1.-calm);
  front=drumParticleLift(flight,velocity,seed,drumScale);
 }
 if(guitar){
  // Six launch points along one string keep the staggered attacks legible.
  radius=3.*opening*drumScale;
  travel=(16.+35.*velocity)*(.2+.8*seed)*(1.-exp(-max(0.,age)*5.))*drumScale*(1.+.5*late);
  bend=(handed*.07+(shape.w*2.-1.)*.38*late)*(1.-calm);
 }
 vec2 outward=vec2(cos(angle+bend),sin(angle+bend));
 vec3 originPoint=vec3(bandPoint(position.xy),position.z);
 vec3 p=originPoint+vec3(emitter.xy*performanceScale*visualScale,0.);
 float distance=(radius+travel)*pitchWeight*mix(1.,.18,calm)*performanceScale*visualScale;
 // Ease toward the available space, so outer-note clouds do not hit a hard
 // clipping edge. Their original source stays fixed throughout the flight.
 float along=dot(originPoint.xy,outward);
 float room=max(12.,-along+sqrt(max(0.,along*along+440.*440.-dot(originPoint.xy,originPoint.xy))));
 distance=room*(1.-exp(-distance/room));
 p.xy+=outward*distance;
 vec2 tangent=vec2(-outward.y,outward.x);
 p.xy+=tangent*sin(t*3.14159)*sin(age*1.3+seed*20.)*(.7+2.*expression.x)*spread*(1.-calm)*(1.-streaks)*(drum?.2:1.)*performanceScale;
 if(drum)p.z+=front*depth*sqrt(visualScale)*(textureDrum?sqrt(${DRUM_TEXTURE_FOOTPRINT}):1.)*mix(1.,.18,calm)*performanceScale;
 else p.z+=(sin(seed*33.)*radius*.65*performanceScale+distance*(.18+seed*.35)
  +(kind>.5&&kind<1.5?(pitch-.5)*42.*mix(spread,1.,streaks)*performanceScale:0.))*depth*mix(1.,.18,calm);
 // New effects change only released grains. Original source buffers stay fixed.
 if(streaks<.5){p.xy+=responseCurrent(p.xy,clock)*responseFlow*3.*sin(t*3.14159)*(1.-calm)*performanceScale;p.xy+=responseDisplace(p.xy)*smoothstep(.15,.4,age)*.22*performanceScale;}
 p.z+=responseForward*(16.+28.*velocity)*(1.-exp(-age*2.8))*depth*(1.-calm)*performanceScale;
 float fade=smoothstep(0.,.035,age)*(drum?1.-smoothstep(.48,1.,t):pow(1.-t,1.1));
 // Available duration/release shape the visual decay; no audio is scheduled.
 float envelope=smoothstep(0.,max(.008,noteEnvelope.x),age)*mix(1.,.72,1.-exp(-age*4.));
 envelope*=1.-smoothstep(noteEnvelope.y,noteEnvelope.y+max(.08,noteEnvelope.z),age);
 fade=mix(fade,min(1.,envelope)*smoothstep(0.,.025,age)*(1.-smoothstep(.9,1.,t)),responseEnvelope*.7);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 gl_PointSize=max(1.5,(.7+1.15*velocity+seed*.45+step(.92,seed)*.65)*pixels*particleSize*(1.+(.5-pitch)*.2*responsePitch)*(guitar?${GUITAR_GRAIN_SCALE}:textureDrum?${DRUM_TEXTURE_GRAIN_SCALE}:1.));
 // Grain size stays fixed through depth/travel. The host eases particleSize
 // down as phones join, independently of the tighter cloud footprint.
 vTint=vec4(tint+responseLighting(p.xy)*.35,fade*visible*(.28+.28*velocity+.14*expression.x)*mix(.7,1.,seed));
 if(drum)vTint.a*=.8*mix(emitter.z,1.,smoothstep(.1,.35,age));
 vAxis=vec2(1.,0.);vWidth=.06;
 if(streaks>.5){
  // Thin fading note strokes stay separate from the wider fine cloud.
  // Project the flight direction so the streak follows the 3D camera too.
  vec4 tip=projectionMatrix*modelViewMatrix*vec4(p+vec3(outward,0.),1.);
  vec2 axis=tip.xy/tip.w-gl_Position.xy/gl_Position.w;
  vAxis=normalize(vec2(axis.x,-axis.y)+vec2(.000001,0.));
  float span=(7.+13.*velocity+5.*expression.x)*(1.-t*.5)*mix(1.,.45,calm);
  gl_PointSize=span*pixels*performanceScale;
  vWidth=(.7+velocity*.65)/span;
  vTint.a=fade*visible*(.75+.25*velocity);
 }
 // A small selected subset leaves a short oriented grain trail, not a full-screen smear.
 // Dense repeated strums stay as compact grains instead of widening into
 // softened streaks. Piano/synth/drum trail controls retain their behavior.
 if(!guitar&&streaks<.5&&responseTrails>0.&&seed>1.-responseTrails*.2&&age>.04){
  vec4 tip=projectionMatrix*modelViewMatrix*vec4(p+vec3(outward,0.),1.);
  vec2 axis=tip.xy/tip.w-gl_Position.xy/gl_Position.w;vAxis=normalize(vec2(axis.x,-axis.y)+vec2(.000001,0.));
  float stretch=1.+responseTrails*4.*sin(t*3.14159);vWidth=.5/stretch;gl_PointSize*=stretch;vTrail=1.;
 }
 if(crisp>.5&&streaks<.5)gl_PointSize=max(1.,floor(gl_PointSize+.5));
 if(visible<.5)gl_Position=vec4(2.,2.,2.,1.);
}`;
const FRAGMENT=`uniform float bloomOnly;uniform float bloomCutoff;uniform float crisp;uniform float streaks;varying float vTrail;varying vec4 vTint;varying vec2 vAxis;varying float vWidth;
void main(){vec2 p=gl_PointCoord-.5;float core;
 if(streaks>.5){
  vec2 q=vec2(dot(p,vAxis),dot(p,vec2(-vAxis.y,vAxis.x)));
  float ends=(1.-smoothstep(.33,.49,abs(q.x)));
  core=(1.-smoothstep(vWidth*.35,vWidth,abs(q.y)))*ends;
  if(abs(q.x)>.49)discard;
 }else if(vTrail>.5){vec2 q=vec2(dot(p,vAxis),dot(p,vec2(-vAxis.y,vAxis.x)));float edge=max(.01,fwidth(q.y));core=(1.-smoothstep(vWidth-edge,vWidth+edge,abs(q.y)))*(1.-smoothstep(.3,.5,abs(q.x)));}else if(crisp>.5){core=1.;}else{float d=length(p)*2.;if(d>1.)discard;float aa=clamp(fwidth(d),.04,.25);core=1.-smoothstep(.25,.85+aa,d);}
 if(core<.005)discard;float glow=bloomOnly>.5?smoothstep(bloomCutoff,bloomCutoff+.12,dot(vTint.rgb*vTint.a,vec3(.2126,.7152,.0722)))*.6:1.;gl_FragColor=vec4(vTint.rgb,vTint.a*core*glow);}`;
export class SceneDust{
 constructor({streaks=false}={}){
  this.streaks=streaks;this.limit=streaks?SPARK_LIMIT:DUST_LIMIT;
  this.geometry=new THREE.BufferGeometry();this.cursor=0;this.seen=new Set();this.runs=[];this.epoch=0;
  for(const [name,size]of [['position',3],['emitter',3],['launch',4],['shape',4],['tint',3],['expression',4],['noteEnvelope',4]])this.geometry.setAttribute(name,new THREE.BufferAttribute(new Float32Array(this.limit*size),size).setUsage(THREE.DynamicDrawUsage));
  this.material=new THREE.ShaderMaterial({vertexShader:VERTEX,fragmentShader:FRAGMENT,transparent:true,depthWrite:false,depthTest:false,blending:THREE.AdditiveBlending,
   uniforms:{...bandUniforms(),...responseUniforms(),responseEnvelope:{value:0},responsePitch:{value:0},responseForward:{value:0},responseTrails:{value:0},bloomOnly:{value:0},bloomCutoff:{value:.65},crisp:{value:1},clock:{value:0},depth:{value:1},spread:{value:1},pixels:{value:1},calm:{value:0},streaks:{value:streaks?1:0},particleSize:{value:1},performanceScale:{value:1},guitarScale:{value:1.8},drumVisualScale:{value:1.2}}});
  this.points=new THREE.Points(this.geometry,this.material);this.points.frustumCulled=false;this.points.renderOrder=streaks?3:2;this.clear();
 }
 clear(){this.seen.clear();this.runs.length=0;this.cursor=0;this.geometry.setDrawRange(0,0);this.high=0;this.sparkSignature=null;}
 update(phrases,now,{particleFrameLimit=6000,performanceMusicScale=1,particleAmount=1,particleSpread=1,musicalParticleSize=1,guitarVisualSize=1.8,drumVisualSize=1.2,drumParticleAmount=.55,sceneDepth=1,quality=1,reduceMotion=false,...response}={}){
  if(!this.epoch)this.epoch=now;
  const budget=this.streaks?SPARK_LIMIT:Math.min(DUST_LIMIT,Math.max(4096,Math.round(16384*particleAmount*quality))),attrs=this.geometry.attributes;
  // Storage addresses stay fixed as phones join or the quality setting changes.
  // Only the number of resident grains changes. Accepted attacks keep their IDs.
  this.budget=budget;
  if(this.streaks){
   // Repack only when the live set changes. Original attack times and sources
   // remain fixed, so a chord arriving never restarts an earlier spark.
   const live=[];
   for(const phrase of phrases)for(const note of phrase.notes){
    if(phrase.instrument==='neutral'||phrase.instrument==='drums'||this.streaks&&phrase.instrument==='guitar')continue;
    const end=Math.min(phrase.end,note.at+Math.min(1.6,dustLife(note))*1000);
    if(now>=note.at&&now<end)live.push(phrase.id+'/'+(note.id??note.order??note.at));
   }
   const signature=live.join('|');
   if(signature!==this.sparkSignature){this.clear();this.sparkSignature=signature;}
  }
  let requested=0,written=0;const jobs=[],writeStart=this.cursor%this.limit;
  for(const phrase of phrases)for(const note of phrase.notes){
   if(phrase.instrument==='neutral'||this.streaks&&['drums','guitar'].includes(phrase.instrument))continue;
   const drum=phrase.instrument==='drums';
   const id=phrase.id+'/'+(note.id??note.order??note.at),age=(now-note.at)/1000,life=drum?drumParticleLife(note):phrase.instrument==='guitar'?guitarParticleLife(note):this.streaks?Math.min(1.6,dustLife(note)):dustLife(note);
   if(age<0||age>=life||now>=phrase.end||this.seen.has(id))continue;this.seen.add(id);
   const count=this.streaks?noteSparkCount(note):Math.min(4800,drum?drumParticleCount(note,particleAmount*drumParticleAmount*quality):phrase.instrument==='guitar'?guitarParticleCount(note,phrase.kind,particleAmount*quality):noteDustCount(note,phrase.kind,particleAmount*quality)*musicWeight(note));
   if(count>0){const desired=Math.max(1,Math.floor(count));jobs.push({phrase,note,id,life,desired});requested+=desired;}
  }
  // Admit new dust at a bounded rate. A quiet interval can fund one larger
  // attack, never several frames of catch-up. Pitch strokes have their own pool.
  const limit=Math.max(0,Math.floor(particleFrameLimit));
  if(!this.streaks){
   const elapsed=Math.max(0,now-(this.creditAt??now));
   this.credits=Math.min(limit,(this.credits??limit)+elapsed*limit*.003);
   this.creditAt=now;
  }
  const allowance=this.streaks?requested:Math.min(requested,budget,Math.floor(this.credits));
  let wanted=0;
  const pos=attrs.position.array,emitter=attrs.emitter.array,launch=attrs.launch.array,shape=attrs.shape.array,tint=attrs.tint.array,expression=attrs.expression.array,envelopes=attrs.noteEnvelope.array;
  for(const {phrase,note,id,life,desired}of jobs){
   wanted+=desired;
   const count=Math.floor(wanted*allowance/requested)-written;
   if(!count)continue;
   const colour=musicRgb({...note,instrument:phrase.instrument||note.instrument});
   const pluckSource=phrase.instrument==='guitar'?guitarEmission(phrase,note,responseValue(response,'responseGuitar')):null;
   const origin=pluckSource?.anchor||note.anchor||phrase.anchor,drum=phrase.instrument==='drums',kind=drum?(note.part==='texture'?6.2:6):phrase.instrument==='guitar'?7:({typing:0,photo:1,send:2,recording:3,audio:4,video:5}[phrase.kind]??0);
   const base=Math.floor(hash01(id)*4294967296),curl=hash01(phrase.id+'/curl'),arms=kind===0?5:7;
   const x=(origin.sourceX??origin.x)-450,y=450-(origin.sourceY??origin.y),at=(note.at-this.epoch)/1000;
   const duration=Math.min(life,Math.max(.05,(phrase.end-note.at)/1000)),end=Math.min(phrase.end,note.at+life*1000);
   const brightness=clamp(Math.log((note.cutoff||120)/120)/Math.log(20000/120)),filter=clamp(Math.max(note.filter||0,note.effects||0)),bass=note.hand==='left'?1:0;
   const first=this.cursor;
   for(let i=0;i<count;i++){
    const midi=note.notes[i%note.notes.length],pitch=this.streaks?pitchLevel(midi):clamp((midi-36)/60);
    const slot=this.cursor++%this.limit,j=slot*3,k=slot*4,seed=this.streaks?pitch:unit(base+Math.imul(i+1,2654435761));
    const angularSeed=unit(base+Math.imul(i+1,1597334677));
    const fanAngle=curl*Math.PI*2+(i%arms)/arms*Math.PI*2+(angularSeed-.5)*.24;
    const angle=drum?drumParticleAngle(note.part,angularSeed,i,-(origin.angle??0),unit(base)):phrase.instrument==='guitar'?-(origin.angle??0)+pluckSource.fan+(angularSeed-.5)*.26:this.streaks?pitchAngle(midi,phrase.kind):kind===2?Math.PI*.15+pitch*Math.PI*.8+(angularSeed-.5)*1.2:kind===1?(i%note.notes.length)/note.notes.length*Math.PI*2+(angularSeed-.5)*.5:fanAngle;
    const pluck=phrase.instrument==='guitar'?pluckSource.offset:0,pluckAxis=-(origin.angle??0)-Math.PI/2;
    pos[j]=x;pos[j+1]=y;pos[j+2]=6;
    if(drum){
     const form=drumParticleShape(note,i,seed,unit(base+Math.imul(i+1,2246822519))),voice=drumVoiceOffset(note.part);
     form.x+=voice.x;form.y+=voice.y;
     emitter[j]=Math.cos(pluckAxis)*form.x+Math.sin(pluckAxis)*form.y;
     emitter[j+1]=Math.sin(pluckAxis)*form.x-Math.cos(pluckAxis)*form.y;
     emitter[j+2]=['kick','tom'].includes(note.part)?1:.45;
    }else{const across=pluckSource?.across??0;emitter[j]=Math.cos(pluckAxis)*pluck+Math.sin(pluckAxis)*across;emitter[j+1]=Math.sin(pluckAxis)*pluck-Math.cos(pluckAxis)*across;emitter[j+2]=0;}
    launch[k]=at;launch[k+1]=duration;launch[k+2]=angle;launch[k+3]=seed;
    shape[k]=pitch;shape[k+1]=note.velocity;shape[k+2]=kind;shape[k+3]=unit(base+Math.imul(i+1,2246822519));
    tint[j]=colour[0];tint[j+1]=colour[1];tint[j+2]=colour[2];
    envelopes[k]=note.attack??(phrase.instrument==='synth'?.065:.018);envelopes[k+1]=note.duration??.3;envelopes[k+2]=note.release??.3;envelopes[k+3]=(phrase.instrument||note.instrument)==='piano'?1:0;
    expression[k]=brightness;expression[k+1]=filter;expression[k+2]=bass;expression[k+3]=curl;

   }
   written+=count;
   this.runs.push({first,after:this.cursor,end});
  }
  if(!this.streaks)this.credits-=written;
  this.high=Math.min(this.limit,this.cursor);
  if(written)for(const attribute of Object.values(attrs)){
   attribute.clearUpdateRanges();const n=attribute.itemSize;
   if(written>=this.limit)attribute.addUpdateRange(0,this.limit*n);
   else{const first=Math.min(written,this.limit-writeStart);attribute.addUpdateRange(writeStart*n,first*n);if(written>first)attribute.addUpdateRange(0,(written-first)*n);}
   attribute.needsUpdate=true;
  }
  // Ended/stopped phrases must not leave independent particles after clear.
  if(!phrases.length&&this.high)this.clear();
  while(this.seen.size>2048)this.seen.delete(this.seen.values().next().value);
  // One note's contiguous slots expire together. Trim expired or overwritten
  // runs without scanning individual grains, including across a ring wrap.
  let live=0,active=0,first=this.cursor,after=this.cursor;
  const oldest=this.cursor-budget;
  for(const run of this.runs){
   run.first=Math.max(run.first,oldest);
   if(run.end<=now||run.first>=run.after)continue;
   if(!live)first=run.first;
   after=run.after;
   this.runs[live++]=run;
   active+=run.after-run.first;
  }
  this.runs.length=live;
  const start=first%this.limit,span=after-first;
  if(start+span>this.limit&&!this.geometry.index){
   // A doubled index lets one draw cross the seam without visiting every
   // slot in the pool. Uint32 also keeps slot 65535 usable in WebGL2.
   const indices=new Uint32Array(this.limit*2);
   for(let i=0;i<this.limit;i++)indices[i]=indices[i+this.limit]=i;
   this.geometry.setIndex(new THREE.BufferAttribute(indices,1));
  }
  this.geometry.setDrawRange(active?start:0,active?span:0);
  const u=this.material.uniforms;u.clock.value=(now-this.epoch)/1000;u.depth.value=sceneDepth;u.spread.value=particleSpread;u.particleSize.value=this.streaks?1:musicalParticleSize;u.calm.value=reduceMotion?1:0;u.performanceScale.value=performanceMusicScale;u.guitarScale.value=guitarVisualSize;u.drumVisualScale.value=drumVisualSize;
  for(const key of ['responseEnvelope','responsePitch','responseForward','responseTrails'])u[key].value=reduceMotion?0:responseValue(response,key);
  return active;
 }
}
