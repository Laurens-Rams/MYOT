import {musicColour,musicWeight} from './music-style.js';
const TAU=Math.PI*2,clamp=x=>Math.max(0,Math.min(1,x));
// Keep the teal texture close to its packet, with finer grains in both views.
export const DRUM_TEXTURE_FOOTPRINT=.35,DRUM_TEXTURE_GRAIN_SCALE=.75;
// A small, stable kit around the accepted source: voices separate without
// inventing a different packet time or moving a hit after it has appeared.
const voicePlaces={kick:[-42,8],snare:[38,12],hat:[-12,-44],clap:[70,-26],tom:[-72,-24],rim:[42,-55],cymbal:[0,49],bass:[-42,54],texture:[65,50]};
export function drumVoiceOffset(part){const [x,y]=voicePlaces[part]||voicePlaces.texture;return {x,y};}
export function drumVoiceOrigin(anchor,part,scale=1){
 const o=drumVoiceOffset(part),axis=(anchor.angle??0)+Math.PI/2;
 return {x:(anchor.sourceX??anchor.x)+(Math.cos(axis)*o.x-Math.sin(axis)*o.y)*scale,y:(anchor.sourceY??anchor.y)+(Math.sin(axis)*o.x+Math.cos(axis)*o.y)*scale};
}
// Finite envelopes for accepted hits; no new drum or traffic detection here.
export const drumParticleLife=n=>({kick:1.1,snare:.85,hat:.48,clap:.8,tom:1,rim:.6,cymbal:1.35,bass:1.15,texture:.8})[n.part]||.8;
export const drumParticleCount=(n,amount=1)=>Math.round((({kick:460,snare:430,hat:220,clap:400,tom:440,rim:230,cymbal:650,bass:380,texture:260})[n.part]||300)*(.35+.65*clamp(n.velocity))*amount*musicWeight(n));
export function drumParticleShape(note,index,u,v){
 const scale=(.7+.3*musicWeight(note))*(.85+.5*clamp(note.velocity));let x=0,y=0;
 const jitter=(v-.5)*7;
 switch(note.part){
  case 'kick':{const r=(index%5===0?26:24*Math.sqrt(u)),a=v*TAU;x=Math.cos(a)*r;y=Math.sin(a)*r;break;}
  case 'hat':if(index%4){x=(u-.5)*48;y=jitter;}else{x=jitter;y=(u-.5)*22;}break;
  case 'snare':{const p=[[-26,-7],[-13,7],[0,-8],[13,7],[26,-7]],t=u*4,i=Math.min(3,Math.floor(t)),f=t-i;x=p[i][0]+(p[i+1][0]-p[i][0])*f;y=p[i][1]+(p[i+1][1]-p[i][1])*f+jitter;break;}
  case 'clap':x=(u-.5)*42;y=(index%3-1)*12+jitter;break;
  case 'tom':x=(u*2-1)*27;y=(v*2-1)*(27-Math.abs(x));break;
  case 'rim':x=(index%2?1:-1)*11+jitter;y=(u-.5)*36;break;
  case 'cymbal':{const a=(index%7-3)*.25,r=5+35*u;x=Math.cos(a)*r;y=Math.sin(a)*r+jitter;break;}
  case 'bass':x=(u-.5)*52;y=Math.sin(u*Math.PI*3)*7+jitter;break;
  default:x=(index%3-1)*12+jitter;y=(u-.5)*9;
 }
 return {x:x*scale,y:y*scale};
}
export function drumParticleAngle(part,seed,index,axis=0,hitSeed=.5){
 // Loose curved streams leave the original particle shape. Kick retains the
 // earlier airy radial release; other voices have three neighbouring streams.
 const rotation=axis+hitSeed*TAU;
 if(part==='kick')return rotation+seed*TAU;
 return rotation+(index%3-1)*.66+(seed-.5)*.32;
}
export const drumParticleFlight=(age,life,seed)=>Math.max(0,age-Math.min(.1,life*.16)-seed*life*.16);
export const drumSpreadScale=spread=>Math.min(1,Math.max(0,spread))*(.6+.38*Math.sqrt(Math.max(0,spread)));
const smooth=(lo,hi,x)=>{const t=clamp((x-lo)/(hi-lo));return t*t*(3-2*t);};
export const drumTailOpening=t=>smooth(.2,.85,t);
export const drumParticleReach=(age,velocity,seed,spread=1,life=1)=>(20+55*velocity)*(.12+.88*seed**1.2)*(1-Math.exp(-Math.max(0,age)*3.8))*drumSpreadScale(spread)*(1+.28*drumTailOpening(age/life));
export const drumParticleLift=(age,velocity,seed,spread=1)=>(24+95*velocity)*(.2+.8*seed)*(1-Math.exp(-Math.max(0,age)*4))*drumSpreadScale(spread);
export const drumParticleBend=(age,life,seed,handed=1)=>handed*.5*(1-Math.exp(-Math.max(0,age)*3))+(seed*2-1)*.9*drumTailOpening(age/life);
export const drumParticleFade=(age,life)=>smooth(0,.035,age)*(1-smooth(.48,1,age/life));
// Same path functions for the GPU cloud. Expansion happens late and particles
// occupy different distances along the curve, avoiding an expanding shell.
export const DRUM_MOTION_GLSL=`
float drumTailOpening(float t){return smoothstep(.2,.85,t);}
float drumParticleReach(float age,float velocity,float seed,float scale,float t){
 return (20.+55.*velocity)*(.12+.88*pow(seed,1.2))*(1.-exp(-max(0.,age)*3.8))*scale*(1.+.28*drumTailOpening(t));
}
float drumParticleLift(float age,float velocity,float seed,float scale){
 return (24.+95.*velocity)*(.2+.8*seed)*(1.-exp(-max(0.,age)*4.))*scale;
}
float drumParticleBend(float age,float t,float seed,float handed){
 return handed*.5*(1.-exp(-max(0.,age)*3.))+(seed*2.-1.)*.9*drumTailOpening(t);
}
`;
export function particleSeed(n){n=Math.imul((n>>>0)^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);return ((n^(n>>>16))>>>0)/4294967296;}
// The flat fallback retains a bounded cloud too; Piano's original 2D drawing
// is unchanged. 3D adds positive depth, lifting these short fans off the plane.
export function drawDrumParticles(ctx,phrases,now,{maxParticles=6000,particleAmount=1,particleSpread=1,musicalParticleSize=1,drumVisualSize=1.2,drumParticleAmount=.55,musicScale=1,reduceMotion=false}={}){
 if(particleAmount<=0)return 0;
 const jobs=[];let requested=0;
 for(const p of phrases)if(p.instrument==='drums')for(const n of p.notes){const age=(now-n.at)/1000,life=drumParticleLife(n);if(age<0||age>=life||now>=p.end)continue;
  const count=drumParticleCount(n,particleAmount*drumParticleAmount);jobs.push({p,n,age,life,count});requested+=count;
 }
 const density=Math.min(1,maxParticles/Math.max(1,requested));let drawn=0;
 ctx.save();ctx.globalCompositeOperation='lighter';
 for(const {p,n,age,life,count}of jobs){
  const footprint=drumVisualSize*musicScale*(n.part==='texture'?DRUM_TEXTURE_FOOTPRINT:1),a=n.anchor||p.anchor,{x,y}=drumVoiceOrigin(a,n.part,footprint),fade=drumParticleFade(age,life),velocity=clamp(n.velocity);
  ctx.fillStyle=musicColour({...n,instrument:'drums'});
  const key=String(n.id??n.at);let hash=0;for(let j=0;j<key.length;j++)hash=Math.imul(hash,31)+key.charCodeAt(j);
  for(let j=0;j<Math.floor(count*density);j++){
   const seed=particleSeed(hash+Math.imul(j+1,2654435761)),tailSeed=particleSeed(hash+Math.imul(j+1,2246822519)),flight=reduceMotion?0:drumParticleFlight(age,life,tailSeed),angle=drumParticleAngle(n.part,particleSeed(hash+Math.imul(j+1,1597334677)),j,a.angle??0,particleSeed(hash))+(reduceMotion?0:drumParticleBend(flight,life,tailSeed,particleSeed(hash)<.5?-1:1));
   const raw=drumParticleReach(flight,velocity,seed,particleSpread,life)*(reduceMotion?.18:1)*footprint;
   const dx=Math.cos(angle),dy=Math.sin(angle),along=(x-450)*dx+(y-450)*dy,room=Math.max(12,-along+Math.sqrt(Math.max(0,along*along+440*440-(x-450)**2-(y-450)**2))),distance=room*(1-Math.exp(-raw/room));
   const form=drumParticleShape(n,j,seed,tailSeed),axis=(a.angle??0)+Math.PI/2,ox=Math.cos(axis)*form.x-Math.sin(axis)*form.y,oy=Math.sin(axis)*form.x+Math.cos(axis)*form.y;
   const formGain=['kick','tom'].includes(n.part)?1:.45+.55*smooth(.1,.35,age);
   ctx.globalAlpha=fade*(.4+.28*velocity)*(.7+.3*seed)*.8*formGain;const radius=(.55+.55*velocity+seed*.22)*musicalParticleSize*(n.part==='texture'?DRUM_TEXTURE_GRAIN_SCALE:1);
   ctx.beginPath();ctx.arc(x+ox*footprint+dx*distance,y+oy*footprint+dy*distance,radius,0,TAU);ctx.fill();drawn++;
  }
 }
 ctx.restore();return drawn;
}
