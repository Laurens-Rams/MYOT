import {ShakeLinks} from './scene-shake-links.js';
import {remainingInk} from './turn-exit.js';
import {MusicalResponse,responseUniforms,applyResponse,responseValue} from './musical-response.js';
import {ResponsePools} from './response-pools.js';
import {movementView} from './movement-lean.js';
import {circleResolution} from './render-resolution.js';
import {pageViewport} from './viewport-layout.js';
import {pickProjected} from './hit-test.js';
import {instrumentGlyphs} from './music-glyphs.js';
import {pianoRings} from './piano-rings.js';
import {SharpLabels} from './sharp-labels.js';
import {BAND_GLSL,bandUniforms,setBandUniforms,bandPoint,bandPhrases} from './radial-band.js';
import * as THREE from '/circle/vendor/three/three.module.min.js';
import {SceneCapture,replayLabel} from './scene-capture.js';
import {InkBuilder,inkVertex,inkFragment,rgb,trafficCacheLimit} from './scene-buffers.js';
import {SurfaceArrivals} from './scene-arrivals.js';
import {SceneBed} from './scene-bed.js';
import {PartsCloud} from './scene-particles.js';
import {particleParts,advanceParts} from './scene-parts.js';
import {SceneFinish} from './scene-finish.js';
import {SceneDust} from './scene-dust.js';
import {orbitAngles,dashedPaths,TAU} from './scene-geometry.js';
import {drawRim,drawIndicator,indicatorShape} from './rim.js';
const labelVertex=`attribute vec2 offset;uniform float depth;uniform float labelScale;varying vec2 vUv;
${BAND_GLSL}
void main(){vUv=uv;vec3 p=position;p.xy=bandPoint(p.xy);p.z*=depth;vec4 view=modelViewMatrix*vec4(p,1.);view.xy+=offset*labelScale;gl_Position=projectionMatrix*view;}`;
const labelFragment=`varying vec2 vUv;uniform sampler2D atlas;uniform float particleMix;void main(){vec4 c=texture2D(atlas,vUv);if(c.a<.01)discard;gl_FragColor=vec4(c.rgb,c.a*(1.-particleMix));}`;
const material=()=>new THREE.ShaderMaterial({vertexShader:inkVertex,fragmentShader:inkFragment,uniforms:{turnExit:{value:0},...bandUniforms(),...responseUniforms(),inkOpacity:{value:1},bloomOnly:{value:0},bloomCutoff:{value:.65},indicatorJoinHighlight:{value:0},indicatorFraction:{value:1},indicatorBend:{value:0},indicatorWidth:{value:2.4},indicatorRange:{value:new THREE.Vector2(0,400)},depth:{value:1},shading:{value:1},morph:{value:Array(10).fill(0)},solidLinks:{value:1},clock:{value:0},gathering:{value:0},traceAnimate:{value:1}},transparent:true,side:THREE.DoubleSide,depthTest:false,depthWrite:false});
function inkMesh(){const mesh=new THREE.Mesh(new THREE.BufferGeometry(),material());mesh.frustumCulled=false;return mesh;}
export class CircleScene{
 constructor(canvas,{onFailure=()=>{},onRestored=()=>{},viewportElement=null}={}){
  this.canvas=canvas;this.onFailure=onFailure;this.viewportElement=viewportElement;this.capture=new SceneCapture();this.capture.raster=false;this.rimCapture=new SceneCapture();this.rimCapture.raster=false;this.handCapture=new SceneCapture();this.handCapture.raster=false;this.clock=0;this.arrivals=new SurfaceArrivals();this.response=new MusicalResponse();this.quality=1;this.frameTimes=[];this.drawTimes=[];this.stats={};this.geometryCache=new Map();
  // Leave empty pixels transparent so the page supplies the exact background.
  // Clearing to a CSS colour would process it through the 3D colour/grain pass.
  this.renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:false,powerPreference:'high-performance'});
  this.renderer.setClearColor(0,0);this.renderer.autoClear=false;
  this.scene=new THREE.Scene();this.bed=new SceneBed();this.scene.add(this.bed.mesh);this.camera=new THREE.OrthographicCamera(-450,450,450,-450,.1,4000);
  this.camera.position.set(0,0,1400);this.camera.lookAt(0,0,0);this.camera.updateMatrixWorld();
  this.traffic=inkMesh();this.rim=inkMesh();this.rim.renderOrder=-1;this.hand=inkMesh();this.hand.renderOrder=-.8;this.scene.add(this.hand);this.rings=inkMesh();this.rings.renderOrder=2;
  this.responsePools=new ResponsePools();this.scene.add(this.responsePools.mesh);
  this.responseInk=inkMesh();this.responseInk.layers.set(1);this.responseInk.renderOrder=6;this.scene.add(this.responseInk);
  this.musicInk=inkMesh();this.musicInk.renderOrder=3;this.scene.add(this.musicInk);
  this.scene.add(this.rim,this.traffic);this.dust=new SceneDust();this.sparks=new SceneDust({streaks:true});this.scene.add(this.dust.points,this.sparks.points);
  this.atlas=document.createElement('canvas');this.atlasTexture=new THREE.CanvasTexture(this.atlas);this.atlasTexture.minFilter=THREE.LinearFilter;this.atlasTexture.generateMipmaps=false;
  this.labels=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.ShaderMaterial({vertexShader:labelVertex,fragmentShader:labelFragment,
   uniforms:{...bandUniforms(),indicatorJoinHighlight:{value:0},indicatorFraction:{value:1},indicatorBend:{value:0},indicatorWidth:{value:2.4},indicatorRange:{value:new THREE.Vector2(0,400)},depth:{value:1},labelScale:{value:1},atlas:{value:this.atlasTexture},particleMix:{value:0}},transparent:true,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));
  this.labels.frustumCulled=false;this.labels.renderOrder=4;this.scene.add(this.labels);
  this.sharpLabels=canvas.parentElement?new SharpLabels(canvas.parentElement):null;
  this.hudScene=new THREE.Scene();this.hudCamera=new THREE.OrthographicCamera(-450,450,450,-450,.1,100);this.hudCamera.position.z=10;
  this.hudScene.add(this.rings);
  this.centreTexture=new THREE.CanvasTexture(document.createElement('canvas'));this.centreTexture.generateMipmaps=false;
  this.centre=new THREE.Mesh(new THREE.PlaneGeometry(320,240),new THREE.MeshBasicMaterial({map:this.centreTexture,transparent:true,depthTest:false,depthWrite:false}));this.hudScene.add(this.centre);
  this.morph=Array(10).fill(0);this.partClouds=[32000,5000,4000,10000,10000].map(limit=>new PartsCloud(limit));
  const [trafficCloud,rimCloud,ringCloud,labelCloud,centreCloud]=this.partClouds;
  for(const [cloud,order]of [[trafficCloud,1],[rimCloud,-.5],[ringCloud,2.5],[labelCloud,4.5]]){cloud.points.renderOrder=order;(cloud===ringCloud?this.hudScene:this.scene).add(cloud.points);}
  this.hudScene.add(centreCloud.points);this.shakeLinks=new ShakeLinks();this.hudScene.add(this.shakeLinks.mesh);this.textScratch=document.createElement('canvas');
  this.finish=new SceneFinish(this.renderer);this.scratch=document.createElement('canvas');this.scratch.width=this.scratch.height=900;
  this.contextLost=event=>{event.preventDefault();this.lost=true;onFailure('3D graphics paused; showing the 2D circle.');};
  this.contextRestored=()=>{this.lost=false;this.width=0;this.last=null;this.rimTurn=null;onRestored();};
  canvas.addEventListener('webglcontextlost',this.contextLost);
  canvas.addEventListener('webglcontextrestored',this.contextRestored);
 }
 dispose(){
  this.canvas.removeEventListener('webglcontextlost',this.contextLost);
  this.canvas.removeEventListener('webglcontextrestored',this.contextRestored);
  this.sharpLabels?.dispose();
  this.disposed=true;this.lost=true;this.geometryCache.clear();
  const resources=new Set();
  for(const scene of [this.scene,this.hudScene,this.finish.scene])scene.traverse(o=>{if(o.geometry)resources.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])if(m){resources.add(m);if(m.map)resources.add(m.map);}});
  for(const resource of [this.atlasTexture,this.centreTexture,this.finish.main,this.finish.a,this.finish.b,this.finish.bright,this.finish.blur,this.finish.composite])resources.add(resource);
  for(const resource of resources)resource?.dispose?.();
  this.renderer.dispose();this.renderer.forceContextLoss();
 }
 clearNoteParticles(){this.dust.clear();this.sparks.clear();}
 update(capture,points,identity=this.identity,detail=1,phones=1){
  const reset=identity!==this.identity;
  if(reset){this.identity=identity;this.rimTurn=null;this.arrivals.reset();this.response.reset();}
  this.points=points;this.operations=capture.ops;
  this.geometryCache.positionLimit=trafficCacheLimit(phones);
  const builder=new InkBuilder(5,detail,true).capture(capture,this.geometryCache,reset?null:this.trafficBuilder);
  if(builder!==this.trafficBuilder){
   this.trafficBuilder=builder;this.arrivals.observe(builder.elements,this.clock);
   builder.apply(this.traffic.geometry,this.arrivals);this.particleDirty=true;
  }
  this.updateLabels(capture.labels);
 }
 updateLabels(labels){
  this.sourceLabels=labels;
  const atlasNeeded=!this.sharpLabels||this.wantLabelGrains||this.morph[6]>.001;
  const key=Number(atlasNeeded)+'/'+JSON.stringify(labels);if(key===this.labelKey)return;this.labelKey=key;this.labelRevision=(this.labelRevision||0)+1;
  this.musicLabels=labels.flatMap(label=>label.ops.filter(op=>op.group==='music'&&op.type==='fillText').map(op=>op.args[0]));
  // Production captions already draw sharply in the overlay. Build the GPU
  // atlas only when text is actually being turned into particles or exported.
  if(!atlasNeeded){this.labelPlacements=labels.map(label=>({label}));this.labelCount=labels.length;this.labelsDirty=false;return;}
  const scale=2,pad=4,width=2048,placements=[];let x=0,y=0,row=0;
  for(const label of labels){
   const w=Math.ceil((label.box.width+pad*2)*scale),h=Math.ceil((label.box.height+pad*2)*scale);
   if(x+w>width){x=0;y+=row;row=0;}
   placements.push({label,x,y,w,h});x+=w;row=Math.max(row,h);
  }
  // A live window changes atlas dimensions. CanvasTexture storage must be
  // recreated when that happens; reusing it can show old rows in new captions.
  const height=Math.max(32,2**Math.ceil(Math.log2(Math.max(1,y+row))));
  if(this.atlas.width!==width||this.atlas.height!==height){
   this.atlas.width=width;this.atlas.height=height;this.atlasTexture.dispose();
   this.atlasTexture=new THREE.CanvasTexture(this.atlas);this.atlasTexture.minFilter=THREE.LinearFilter;this.atlasTexture.generateMipmaps=false;
   this.labels.material.uniforms.atlas.value=this.atlasTexture;
  }else this.atlas.getContext('2d').clearRect(0,0,width,height);
  const ctx=this.atlas.getContext('2d'),positions=[],offsets=[],uvs=[];
  for(const {label,x,y,w,h}of placements){
   const b=label.box,f=label.frame??b,cx=label.pivot?.x??f.x+f.width/2,cy=label.pivot?.y??f.y+f.height/2;
   ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.translate(x-(b.x-pad)*scale,y-(b.y-pad)*scale);ctx.scale(scale,scale);replayLabel(ctx,label);ctx.restore();
   const left=b.x-cx-pad,right=w/scale+left,top=cy-b.y+pad,bottom=top-h/scale;
   for(const [dx,dy,u,v]of [[left,top,x,y],[left,bottom,x,y+h],[right,top,x+w,y],[left,bottom,x,y+h],[right,bottom,x+w,y+h],[right,top,x+w,y]]){
    positions.push(cx-450,450-cy,8);offsets.push(dx,dy);uvs.push(u/width,1-v/this.atlas.height);
   }
  }
  this.labelPlacements=placements;this.labelsDirty=true;
  const g=this.labels.geometry;
  if([['position',positions],['offset',offsets],['uv',uvs]].some(([name,values])=>g.getAttribute(name)&&g.getAttribute(name).array.length<values.length))g.dispose();
  for(const [name,array,size]of [['position',positions,3],['offset',offsets,2],['uv',uvs,2]]){
   let attribute=g.getAttribute(name);
   if(!attribute||attribute.array.length<array.length){attribute=new THREE.BufferAttribute(new Float32Array(Math.max(64,Math.ceil(array.length*1.3/size))*size),size).setUsage(THREE.DynamicDrawUsage);g.setAttribute(name,attribute);}
   attribute.array.set(array);attribute.needsUpdate=true;
  }
  g.setDrawRange(0,positions.length/3);this.atlasTexture.needsUpdate=true;this.labelCount=labels.length;
 }
 project(x,y,z=0,applyBand=true){const q=applyBand?bandPoint({x,y},this.band):{x,y},p=new THREE.Vector3(q.x-450,450-q.y,z*(this.depth??1));p.project(this.camera);const v=this.viewport;return v?{x:v.left+(p.x+1)*v.width/2,y:v.top+(1-p.y)*v.height/2}:{x:(p.x+1)*450,y:(1-p.y)*450};}
 pick(x,y){return this.sharpLabels?.pick(this.points,x,y)||pickProjected(this.points,(...p)=>this.project(...p),x,y);}
 noteRings(phrases,now,strength,reduceMotion=false){
  const shapes=pianoRings(phrases,now,{strength,reduceMotion,keepInView:true,project:p=>this.project(p.x,p.y,7)});
  this.rings.visible=shapes.length>0;
  if(!shapes.length){this.rings.geometry.setDrawRange(0,0);this.ringBuilder=null;return;}
  const b=new InkBuilder(9);
  for(const s of shapes){
   if(s.type==='disc'){b.disc({x:s.x,y:s.y},s.r,0,s.colour,s.alpha,16);continue;}
   if(s.type==='circle'&&!s.dash?.length){b.ring(s.x,s.y,s.r,s.width,s.colour,s.alpha);continue;}
   const segments=s.r<20?32:96,path=s.type==='circle'?Array.from({length:segments+1},(_,i)=>({x:s.x+Math.cos(i/segments*TAU)*s.r,y:s.y+Math.sin(i/segments*TAU)*s.r})):s.path;
   for(const part of dashedPaths(path,s.dash||[]))b.stroke(part,s.width,0,s.colour,s.alpha,true);
  }
  b.apply(this.rings.geometry);this.ringBuilder=b;
 }
 updateParticles(now,visuals,centre,reduceMotion,centreField,centreOpacity=1,shake=null){
  const [traffic,rim,rings,labels,number]=this.partClouds,m=this.morph,density=this.density;
  if(this.particleDirty&&this.trafficBuilder&&(m.slice(0,6).some(v=>v>0)||(visuals.surfaceDust??0)>0)){traffic.surface(this.trafficBuilder,density,this.arrivals);this.particleDirty=false;}
  if(m[8]>0&&this.hand.visible&&this.handBuilder&&this.handParticleKey!==this.handKey+'/'+visuals.indicatorDensity){
   rim.indicatorInk=this.handBuilder.colours.slice(0,4);rim.indicator(this.handShape,visuals.indicatorDensity??1.5);this.handParticleKey=this.handKey+'/'+visuals.indicatorDensity;
  }
  if(m[9]>0&&this.ringBuilder)rings.surface(this.ringBuilder,density);
  if(m[6]>0&&this.labelsDirty){
   labels.begin();const ctx=this.atlas.getContext('2d');
   for(const {label,x,y,w,h}of this.labelPlacements||[]){const b=label.box;labels.image(ctx.getImageData(x,y,w,h),{part:6,anchor:[b.x+b.width/2-450,450-b.y-b.height/2,8],width:w/2,height:h/2,density,billboard:true,key:b.x+'/'+b.y});}
   labels.commit();this.labelsDirty=false;
  }
  this.shakeLinks.update(shake,visuals,centreOpacity);
  if(shake)number.shake(shake,visuals.centreColour);
  else number.material.uniforms.shakeOrbit.value.set(0,-1);
  if(!shake&&m[7]>0&&centreField){number.numeral(centreField,rgb(visuals.centreColour),visuals.centreGrainSize??.75);}
  else if(!shake&&m[7]>0&&centre?.width&&(!this.numberBuilt||now-this.numberBuilt>150)){
   this.numberBuilt=now;const c=this.textScratch;c.width=320;c.height=240;const ctx=c.getContext('2d');ctx.drawImage(centre,0,0,320,240);
   number.begin();number.image(ctx.getImageData(0,0,320,240),{part:7,anchor:[0,0,0],width:320,height:240,density,key:'centre'});number.commit();
  }
  for(const cloud of this.partClouds){setBandUniforms(cloud.material,[traffic,rim,labels].includes(cloud)?this.band:null);cloud.render({morph:cloud===number&&centreOpacity<1?m.map((v,i)=>i===7?v*centreOpacity:v):m,depth:cloud===rings?0:this.depth,clock:this.clock,pixels:this.pointPixels,size:visuals.shapeParticleSize??1.8,motion:reduceMotion?0:(visuals.shapeParticleMotion??1),shading:visuals.lineShading??1,edgeDust:visuals.surfaceDust??0,edgeSpread:visuals.surfaceDustSpread??5,linkAmount:visuals.connectionParticleAmount??1,linkSpread:visuals.connectionParticleSpread??1,gather:visuals.gatherArrival??1,calm:reduceMotion?1:0});}
  traffic.points.visible&&=m.slice(0,6).some(v=>v>0)||(visuals.surfaceDust??0)>0;rim.points.visible&&=m[8]>0&&this.hand.visible;
  rings.points.visible&&=m[9]>0&&!!this.ringBuilder;labels.points.visible&&=m[6]>0;number.points.visible&&=m[7]>0;
 }
 render(now,{visuals,phrases=[],rimOptions,refreshRim=true,centre,centreField=null,centreOpacity=1,trafficOpacity=1,turnExit=0,band=null,orbitSeconds,motionTilt=0,motionPan=0,shake=null,animate=true,reduceMotion=false,wall=Date.now(),cameraPose=null}={}){
  if(this.lost)return null;
  const phoneRect=this.canvas.parentElement.getBoundingClientRect(),pageRect=(this.viewportElement||this.canvas.closest('#app')||this.canvas.closest('#circle-perform-stage')||this.canvas.parentElement).getBoundingClientRect(),cssSize=phoneRect.width;
  if(cssSize<4){this.last=now;return null;}
  const before=performance.now(),elapsed=this.last?Math.min(50,now-this.last):0;this.last=now;
  this.band=band;for(const mesh of [this.traffic,this.rim,this.hand,this.labels,this.dust.points,this.sparks.points])setBandUniforms(mesh.material,band);
  if(animate&&!reduceMotion)this.clock+=elapsed/1000;
  const viewScale=visuals.performanceViewScale??1;this.viewport=pageViewport(phoneRect,pageRect,viewScale);
  Object.assign(this.canvas.style,{left:(pageRect.left-phoneRect.left)+'px',top:(pageRect.top-phoneRect.top)+'px',width:pageRect.width+'px',height:pageRect.height+'px'});
  for(const [camera,zoom]of [[this.camera,viewScale],[this.hudCamera,1]]){Object.assign(camera,pageViewport(phoneRect,pageRect,zoom).frustum);camera.zoom=zoom;camera.updateProjectionMatrix();}
  this.depth=visuals.sceneDepth;const angles=cameraPose||movementView(orbitAngles(orbitSeconds??this.clock,visuals.sceneOrbit*this.depth,visuals.sceneOrbitSpeed,reduceMotion),motionTilt,reduceMotion,motionPan);
  this.camera.up.set(Math.sin(angles.roll),Math.cos(angles.roll),0);
  this.camera.position.set(Math.sin(angles.yaw)*1400,Math.sin(angles.pitch)*1400,Math.cos(angles.yaw)*Math.cos(angles.pitch)*1400);this.camera.lookAt(0,0,0);this.camera.updateMatrixWorld();
  const resolution=circleResolution({width:pageRect.width,height:pageRect.height,dpr:devicePixelRatio||1,phones:visuals.performanceEnsemble??1,preset:visuals.renderQuality,quality:this.quality});
  const {width,height,screenWidth,screenHeight,sceneRatio,screenRatio}=resolution,size=Math.round(cssSize*sceneRatio);
  this.pointPixels=size/900;this.grainPixels=cssSize*screenRatio/900;
  if(width!==this.width||height!==this.height||screenWidth!==this.screenWidth||screenHeight!==this.screenHeight){this.width=width;this.height=height;this.screenWidth=screenWidth;this.screenHeight=screenHeight;this.renderer.setSize(screenWidth,screenHeight,false);this.finish.size(width,height,Math.min(1600,pageRect.width),Math.min(1600,pageRect.width)*pageRect.height/pageRect.width);}
  this.canvas.style.imageRendering='auto';
  this.morph=advanceParts(this.morph,visuals,elapsed||16,reduceMotion);
  if(shake)this.morph[7]=1;
  else if(this.hadShake){this.morph[7]=visuals.particlesCentre?1:0;this.numberBuilt=null;}
  this.hadShake=!!shake;
  if(this.wantLabelGrains!==!!visuals.particlesLabels){this.wantLabelGrains=!!visuals.particlesLabels;this.updateLabels(this.sourceLabels||[]);}
  const shading=visuals.lineShading??1,density=visuals.shapeParticleDensity??1;
  if(this.density!==density){this.density=density;this.particleDirty=true;this.labelsDirty=true;}
  for(const mesh of [this.traffic,this.rim,this.hand,this.rings]){const u=mesh.material.uniforms;u.depth.value=this.depth;u.shading.value=shading;u.morph.value=this.morph;u.solidLinks.value=visuals.hybridLinks?(visuals.connectionBody??.38):1;u.clock.value=this.clock;u.traceAnimate.value=reduceMotion||!animate?0:1;u.gathering.value=reduceMotion||!animate?0:(visuals.gatherArrival??1);}
  const labelOpacity=trafficOpacity*remainingInk(turnExit);
  for(const material of [this.traffic.material,this.partClouds[0].material]){
   material.uniforms.turnExit.value=reduceMotion?0:turnExit;
   material.uniforms.inkOpacity.value=reduceMotion?labelOpacity:trafficOpacity;
  }
  this.partClouds[3].material.uniforms.inkOpacity.value=labelOpacity;
  this.sectorMorph??=Array(10).fill(0);this.sectorMorph[9]=1-remainingInk(turnExit);
  this.rim.material.uniforms.morph.value=this.sectorMorph;
  // Keep the familiar flat ring even when its optional particle fringe is on.
  this.rings.material.uniforms.morph.value=(this.flatRingMorph??=Array(10).fill(0));
  this.rings.material.uniforms.shading.value=0;
  const response=this.response.frame(phrases,wall,this.operations,visuals,band,reduceMotion||!animate);
  // Stronger background gathering leaves the outward musical cloud unchanged.
  for(const material of [this.bed.material,this.traffic.material,this.dust.material,this.sparks.material])applyResponse(material,response,visuals,reduceMotion||!animate,material===this.bed.material?1.5:1);
  this.responsePools.update(response,visuals,this.depth,band);
  this.bed.render({amount:visuals.backgroundGrains??.5,depth:this.depth,clock:this.clock,stamp:now/1000,calm:reduceMotion||!animate,motion:reduceMotion?0:visuals.backgroundGrainMotion,crisp:visuals.crispGrains,pixels:this.pointPixels,rimOptions,band,phones:visuals.performanceEnsemble??1,budget:visuals.performanceBackgroundLevel??1});
  this.labels.material.uniforms.depth.value=this.depth;this.labels.material.uniforms.particleMix.value=1-(1-this.morph[6])*labelOpacity;
  this.labels.material.uniforms.labelScale.value=visuals.performanceLabelScale??1;
  this.labels.visible=!this.sharpLabels;
  this.sharpLabels?.draw(this.labelPlacements,(...p)=>this.project(...p),{size:cssSize,viewport:this.viewport,pageRect,phoneRect,scale:viewScale*(visuals.performanceLabelScale??1),opacity:(1-this.morph[6])*labelOpacity,key:this.labelPlacements?.length?this.labelRevision+'/'+JSON.stringify(band)+'/'+this.camera.matrixWorldInverse.elements.join(','):''});
  this.centre.scale.setScalar(visuals.performanceCentreScale??1);
  this.centre.material.opacity=(1-this.morph[7])*centreOpacity;
  if(rimOptions){
   // Rotate only the background sector mesh. The hand angle and beat still
   // advance on every frame. Clear a completed revolution immediately.
   const turn=Math.floor(rimOptions.time/rimOptions.period);
   const showRim=!!rimOptions.showRing||(rimOptions.sectorTint??.04)>0;
   if(showRim&&(refreshRim||!this.rim.visible||turn!==this.rimTurn||rimOptions.period!==this.rimPeriod||rimOptions.time<this.rimTime)){
    const ctx=this.rimCapture.reset().wrap(this.scratch.getContext('2d'));ctx.sceneDepth=-6;drawRim(ctx,{...rimOptions,showHand:false});
    new InkBuilder().capture(this.rimCapture).apply(this.rim.geometry);
    this.rimTurn=turn;this.rimTime=rimOptions.time;this.rimPeriod=rimOptions.period;
   }
   this.rim.visible=showRim;this.hand.visible=true;
   const hand=indicatorShape(rimOptions);this.handShape=hand;const key=JSON.stringify([hand.inner,hand.outer,hand.width,hand.service]);
   if(key!==this.handKey){this.handKey=key;const h=this.handCapture.reset().wrap(this.scratch.getContext('2d'));h.sceneDepth=-6;drawIndicator(h,hand);this.handBuilder=new InkBuilder(8).capture(this.handCapture);this.handBuilder.apply(this.hand.geometry);}
   this.hand.rotation.z=this.partClouds[1].points.rotation.z=hand.angle;
   for(const mesh of [this.hand,this.partClouds[1].points]){mesh.material.uniforms.indicatorJoinHighlight.value=Math.max(0,Math.min(1,rimOptions.joinHighlight??0));mesh.material.uniforms.indicatorFraction.value=Math.max(0,Math.min(1,rimOptions.indicatorFraction??1));mesh.material.uniforms.indicatorWidth.value=hand.width;mesh.material.uniforms.indicatorBend.value=reduceMotion?0:visuals.indicatorBend;mesh.material.uniforms.indicatorRange.value.set(hand.inner,hand.outer);}
  }else this.rim.visible=this.hand.visible=false;
  const handUniforms=this.partClouds[1].material.uniforms;
  handUniforms.indicatorBeatSize.value=visuals.indicatorBeatSize??.4;handUniforms.indicatorBeatLight.value=visuals.indicatorBeatLight??.04;handUniforms.indicatorBeatTravel.value=visuals.indicatorBeatTravel??1.5;
  handUniforms.indicatorBeatPulse.value=reduceMotion?0:Math.max(0,Math.min(1,rimOptions?.beatPulse??0));
  handUniforms.indicatorAngle.value=this.hand.rotation.z;handUniforms.indicatorTrailFall.value=visuals.indicatorTrailFall??1;handUniforms.indicatorGrainSize.value=visuals.indicatorGrainSize??.7;handUniforms.indicatorShedding.value=reduceMotion?0:visuals.indicatorShedding;handUniforms.indicatorTrailLife.value=visuals.indicatorTrailLife;handUniforms.indicatorPeriod.value=(rimOptions?.period??60000)/1000;
  this.noteRings(phrases,wall,visuals.pianoStrength*viewScale,reduceMotion);
  const musical=instrumentGlyphs(bandPhrases(phrases,band),wall,{reduceMotion,responseGuitar:responseValue(visuals,'responseGuitar'),particleDrums:visuals.particleAmount>0&&visuals.drumParticleAmount>0,guitarVisualSize:visuals.guitarVisualSize,drumVisualSize:visuals.drumVisualSize,scale:visuals.performanceMusicScale??1}),musicBuilder=new InkBuilder();
  for(const shape of musical.shapes)if(shape.fill)musicBuilder.fill(shape.path,10,shape.colour,shape.alpha);else musicBuilder.stroke(shape.path,shape.width,10,shape.colour,shape.alpha,true);
  const responseBuilder=new InkBuilder();
  for(const shape of response.shapes){
   const builder=shape.overlay?responseBuilder:musicBuilder;
   if(shape.dot)builder.disc(shape.band?bandPoint(shape.dot,band):shape.dot,shape.size,0,shape.colour,shape.alpha,shape.overlay?10:6);
   else builder.stroke(shape.band?shape.path.map(p=>bandPoint(p,band)):shape.path,shape.width,0,shape.colour,shape.alpha);
  }
  responseBuilder.apply(this.responseInk.geometry);this.responseInk.visible=responseBuilder.positions.length>0;this.responseInk.material.uniforms.depth.value=this.depth;this.responseInk.material.uniforms.shading.value=0;
  musicBuilder.apply(this.musicInk.geometry);this.musicInk.material.uniforms.depth.value=this.depth;
  const musicQuality=visuals.performanceEnsemble>1?1:this.quality;
  const active=this.dust.update(phrases,wall,{...visuals,quality:musicQuality,reduceMotion});this.dust.material.uniforms.pixels.value=this.pointPixels;
  const sparks=this.sparks.update(phrases,wall,{...visuals,quality:musicQuality,reduceMotion});this.sparks.material.uniforms.pixels.value=this.pointPixels;
  // Musical notes have their own flash and dust. Traffic surfaces keep the
  // first-arrival timestamp, including bursts reused by an entire phrase.
  this.updateParticles(now,visuals,centre,reduceMotion||!animate,centreField,centreOpacity,shake);
  // Add grain light directly to the small bloom target. Sharp cores are
  // drawn once at screen resolution, without a blurred duplicate underneath.
  const crisp=visuals.crispGrains!==false,grainBloom=visuals.pianoBloom>0,grainObjects=[this.bed.mesh,this.dust.points,...this.partClouds.map(c=>c.points)],sharpObjects=crisp?grainObjects:[this.dust.points];
  for(const object of grainObjects){const sharp=sharpObjects.includes(object);object.layers.set(sharp?1:0);object.material.uniforms.crisp.value=sharp?1:0;object.material.uniforms.pixels.value=this.pointPixels;}
  this.camera.layers.set(0);this.hudCamera.layers.set(0);
  this.centre.visible=!!centre?.width&&this.centre.material.opacity>.001;if(!centre?.width&&!shake)this.partClouds[4].points.visible=false;
  // The live grain number is already on the GPU. Do not upload its invisible
  // fallback bitmap every frame; upload again as soon as the solid view returns.
  if(this.centre.visible){this.centreTexture.image=centre;this.centreTexture.needsUpdate=true;}
  const visibleLayer=(scene,layer)=>scene.children.some(object=>object.visible&&object.layers.isEnabled(layer));
  const sharpScene=visibleLayer(this.scene,1),sharpHud=visibleLayer(this.hudScene,1),sharpPasses=Number(sharpScene)+Number(sharpHud);
  this.renderer.setRenderTarget(this.finish.main);this.renderer.clear();this.renderer.render(this.scene,this.camera);
  if(visibleLayer(this.hudScene,0))this.renderer.render(this.hudScene,this.hudCamera);
  const drawSharp=()=>{if(sharpScene)this.renderer.render(this.scene,this.camera);if(sharpHud)this.renderer.render(this.hudScene,this.hudCamera);};
  let passes=this.finish.finish(wall,{...visuals,reduceMotion},grainBloom&&sharpPasses?(target,glowWidth)=>{
   this.camera.layers.set(1);this.hudCamera.layers.set(1);
   for(const object of sharpObjects){const u=object.material.uniforms;u.bloomOnly.value=1;u.bloomCutoff.value=visuals.pianoBloomThreshold;u.pixels.value=cssSize/900*glowWidth/pageRect.width;}
   this.responseInk.material.uniforms.bloomOnly.value=1;this.responseInk.material.uniforms.bloomCutoff.value=visuals.pianoBloomThreshold;
   this.renderer.setRenderTarget(target);drawSharp();
   for(const object of grainObjects)object.material.uniforms.bloomOnly.value=0;this.responseInk.material.uniforms.bloomOnly.value=0;
   this.camera.layers.set(0);this.hudCamera.layers.set(0);
  }:null);
  if(grainBloom)passes+=sharpPasses;
  if(sharpPasses){for(const object of sharpObjects)object.material.uniforms.pixels.value=this.grainPixels;this.camera.layers.set(1);this.hudCamera.layers.set(1);drawSharp();this.camera.layers.set(0);this.hudCamera.layers.set(0);passes+=sharpPasses;}
  this.stats={renderer:'3D',responsePools:this.responsePools.mesh.visible?response.pools:0,responseGather:responseValue(visuals,'responseGather'),responseLight:responseValue(visuals,'responseLight'),responseConnection:responseValue(visuals,'responseConnection'),responseHighlights:response.highlights,responseVersion:2,responseEvents:response.events,responseShapes:response.shapes.length,responseTyping:response.typing,responseHandover:response.handover,responseEnabled:visuals.responseEnabled!==false,viewportWidth:this.screenWidth,viewportHeight:this.screenHeight,backgroundWidth:width,renderQuality:visuals.renderQuality,screenRatio,sceneRatio,crispGrains:crisp,grainBloom,centreStyle:visuals.centreStyle,indicatorTrailFall:visuals.indicatorTrailFall??1,indicatorDensity:visuals.indicatorDensity,indicatorShedding:visuals.indicatorShedding,motionClock:this.clock,reducedMotion:reduceMotion,numberGrains:centreField?.points.length??0,movingNumberGrains:this.partClouds[4].movingNumeralGrains??0,guitarVisualSize:visuals.guitarVisualSize,drumVisualSize:visuals.drumVisualSize,musicalParticleCount:visuals.particleAmount,backgroundGrains:this.bed.count,indicatorGrainSize:visuals.indicatorGrainSize??.7,viewScale,depth:this.depth,orbitYaw:angles.yaw,orbitPitch:angles.pitch,orbitRoll:angles.roll,solidIndicator:this.morph[8]===0,indicatorGrainMix:this.morph[8],indicatorAngle:this.hand.rotation.z,indicatorParticles:this.partClouds[1].count,blueGrainMix:this.morph[0],whiteGrainMix:this.morph[1],surfaceDust:visuals.surfaceDust??0,guitarNotes:musical.guitar,drumHits:musical.drums,directDrumHits:musical.direct,sparks,musicalParticleSize:visuals.musicalParticleSize,noteRings:this.rings.geometry.drawRange.count,particleSpread:visuals.particleSpread,surfaceParticles:this.partClouds.filter(c=>c.points.visible).reduce((n,c)=>n+c.activeCount,0),particleParts:particleParts.filter((_,i)=>this.morph[i]>.99).map(p=>p[0]),vertices:this.traffic.geometry.drawRange.count,labels:this.labelCount,particles:active,budget:this.dust.budget,quality:this.quality,passes,size,drawMs:performance.now()-before};
  // Multi-phone resolution is the last resort, after background detail has
  // reached its floor. Accepted music keeps its own particle budget; source
  // packet values and frozen strength scales never change for speed.
  if(animate&&elapsed>0){this.frameTimes.push(elapsed);this.drawTimes.push(this.stats.drawMs);if(this.frameTimes.length>=180){
   const mean=this.frameTimes.reduce((a,b)=>a+b,0)/this.frameTimes.length,draw=this.drawTimes.reduce((a,b)=>a+b,0)/this.drawTimes.length,phones=Math.max(1,visuals.performanceEnsemble||1);this.frameTimes=[];this.drawTimes=[];
   if(mean>30&&draw*phones>11&&this.quality>.5&&(!(phones>1)||(visuals.performanceBackgroundLevel??1)<=.21))this.quality=Math.max(.5,this.quality*.8);
   else if(draw*phones<7&&this.quality<1)this.quality=Math.min(1,this.quality+.1);
  }}
  this.stats.musicLabels=this.musicLabels;if(this.statsAt===undefined||now-this.statsAt>=250){this.statsAt=now;this.canvas.dataset.sceneStats=JSON.stringify(this.stats);}return this.stats;
 }
}
