import {advanceParts} from './scene-parts.js';
import {encodeScene,sceneLayers,galleryVisuals,drawSavedLabels} from './gallery-scene.js';
import {drawSavedLinks} from './gallery-links.js';
import {SceneCapture} from './scene-capture.js';
import {renderDial} from './dial.js';
import {TurnLayout} from './turn-layout.js';
import {gallerySummary} from './gallery-model.js';

// Freeze a small vector drawing while the completed turn still exists. It is
// released after encoding; neither raw packets nor the replay are stored.
export function captureCompletedDrawing(options,visuals,completed){
 const capture=new SceneCapture();capture.raster=false;
 const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
 const contacts=(options.contactRows||[]).filter(r=>r.host&&!['local','discovery'].includes(r.category));
 const memory={...options.contactMemory,boxes:new Map(options.contactMemory?.boxes||[]),pins:[...(options.contactMemory?.pins||[])],records:new Map(options.contactMemory?.records||[])};
 const result=renderDial(canvas,{...options,scene:capture,captureOnly:true,motion:null,selected:null,
  // Each archived phone receives a full circle, even in the live ensemble.
  performance:{count:1,ensemble:1,layout:'single',detail:1,labelScale:1},layout:new TurnLayout(),
  contactRows:contacts,contactMemory:memory,contactTime:completed.end-.001,contactReducedMotion:true,
  showLocalDetails:false,routerEvidence:null,frameNow:performance.now(),rim:false});
 return {capture,points:result.points,visuals:{...visuals},rimOptions:{time:completed.end-.001,period:completed.period,trafficRange:options.trafficRange,indicatorWidth:visuals.indicatorWidth,showRing:visuals.showRing,sectorTint:visuals.sectorTint,estimateSpans:options.estimateSpans},
  summary:gallerySummary(options.events,contacts,options.contactSamples,completed.start,completed.end)};
}

export const canvasBlob=(canvas,type='image/webp',quality=.94)=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Image encoding failed')),type,quality));
export const PREVIEW_SIZE=1536;
export const THUMBNAIL_SIZE=384;
export async function galleryThumbnail(source){
 const bitmap=await createImageBitmap(source,{resizeWidth:THUMBNAIL_SIZE,resizeHeight:THUMBNAIL_SIZE,resizeQuality:'high'});
 try{
  const canvas=document.createElement('canvas');canvas.width=canvas.height=THUMBNAIL_SIZE;
  canvas.getContext('2d').drawImage(bitmap,0,0);
  return await canvasBlob(canvas,'image/webp',.94);
 }finally{bitmap.close();}
}
export async function snapshotId(key){
 const bytes=new TextEncoder().encode(key),hash=await crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
export class GalleryCapture{
 async encode(drawing){
  if(this.scene?.lost)this.destroy();
  if(!this.scene){
   const {CircleScene}=await import('./circle-scene.js');
   this.root=document.createElement('div');this.root.setAttribute('aria-hidden','true');
   Object.assign(this.root.style,{position:'fixed',left:'-10000px',top:'0',width:'1280px',height:'1280px',pointerEvents:'none'});
   this.canvas=document.createElement('canvas');this.root.append(this.canvas);document.body.append(this.root);
   this.scene=new CircleScene(this.canvas);
  }
  const scene=this.scene,layers=sceneLayers(drawing);
  const output=document.createElement('canvas');output.width=output.height=PREVIEW_SIZE;
  const ctx=output.getContext('2d');ctx.fillStyle='#06090f';ctx.fillRect(0,0,PREVIEW_SIZE,PREVIEW_SIZE);
  // Reuse one offscreen renderer for all phones. Copy each transparent layer
  // before the WebGL buffer is discarded, then replay its vector text.
  for(const [index,layer]of layers.entries()){
   // Let the shared live loop draw between phones; no five-scene burst.
   if(index)await new Promise(resolve=>setTimeout(resolve,0));
   const visuals=galleryVisuals(layer.visuals,layers.length),now=performance.now();
   scene.clock=12;scene.quality=1;scene.morph=advanceParts(Array(10).fill(0),visuals,1000,true);
   scene.update(layer.capture,layer.points||[],'gallery/'+now+'/'+index,1);
   scene.render(now,{visuals,band:layer.band,rimOptions:layer.rimOptions,animate:false,reduceMotion:false,cameraPose:{yaw:0,pitch:.25,roll:0},orbitSeconds:12});
   if(scene.lost)throw Error('3D snapshot unavailable; the composition was not saved');
   ctx.drawImage(this.canvas,0,0,PREVIEW_SIZE,PREVIEW_SIZE);
   ctx.save();ctx.scale(PREVIEW_SIZE/900,PREVIEW_SIZE/900);drawSavedLabels(ctx,scene,visuals);ctx.restore();
  }
  ctx.save();ctx.scale(PREVIEW_SIZE/900,PREVIEW_SIZE/900);drawSavedLinks(ctx,drawing.links,(...p)=>scene.project(...p,false));ctx.restore();
  // Keep the renderer and compiled shaders warm between saved turns. Release
  // the last phone's source references and CPU mesh as soon as it is copied.
  scene.update({ops:[],labels:[]},[],'gallery-idle');
  const [image,thumbnail,sceneData]=await Promise.all([canvasBlob(output,'image/webp',.90),galleryThumbnail(output),encodeScene(drawing)]);
  return {image,thumbnail,scene:sceneData,width:PREVIEW_SIZE,height:PREVIEW_SIZE,thumbnailWidth:THUMBNAIL_SIZE,format:image.type};
 }
 destroy(){this.scene?.dispose();this.root?.remove();this.scene=null;this.root=null;this.canvas=null;}
}
