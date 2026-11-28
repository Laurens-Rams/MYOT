import {guitarEmission,guitarOrigin} from './guitar-emission.js';
import {musicColour,musicWeight} from './music-style.js';
import {hash01} from './scene-geometry.js';
import {particleSeed,drumSpreadScale} from './drum-particles.js';

const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
// Strong strums arrive at higher velocities than typical piano notes. Keep
// their individual grains similarly fine in both renderers, without shrinking
// the six-string shape, spread or attack timing.
export const GUITAR_GRAIN_SCALE=.65;
// A strum clears sooner than a sustained piano cloud. Audio duration and the
// six real attack times are unchanged; this only bounds the decorative grains.
export const guitarParticleLife=n=>Math.min(1.6,Math.max(.65,.55+(n.duration??.3)*.5+Math.min(n.release??0,.6)*.25));
export const guitarParticleCount=(n,kind,amount=1)=>Math.min(4800,
 Math.round((kind==='typing'?140:kind==='photo'?600:kind==='recording'?360:390)*(.35+.65*clamp(n.velocity))*Math.max(1,n.notes.length)*amount)*.18*musicWeight(n));

// The bounded flat cloud follows the same six origins, attack clock and fan
// geometry as 3D. No synthetic notes, timers or extra animation loop.
export function drawGuitarParticles(ctx,phrases,now,{maxParticles=6000,particleAmount=1,particleSpread=1,musicalParticleSize=1,guitarVisualSize=1.8,musicScale=1,reduceMotion=false}={}){
 if(particleAmount<=0)return 0;
 const jobs=[];let requested=0;
 for(const p of phrases)if(p.instrument==='guitar')for(const n of p.notes){
  const age=(now-n.at)/1000,life=guitarParticleLife(n);
  if(age<0||age>=life||now>=p.end)continue;
  const count=guitarParticleCount(n,p.kind,particleAmount);jobs.push({p,n,age,life,count});requested+=count;
 }
 const density=Math.min(1,maxParticles/Math.max(1,requested));let drawn=0;
 ctx.save();ctx.globalCompositeOperation='lighter';
 for(const {p,n,age,life,count}of jobs){
  const emission=guitarEmission(p,n),footprint=musicScale*guitarVisualSize,a=emission.anchor,origin=guitarOrigin(emission,footprint);
  const velocity=clamp(n.velocity),late=reduceMotion?0:smooth(.22,.82,age/life),opening=1-Math.exp(-age*11);
  const id=p.id+'/'+(n.id??n.order??n.at),base=Math.floor(hash01(id)*4294967296),handed=hash01(p.id+'/curl')<.5?-1:1;
  ctx.fillStyle=musicColour({...n,instrument:'guitar'});
  const brightness=clamp(Math.log((n.cutoff||120)/120)/Math.log(20000/120));
  for(let i=0;i<Math.floor(count*density);i++){
   const seed=particleSeed(base+Math.imul(i+1,2654435761)),angular=particleSeed(base+Math.imul(i+1,1597334677)),tail=particleSeed(base+Math.imul(i+1,2246822519));
   const bend=reduceMotion?0:handed*.07+(tail*2-1)*.38*late;
   const angle=(a.angle??0)-emission.fan-(angular-.5)*.26-bend;
   const raw=(3*opening+(16+35*velocity)*(.2+.8*seed)*(1-Math.exp(-age*5))*(1+.5*late))*drumSpreadScale(particleSpread)*footprint*(reduceMotion?.18:1);
   const dx=Math.cos(angle),dy=Math.sin(angle),along=(origin.x-450)*dx+(origin.y-450)*dy,room=Math.max(12,-along+Math.sqrt(Math.max(0,along*along+440*440-(origin.x-450)**2-(origin.y-450)**2)));
   const distance=room*(1-Math.exp(-raw/room));
   const fade=smooth(0,.035,age)*Math.pow(1-age/life,1.1);
   ctx.globalAlpha=fade*(.28+.28*velocity+.14*brightness)*(.7+.3*seed);
   const size=Math.max(.65,(.7+1.15*velocity+seed*.45+(seed>=.92?.65:0))*musicalParticleSize*GUITAR_GRAIN_SCALE);
   ctx.fillRect(origin.x+dx*distance-size/2,origin.y+dy*distance-size/2,size,size);drawn++;
  }
 }
 ctx.restore();return drawn;
}
