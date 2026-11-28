import {kineticFlashShapes} from './kinetic-flashes.js';
import {musicColour,musicWeight,drumLife} from './music-style.js';
import {drumVoiceOrigin} from './drum-particles.js';
import {guitarEmission,guitarOrigin} from './guitar-emission.js';
const TAU=Math.PI*2,clamp=x=>Math.max(0,Math.min(1,x));
function activeGuitarStrings(phrase,now){
 const groups=new Map();let fallback=-Infinity;
 for(const n of phrase.notes){if(n.part!=='string'||n.at>now)continue;
  if(n.at-fallback>280)fallback=n.at;
  const key=Number.isFinite(n.sourceMs)?n.sourceMs:fallback;
  let group=groups.get(key);if(!group){group={first:n,last:null};groups.set(key,group);}
  if(now<n.at+Math.min(1.5,n.duration+.15)*1000)group.last=n;
 }
 return new Map([...groups.values()].filter(g=>g.last).map(g=>[g.last,g.first]));
}
// The same small drawing primitives can target the flat or 3D renderer.
export function instrumentGlyphs(phrases,now,{reduceMotion=false,particleDrums=false,responseGuitar=0,guitarVisualSize=1.8,drumVisualSize=1.2,scale:displayScale=1}={}){
 const shapes=kineticFlashShapes(phrases,now,{reduceMotion});let guitar=0,drums=0,direct=0,instrumentScale=1;
 const stroke=(path,width,colour,alpha)=>shapes.push({path,width:width*Math.sqrt(displayScale*instrumentScale),colour,alpha});
 const fill=(path,colour,alpha)=>shapes.push({path,fill:true,colour,alpha});
 for(const p of phrases){if(!['guitar','drums'].includes(p.instrument))continue;instrumentScale=p.instrument==='guitar'?guitarVisualSize:drumVisualSize;
  // One visible string per swipe; its six particle releases stay independent.
  const strings=p.instrument==='guitar'?activeGuitarStrings(p,now):null;
  if(p.instrument==='guitar'&&responseGuitar>0&&!strings.size&&now<p.end){
   const last=p.notes.filter(n=>n.at<=now).at(-1),strum=p.notes.filter(n=>n.part==='string'&&n.at<=now).at(-1);
   if(last&&strum&&now-last.at<2000){
    const emission=guitarEmission(p,strum,responseGuitar),a=emission.anchor,axis=(a.angle??0)+Math.PI/2,r=emission.length*.5*displayScale*instrumentScale;
    const x=a.sourceX??a.x,y=a.sourceY??a.y;stroke([-1,1].map(s=>({x:x+Math.cos(axis)*r*s,y:y+Math.sin(axis)*r*s})),1.2,musicColour({...last,instrument:'guitar'}),responseGuitar*.22*(1-(now-last.at)/2000));
   }
  }
  for(const n of p.notes){
   const age=(now-n.at)/1000,life=p.instrument==='drums'?drumLife(n):n.part==='string'?Math.min(1.5,n.duration+.15):.32;
   if(age<0||age>=life||now>=p.end)continue;
   if(n.part==='string'&&strings&&!strings.has(n))continue;
   const firstString=strings?.get(n)||n;
   const emission=p.instrument==='guitar'?guitarEmission(p,n,responseGuitar):null;
   const a=emission?.anchor||firstString.anchor||p.anchor,origin=emission?guitarOrigin(n.part==='string'?{...emission,offset:0,across:0}:emission,displayScale*instrumentScale):drumVoiceOrigin(a,n.part,displayScale*instrumentScale),x=origin.x,y=origin.y,velocity=clamp(n.velocity),weight=musicWeight(n),fade=(1-age/life)**1.5,colour=musicColour({...n,instrument:p.instrument});
   const axis=(a.angle??0)+Math.PI/2,along=(u,v)=>({x:x+(Math.cos(axis)*u-Math.sin(axis)*v)*displayScale*instrumentScale,y:y+(Math.sin(axis)*u+Math.cos(axis)*v)*displayScale*instrumentScale});
   const ring=(r,width,alpha,from=0,to=TAU)=>{const path=[];for(let i=0;i<=36;i++){const q=from+(to-from)*i/36;path.push({x:x+Math.cos(q)*r,y:y+Math.sin(q)*r});}stroke(path,width,colour,alpha);};
   if(p.instrument==='guitar'){
    guitar++;const string=n.part==='string',pitch=clamp(((string?firstString:n).notes[0]-36)/60),length=emission.length,path=[],amplitude=reduceMotion?0:(string?.65+2.1*velocity:1.6+6.4*velocity)*Math.exp(-age*5),build=n.progress||0;
    for(let i=0;i<=32;i++){const t=i/32,u=(t-.5)*length,v=Math.sin(Math.PI*t)*Math.sin(t*Math.PI*(2+Math.round(build*4))*2-age*(32+pitch*35))*amplitude;path.push(along(u,v));}
    const alpha=(1-age/life)**1.15*(string?.94+.06*Math.exp(-age*8):.72);
    if(n.part==='chop'){for(let i=0;i<path.length-2;i+=4)stroke(path.slice(i,i+3),1.8,colour,alpha);}
    else stroke(path,string?2.1+velocity*1.1:((n.part==='bass'?2.4:1.4)+velocity*1.1)*1.15,colour,alpha);
    continue;
   }
   drums++;if(n.trigger!=='accompaniment')direct++;if(particleDrums)continue;
   const scale=(.38+.62*weight)*(.9+velocity*.65),alpha=fade*(.12+.88*weight),t=reduceMotion?0:1-Math.exp(-age*12);
   if(n.part==='kick'){
    const r=(7+8*t)*scale,path=Array.from({length:32},(_,i)=>along(Math.cos(i/32*TAU)*r,Math.sin(i/32*TAU)*r));fill(path,colour,alpha*.9);
   }else if(n.part==='hat'){
    const span=(10+5*t)*scale;stroke([along(-span,0),along(span,0)],2.2*scale,colour,alpha);
    stroke([along(0,-5*scale),along(0,5*scale)],1.2*scale,colour,alpha*.7);
   }else if(n.part==='rim'){
    for(const side of [-1,1])stroke([along(side*7*scale,-8*scale),along(side*7*scale,8*scale)],2*scale,colour,alpha);
   }else if(n.part==='snare'){
    stroke([along(-17*scale,-5*scale),along(-6*scale,5*scale),along(0,-6*scale),along(7*scale,5*scale),along(17*scale,-5*scale)],3*scale,colour,alpha);
   }else if(n.part==='clap'){
    for(let i=-1;i<=1;i++)stroke([along(-10*scale,i*6*scale),along(10*scale,(i*8+t*3)*scale)],2*scale,colour,alpha*(i?.7:1));
   }else if(n.part==='tom'){
    const r=(8+t*6)*scale;fill([along(0,-r),along(r,0),along(0,r),along(-r,0)],colour,alpha);
   }
   else if(n.part==='cymbal'){
    for(let i=-3;i<=3;i++){const q=(a.angle??0)+i*.24,r=(10+23*t)*scale;stroke([{x:x+Math.cos(q)*4*displayScale*instrumentScale,y:y+Math.sin(q)*4*displayScale*instrumentScale},{x:x+Math.cos(q)*r*displayScale*instrumentScale,y:y+Math.sin(q)*r*displayScale*instrumentScale}],1.2*scale,colour,alpha*.8);}
   }else if(n.part==='bass'){
    const path=[];for(let i=0;i<=24;i++){const u=(i/24-.5)*38*scale;path.push(along(u,Math.sin(i/24*Math.PI*3)*4*scale));}stroke(path,1.8,colour,alpha);
   }else{for(let i=0;i<3;i++)stroke([along((i-1)*7,-2),along((i-1)*7,2)],1,colour,alpha*.6);}
   // Pan is a stereo position, shown as asymmetric motion; it is not a map heading.
   if(weight>.5&&Math.abs(n.pan||0)>.12)stroke([along(0,0),along(n.pan*18*scale,0)],.6,colour,alpha*.45);
  }
 }
 return {shapes,guitar,drums,direct};
}
export function drawInstrumentGlyphs(ctx,phrases,now,options){const result=instrumentGlyphs(phrases,now,options);ctx.save();ctx.lineCap='round';ctx.lineJoin='round';for(const s of result.shapes){ctx.strokeStyle=ctx.fillStyle=s.colour;ctx.globalAlpha=s.alpha;ctx.lineWidth=s.width||1;ctx.beginPath();s.path.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));if(s.fill){ctx.closePath();ctx.fill();}else ctx.stroke();}ctx.restore();return result;}
