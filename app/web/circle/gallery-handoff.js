import {canvasBlob,THUMBNAIL_SIZE} from './gallery-capture.js';

export const HANDOFF_MS=620;
export const WINDOWED_HANDOFF_MS=900;
export const HISTORY_LIMIT=5;
export function recentCircles(entries){
 const seen=new Set();
 return [...entries].sort((a,b)=>b.completedAt-a.completedAt||(b.sequence||0)-(a.sequence||0)).filter(entry=>{
  if(seen.has(entry.id))return false;seen.add(entry.id);return true;
 }).slice(0,HISTORY_LIMIT);
}
export function incomingOpacity(now,start,reducedMotion=false){
 return reducedMotion||start==null?1:Math.min(1,Math.max(0,(now-start)/220));
}
export const imageDataURL=blob=>new Promise((resolve,reject)=>{
 const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);
});

// Call immediately after the completed WebGL frame is rendered. Its buffer is
// deliberately not preserved. This copies pixels once, without another scene.
export function freezeCircle(root,depth){
 const rect=root.getBoundingClientRect();if(rect.width<4||rect.height<4)return null;
 const canvas=document.createElement('canvas');canvas.width=canvas.height=Math.min(1024,Math.ceil(rect.width));
 const ctx=canvas.getContext('2d'),scale=canvas.width/rect.width;
 const names=depth?['circle3d','sharpLabels']:['dialHand','dial','activityTraces','proximity'];
 for(const name of names){
  const layer=root.querySelector(`canvas[data-circle-layer="${name}"]`);
  if(!layer||layer.hidden||!layer.width||!layer.height)continue;
  if(name==='proximity'&&root.classList.contains('performance-no-centre'))continue;
  const box=layer.getBoundingClientRect();if(!box.width||!box.height)continue;
  ctx.globalAlpha=layer.style.opacity===''?1:Number(layer.style.opacity??1);
  ctx.drawImage(layer,(box.left-rect.left)*scale,(box.top-rect.top)*scale,box.width*scale,box.height*scale);
 }
 ctx.globalAlpha=1;
 return {canvas,rect:{left:rect.left,top:rect.top,width:rect.width,height:rect.height}};
}
export function composeFrozen(layers,overlay=null){
 const frames=layers.map(layer=>layer.frozen);if(!frames.length||frames.some(frame=>!frame))return null;
 const left=Math.min(...frames.map(f=>f.rect.left)),top=Math.min(...frames.map(f=>f.rect.top));
 const width=Math.max(...frames.map(f=>f.rect.left+f.rect.width))-left,height=Math.max(...frames.map(f=>f.rect.top+f.rect.height))-top;
 const canvas=document.createElement('canvas'),scale=1024/Math.max(width,height);
 canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
 const ctx=canvas.getContext('2d');
 for(const f of frames)ctx.drawImage(f.canvas,(f.rect.left-left)*scale,(f.rect.top-top)*scale,f.rect.width*scale,f.rect.height*scale);
 if(overlay&&!overlay.hidden&&overlay.width&&overlay.height){
  const box=overlay.getBoundingClientRect();ctx.drawImage(overlay,(box.left-left)*scale,(box.top-top)*scale,box.width*scale,box.height*scale);
 }
 return {canvas,rect:{left,top,width,height}};
}
export async function frozenThumbnail(canvas){
 const thumb=document.createElement('canvas');thumb.width=thumb.height=THUMBNAIL_SIZE;
 // Preserve the frozen frame's alpha. Baking in a dark matte before lossy
 // compression shifts its colour and reveals a rectangle when it settles.
 const ctx=thumb.getContext('2d');
 const scale=thumb.width/Math.max(canvas.width,canvas.height),w=canvas.width*scale,h=canvas.height*scale;
 ctx.drawImage(canvas,(thumb.width-w)/2,(thumb.height-h)/2,w,h);
 try{return await imageDataURL(await canvasBlob(thumb,'image/webp',.94));}finally{thumb.width=thumb.height=0;}
}
