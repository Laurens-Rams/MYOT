import {musicColour} from './music-style.js';
import {fitNoteRing} from './viewport-layout.js';
const clamp=x=>Math.max(0,Math.min(1,x));
// The original flat Piano drawing expressed as small primitives. The 3D view
// projects only their anchors, so these familiar circles stay round on top.
export function pianoRings(phrases,now,{strength=1,reduceMotion=false,project=p=>p,keepInView=false}={}){
 const shapes=[],noteLimit=Math.max(1,Math.min(128,Math.floor(384/Math.max(1,phrases.length))));
 for(const p of phrases){if(['guitar','drums','neutral'].includes(p.instrument))continue;
  const age=(now-p.at)/1000;if(age<0||now>=p.end)continue;
  const v=p.strength,fade=clamp((p.end-now)/450),rawBase=({photo:42,send:32,typing:28,recording:47}[p.kind]??29)*(.7+v*.7)*strength;
  const projected=project(p.anchor),fit=keepInView?fitNoteRing(projected,rawBase+35.2*strength):{...projected,scale:1},localStrength=strength*fit.scale,base=rawBase*fit.scale,r=base*(.3+.7*(reduceMotion?1:1-Math.exp(-age*4))),growth=p.kind==='recording'?clamp(age/8):0,a=fit,colour=musicColour(p);
  const circle=(x,y,r,alpha,width,dash=[])=>shapes.push({type:'circle',x,y,r,alpha,width,dash,colour});
  circle(a.x,a.y,r,fade*(.68+.22*Math.exp(-age*2)+growth*.1),p.kind==='recording'?2.2+growth*1.4:p.kind==='audio'?2.4:1.8,p.anchor.exact?[]:[2,4]);
  const source=project({x:p.anchor.sourceX??p.anchor.x,y:p.anchor.sourceY??p.anchor.y});
  if(Math.hypot(a.x-source.x,a.y-source.y)>1)shapes.push({type:'line',path:[source,a],width:.8,alpha:fade*.45,colour});
  shapes.push({type:'disc',x:a.x,y:a.y,r:2+v*1.4,alpha:fade*.9,colour});
  if(age<1.1&&!reduceMotion)circle(a.x,a.y,r+age*32*localStrength,(1-age/1.1)*.85,1.6);
  let noteCircles=0;
  if(p.kind==='typing')for(let i=p.notes.length-1;i>=0&&noteCircles<noteLimit;i--){const n=p.notes[i],t=(now-n.at)/1000,life=Math.min(2.4,n.duration+Math.min(n.release,.8)+.35);if(t<0||t>life)continue;
   const travel=reduceMotion?0:1-Math.exp(-t*3),opening=clamp(Math.log(n.cutoff/120)/Math.log(20000/120));
   n.notes.forEach((midi,j)=>{if(noteCircles>=noteLimit)return;noteCircles++;const pitch=clamp((midi-36)/60),angle=(n.anchor?.angle??p.anchor.angle)+(n.order??i)*2.39996+j*Math.PI*2/Math.max(3,n.notes.length),distance=r*(.18+.55*pitch);circle(a.x+Math.cos(angle)*distance,a.y+Math.sin(angle)*distance,(2.5+3.5*n.velocity)*(1+travel)*strength,fade*(1-t/life)**1.5*(.7+.3*opening),(n.hand==='left'?2.2:1.5)*(.65+n.velocity)*strength);});
  }
  const latest=p.notes.at(-1),texture=Math.max(latest?.filter||0,latest?.effects||0);
  if(p.kind==='recording'&&texture>.02){const t=(now-latest.at)/1000,life=Math.min(2.4,latest.duration+Math.min(latest.release,.8)+.35);if(t>=0&&t<=life){const path=Array.from({length:81},(_,k)=>{const q=k/80*Math.PI*2,rr=r*(.86+.1*texture*Math.sin(q*12));return{x:a.x+Math.cos(q)*rr,y:a.y+Math.sin(q)*rr};});shapes.push({type:'line',path,width:.8,colour,alpha:(1-t/life)**1.5*fade*.55*texture});}}
 }
 return shapes;
}
