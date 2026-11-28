import {advanceParts} from './scene-parts.js';
import {replayLabel} from './scene-capture.js';
import {sceneLabelPlacement} from './viewport-layout.js';
import {drawSavedLinks} from './gallery-links.js';
// Compact, lossless drawing recipe for the actual 3D geometry. Curves retain
// their depth, width and colour; labels retain vector text. Packet objects and
// phone identifiers are deliberately excluded from the saved recipe.
const copy=value=>value==null?value:JSON.parse(JSON.stringify(value));
const paint=value=>value?.sceneGradient?{sceneGradient:copy(value.sceneGradient)}:value;
function operation(op,index){
 if(op.type==='curve'){
  const p=op.point;
  return {type:'curve',z:op.z,point:{curve:p.curve.map(({x,y})=>({x,y})),widths:[...p.widths],ink:paint(p.ink),opacity:p.opacity,
   exchange:{exit:[0,index*2],entry:[0,index*2+1],from:{direction:p.exchange?.from.direction},to:{direction:p.exchange?.to.direction}}}};
 }
 return {type:op.type,args:copy(op.args),z:op.z,group:op.group,key:op.key?`shape/${index}`:null,state:Object.fromEntries(Object.entries(op.state||{}).map(([key,value])=>[key,copy(paint(value))]))};
}
function layerRecipe(drawing){
 return {
  capture:{ops:drawing.capture.ops.map(operation),labels:drawing.capture.labels.map(label=>({box:copy(label.box),source:copy(label.source),...(label.frame?{frame:copy(label.frame)}:{}),...(label.pivot?{pivot:copy(label.pivot)}:{}),z:label.z,ops:label.ops.map(operation)}))},
  visuals:copy(drawing.visuals),rimOptions:copy(drawing.rimOptions),band:copy(drawing.band)||null,
  ...(drawing.completed?{turn:{start:drawing.completed.start,end:drawing.completed.end,period:drawing.completed.period},completedAt:drawing.completedAt}:{})};
}
export function sceneRecipe(drawing){
 if(drawing.layers)return {schema:'airfield-circle-3d-v2',version:2,createdAt:Date.now(),layers:drawing.layers.map(layerRecipe),links:(drawing.links||[]).map(link=>({label:'Possible exchange',points:link.points.map(({x,y,z})=>({x,y,z}))}))};
 return {schema:'airfield-circle-3d-v1',version:1,createdAt:Date.now(),...layerRecipe(drawing)};
}
export const sceneLayers=recipe=>recipe.layers||[recipe];
export const galleryVisuals=(visuals,count=1)=>({...visuals,sceneMode:'3d',renderQuality:'high',performanceEnsemble:count,performanceViewScale:.92,performanceLabelScale:count>1?.75:1,performanceMusicScale:1,particlesLabels:false,particlesCentre:false,performanceBackgroundLevel:1,gatherArrival:0});
export function drawSavedLabels(ctx,scene,visuals){
 const scale=visuals.performanceViewScale*visuals.performanceLabelScale;
 for(const {label} of scene.labelPlacements||[]){
  const b=label.box,p=sceneLabelPlacement(label,(...p)=>scene.project(...p),scale,8,scene.viewport);
  ctx.save();ctx.translate(p.x,p.y);ctx.scale(p.scale,p.scale);ctx.translate(-b.x,-b.y);replayLabel(ctx,label);ctx.restore();
 }
}
export async function encodeScene(drawing){
 const raw=new Blob([JSON.stringify(sceneRecipe(drawing))],{type:'application/json'});
 return typeof CompressionStream==='function'?new Blob([await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()],{type:'application/gzip'}):raw;
}
export async function decodeScene(blob){
 const bytes=new Uint8Array(await blob.slice(0,2).arrayBuffer());
 const text=bytes[0]===31&&bytes[1]===139?await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text():await blob.text();
 const data=JSON.parse(text);if(!['airfield-circle-3d-v1','airfield-circle-3d-v2'].includes(data.schema))throw Error('Unknown saved 3D scene format');
 if(data.schema==='airfield-circle-3d-v2'&&(!Array.isArray(data.layers)||data.layers.length<1||data.layers.length>5))throw Error('Saved composition must contain one to five phones');return data;
}
export async function mountScene(host,blob){
 const [recipe,{CircleScene}]=await Promise.all([decodeScene(blob),import('./circle-scene.js')]);
 const layers=sceneLayers(recipe),views=[];
 try{for(const layer of layers){
  const root=document.createElement('div'),canvas=document.createElement('canvas');root.className='cg-viewer-square';root.append(canvas);host.append(root);
  const scene=new CircleScene(canvas,{viewportElement:host}),visuals=galleryVisuals(layer.visuals,layers.length);views.push({root,scene,layer,visuals});scene.clock=12;
  scene.update(layer.capture,[],'saved-gallery/'+views.length,1);scene.morph=advanceParts(Array(10).fill(0),visuals,1000,true);
 }}catch(error){for(const {root,scene}of views){scene.dispose();root.remove();}host.replaceChildren();throw error;}
 const overlay=document.createElement('canvas');Object.assign(overlay.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'8'});host.append(overlay);
 let pose={yaw:0,pitch:.25,roll:0},zoom=1,drag=null,raf=0,disposed=false,selected=-1;
 const draw=()=>{raf=0;if(disposed)return;const rect=host.getBoundingClientRect(),size=Math.min(rect.width,rect.height);if(size<4)return;
  views.forEach(({root,scene,layer,visuals},index)=>{root.hidden=selected>=0&&selected!==index;if(root.hidden)return;
   Object.assign(root.style,{width:size+'px',height:size+'px',left:(rect.width-size)/2+'px',top:(rect.height-size)/2+'px'});
   scene.render(12000,{visuals:{...visuals,performanceLabelScale:selected>=0?1:visuals.performanceLabelScale,performanceViewScale:.92*zoom},band:selected>=0?null:layer.band,rimOptions:layer.rimOptions,animate:false,cameraPose:pose,orbitSeconds:12});
  });
  overlay.hidden=selected>=0||!recipe.links?.length;
  if(!overlay.hidden){
   const ratio=Math.min(2,globalThis.devicePixelRatio||1),scene=views[0].scene,v=scene.viewport;
   overlay.width=Math.round(rect.width*ratio);overlay.height=Math.round(rect.height*ratio);
   const ctx=overlay.getContext('2d'),unit=size/900*ratio;ctx.setTransform(unit,0,0,unit,-v.left*unit,-v.top*unit);drawSavedLinks(ctx,recipe.links,(...p)=>scene.project(...p,false));
  }
 };
 const redraw=()=>{if(!raf&&!disposed)raf=requestAnimationFrame(draw);};
 const observer=new ResizeObserver(redraw);observer.observe(host);
 host.onpointerdown=e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,...pose};host.setPointerCapture(e.pointerId);};
 host.onpointermove=e=>{if(!drag)return;pose={yaw:drag.yaw+(e.clientX-drag.x)*.006,pitch:Math.max(-1.35,Math.min(1.35,drag.pitch+(e.clientY-drag.y)*.006)),roll:0};redraw();};
 host.onpointerup=host.onpointercancel=()=>{drag=null;};
 const wheel=e=>{e.preventDefault();zoom=Math.max(.35,Math.min(3,zoom*Math.exp(-e.deltaY*.001)));redraw();};host.addEventListener('wheel',wheel,{passive:false});
 const reset=()=>{pose={yaw:0,pitch:.25,roll:0};zoom=1;redraw();};host.ondblclick=reset;draw();
 return {reset,redraw,phoneCount:layers.length,selectLayer(index){selected=Number.isInteger(index)&&index>=0&&index<layers.length?index:-1;redraw();},destroy(){disposed=true;cancelAnimationFrame(raf);observer.disconnect();host.removeEventListener('wheel',wheel);host.onpointerdown=host.onpointermove=host.onpointerup=host.onpointercancel=host.ondblclick=null;for(const {scene,root}of views){scene.dispose();root.remove();}overlay.remove();}};
}
