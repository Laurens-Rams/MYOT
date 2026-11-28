import {TURN_EXIT_GLSL} from './turn-exit.js';
import {shakeGrains,SHAKE_ORBIT_GLSL} from './centre-shake.js';
import {grainRandom,GRAIN_MOTION_GLSL} from './grain-motion.js';
import {writeNumberGrains} from './number-grain-buffer.js';
import {ARRIVAL_GLSL} from './scene-arrivals.js';
import {INDICATOR_GLSL} from './indicator.js';
import * as THREE from '/circle/vendor/three/three.module.min.js';
import {triangleArea} from './scene-parts.js';
import {BAND_GLSL,bandUniforms} from './radial-band.js';
function random(n){n=Math.imul((n>>>0)^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);return ((n^(n>>>16))>>>0)/4294967296;}
const attributeSizes={position:3,ink:4,offset:2,part:1,seed:1,shade:1,edge:4,born:1,diameter:1,exitData:3};
function updatePrefix(attribute,length){
 attribute.clearUpdateRanges();
 if(length){attribute.addUpdateRange(0,length);attribute.needsUpdate=true;}
}
const vertex=`attribute vec4 ink;attribute vec2 offset;attribute float part;attribute float seed;attribute float shade;attribute vec4 edge;attribute float born;attribute float diameter;
uniform float inkOpacity;uniform float crisp;uniform float indicatorBeatPulse;uniform float indicatorBeatSize;uniform float indicatorBeatLight;uniform float indicatorBeatTravel;uniform float indicatorAngle;uniform float indicatorTrailFall;uniform float indicatorShedding;uniform float indicatorTrailLife;uniform float indicatorPeriod;uniform float indicatorGrainSize;uniform float morph[10];uniform float depth;uniform float clock;uniform float pixels;uniform float size;uniform float motion;uniform float shading;
uniform float edgeDust;uniform float edgeSpread;uniform float gather;uniform float calm;uniform float linkAmount;uniform float linkSpread;
uniform vec2 shakeOrbit;
varying vec4 colour;
${SHAKE_ORBIT_GLSL}
${BAND_GLSL}
${INDICATOR_GLSL}
${ARRIVAL_GLSL}
${GRAIN_MOTION_GLSL}
${TURN_EXIT_GLSL}
void main(){float m=morph[int(part)],phase=seed*6.2831853;vec3 p=position;
 bool surface=part<4.5;float halo=surface?step(.68,seed):0.;bool link=part>1.5&&part<2.5;float looseness=link?linkSpread:1.;
 float alpha=(m*mix(1.,.55,halo)+(1.-m)*halo*edgeDust)*(link?linkAmount:1.);
 if(alpha<=0.||ink.a<=0.||inkOpacity<=0.){colour=vec4(0.);gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}
 // Mostly solid burst marks keep a clean silhouette; full grain mode stays loose.
 float burstDrift=part<1.5?smoothstep(.25,.9,m):1.;
 vec2 normal=length(edge.xy)>.1?normalize(edge.xy):normalize(p.xy+vec2(.001));
 float side=edge.w<0.?-1.:1.;
 float fringe=((1.-abs(edge.w))*edge.z+edgeSpread*(.35+seed*1.8))*halo*looseness*burstDrift;
 p.xy+=normal*side*fringe;p.z+=halo*(seed-.3)*edgeSpread*1.4*looseness*burstDrift;
 vec3 wander=grainDrift(clock,seed);float trailFade=1.,trailSize=1.;
 float indicatorActive=indicatorActivity(p.x);
 bool indicator=part>7.5&&part<8.5,numeral=part>6.5&&part<7.5;
 if(indicator){
  bool trail=shade<0.;p.y*=mix(.42,1.,indicatorActive);
  if(!trail)p.y+=(seed-.5)*2.*indicatorBeatTravel*indicatorBeatPulse*indicatorActive;
  float age=trail?mod(clock+seed*13.,2.+seed*4.):0.;
  float t=clamp((p.x-indicatorRange.x)/max(1.,indicatorRange.y-indicatorRange.x),0.,1.);
  p.x+=wander.x*motion*2.4*sin(t*3.14159265);
  p.y+=wander.y*indicatorWidth*.16*min(motion,2.)*mix(.42,1.,indicatorActive);
  p.z+=wander.z*motion*.18;p=bendIndicator(p,clock-age);
  if(trail){
   float lag=age*6.2831853/max(1.,indicatorPeriod),c=cos(lag),s=sin(lag);
   p.xy=mat2(c,s,-s,c)*p.xy+grainDrift(clock,seed+19.).xy*age*7.;
   // Fall in screen-down direction, independent of the sweeping hand angle.
   p.xy-=vec2(sin(indicatorAngle),cos(indicatorAngle))*age*age*28.*indicatorTrailFall;
   trailFade=step(seed,indicatorShedding*.65)*(1.-smoothstep(.12,max(.2,indicatorTrailLife),age));
   trailSize=1.55;
  }
 }else if(link){
  // Flow along the line even when its fringe is tightened. Spread controls
  // only the sideways looseness, not the circulation speed.
  vec2 along=vec2(-normal.y,normal.x);
  p.xy+=along*wander.x*motion*2.4+normal*wander.y*motion*.35*looseness;
  p.z+=wander.z*motion*.3;
 }else if(!numeral)p+=wander*motion*mix(.5,1.,halo)*burstDrift;
 float arrival=surface&&born> -50.?pow(max(0.,1.-max(0.,clock-born)/.62),3.)*gather*(1.-calm):0.;
 vec2 outward=normalize(p.xy+vec2(.001)),tangent=vec2(-outward.y,outward.x);
 vec3 origin=vec3(p.xy+outward*(32.+seed*68.)+tangent*sin(phase)*22.,-24.-seed*10.);
 origin.xy*=min(1.,438./max(1.,length(origin.xy)));
 p=mix(p,origin,arrival);
 float swap=sin(m*3.14159265)*7.*(1.-calm);if(!numeral)p+=wander*swap*burstDrift;p.z*=depth;
 bool shake=numeral&&shakeOrbit.y>=0.;
 if(shake)p.xy=shakePoint(position.xy,seed,shakeOrbit);
 float popScale;vec2 leave=exitInk(p.xy,popScale);
 p.xy=bandPoint(p.xy);vec4 view=modelViewMatrix*vec4(p,1.);view.xy+=offset;
 gl_Position=projectionMatrix*view;gl_PointSize=diameter>0.?max(1.5,diameter*pixels):max(indicator?1.2:1.5,size*pixels*(.78+.44*seed)*(1.+arrival*2.8)*mix(1.,.8,halo)*(indicator?indicatorGrainSize:1.));
 if(shake)gl_PointSize*=(1.+shakeBody.w*(.28+.22*seed))*shakeScale;
 gl_PointSize*=popScale*trailSize*(indicator?mix(.55,1.,indicatorActive):1.);
 // Add at least one render pixel at the peak so crisp rounding cannot hide the beat.
 if(indicator&&shade>=0.)gl_PointSize+=max(2.5,gl_PointSize)*indicatorBeatSize*indicatorBeatPulse*indicatorActive;
 if(crisp>.5)gl_PointSize=max(1.,floor(gl_PointSize+.5));
 alpha*=leave.x*smoothstep(-.012,.012,leave.y);
 colour=vec4(ink.rgb*mix(1.,max(0.,shade),indicator?0.:shading),ink.a*inkOpacity*alpha*trailFade*(1.-arrival*.35)*(link?connectionReveal(born,clock,gather*(1.-calm)):1.));
 // Light and size follow the shared beat; sweep position remains continuous.
 if(indicator){colour.a*=mix(.36,1.,indicatorActive);if(shade>=0.)colour.rgb=mix(colour.rgb,vec3(1.),.28*indicatorActive)*(1.+indicatorBeatLight*indicatorBeatPulse*indicatorActive);}
 if(indicator&&shade>=0.)colour=highlightIndicator(colour);
 if(colour.a<.002)gl_Position=vec4(2.,2.,2.,1.);
}`;
const fragment=`uniform float bloomOnly;uniform float bloomCutoff;uniform float crisp;varying vec4 colour;void main(){if(colour.a<.002)discard;if(bloomOnly>.5){float l=dot(colour.rgb*colour.a,vec3(.2126,.7152,.0722));gl_FragColor=vec4(colour.rgb,colour.a*smoothstep(bloomCutoff,bloomCutoff+.12,l)*.6);return;}if(crisp>.5){gl_FragColor=colour;return;}float r=length(gl_PointCoord-.5)*2.;float aa=max(.04,fwidth(r));float coverage=1.-smoothstep(.72-aa,1.+aa,r);gl_FragColor=vec4(colour.rgb,colour.a*coverage);}`;
// One point draw per layer; all movement is GPU-side and bounded around the
// source surface. No per-point objects, physics engine or extra bloom pass.
export class PartsCloud{
 constructor(limit=24000){
  this.limit=limit;this.geometry=new THREE.BufferGeometry();
  this.material=new THREE.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,transparent:true,depthTest:false,depthWrite:false,
   uniforms:{turnExit:{value:0},...bandUniforms(),shakeOrbit:{value:new THREE.Vector2(0,-1)},shakeBody:{value:new THREE.Vector4(0,0,0,0)},shakeChaos:{value:0},shakeScale:{value:1},inkOpacity:{value:1},bloomOnly:{value:0},bloomCutoff:{value:.65},crisp:{value:1},indicatorBeatPulse:{value:0},indicatorBeatSize:{value:.4},indicatorBeatLight:{value:.04},indicatorBeatTravel:{value:1.5},indicatorAngle:{value:0},indicatorTrailFall:{value:1},indicatorShedding:{value:.6},indicatorTrailLife:{value:1.2},indicatorPeriod:{value:60},indicatorJoinHighlight:{value:0},indicatorFraction:{value:1},indicatorBend:{value:0},indicatorWidth:{value:2.4},indicatorGrainSize:{value:.7},indicatorRange:{value:new THREE.Vector2(0,400)},morph:{value:Array(10).fill(0)},depth:{value:1},clock:{value:0},pixels:{value:1},size:{value:1.8},motion:{value:1},shading:{value:1},edgeDust:{value:0},edgeSpread:{value:5},gather:{value:1},calm:{value:0},linkAmount:{value:1},linkSpread:{value:1}}});
  this.material.defaultAttributeValues.exitData=[-1,0,0];
  this.points=new THREE.Points(this.geometry,this.material);this.points.frustumCulled=false;this.count=0;
 }
 begin(){this.keys=[];this.data={position:[],ink:[],offset:[],part:[],seed:[],shade:[],edge:[],born:[],diameter:[]};}
 add(position,ink,part,seed,shade=1,offset=[0,0]){
  const d=this.data;if(d.part.length>=this.limit)return;
  d.position.push(...position);d.ink.push(...ink);d.part.push(part);d.seed.push(seed);d.shade.push(shade);d.offset.push(...offset);d.edge.push(0,0,0,0);d.born.push(-100);d.diameter.push(0);this.keys.push(null);
 }
 surface(builder,density=1,arrivals=null){
  const p=builder.positions,c=builder.colours,indices=[],areas=[];let area=0;
  for(let i=0;i<p.length;i+=9){if(builder.groups[i/3]===3)continue;const j=i/3*4;if(Math.max(c[j],c[j+1],c[j+2])<.1||c[j+3]<.015)continue;
   const a=triangleArea(p,i);if(a<1e-8)continue;area+=a;indices.push(i);areas.push(a);}
  const rate=Math.min(.72*density,this.limit/Math.max(1,area)*.97);
  const seeds=[],counts=[],extras=[];let baseTotal=0,extraTotal=0;
  for(let tri=0;tri<indices.length;tri++){
   const i=indices[tri],base=i/3,key=(Math.imul(Math.round(p[i]*32),73856093)^Math.imul(Math.round(p[i+1]*32),19349663)^Math.imul(Math.round(p[i+2]*32),83492791)^Math.imul(Math.round(p[i+3]*32),15485863)^Math.imul(Math.round(p[i+7]*32),49979687))>>>0;
   const fraction=areas[tri]*rate,n=Math.floor(fraction)+(random(key)<fraction%1?1:0),boost=builder.groups[base]===2?(builder.particleBoosts?.[builder.owners[base]]??1):1,extra=fraction*(boost-1);
   seeds.push(key);counts.push(n);extras.push(extra);baseTotal+=n;extraTotal+=extra;
  }
  // Even a tiny retained mark needs a visible grain when a large new ribbon
  // lowers the global sampling density. Reserve one on its largest triangle;
  // stochastic rounding must not erase the whole observed burst/connection.
  const coverage=new Map();
  for(let tri=0;tri<indices.length;tri++){
   const owner=builder.owners[indices[tri]/3];if(owner<0)continue;
   let item=coverage.get(owner);if(!item){item={count:0,largest:tri};coverage.set(owner,item);}
   item.count+=counts[tri];if(areas[tri]>areas[item.largest])item.largest=tri;
  }
  for(const item of coverage.values())if(!item.count&&baseTotal<this.limit){counts[item.largest]=1;baseTotal++;}
  // Reserve every existing grain first. Added long-line coverage uses spare
  // capacity, so it cannot thin short ribbons or grow the fixed GPU pool.
  let extraLeft=Math.max(0,this.limit-baseTotal);const extraRate=Math.min(1,extraLeft/Math.max(1,extraTotal));
  // Write straight into the reusable WebGL attributes. The bonus for a
  // triangle can round up by one, but the pool is always capped.
  const capacity=Math.min(this.limit,baseTotal+(extraTotal>0?Math.ceil(extraTotal*extraRate)+indices.length:0));
  const g=this.geometry,attributes={},d={};
  if(g.getAttribute('position')&&g.getAttribute('position').count<capacity)g.dispose();
  if(!builder.exits&&g.hasAttribute('exitData')){g.dispose();g.deleteAttribute('exitData');}
  for(const [name,size] of Object.entries(attributeSizes)){
   if(name==='exitData'&&!builder.exits)continue;
   let attr=g.getAttribute(name);
   if(!attr||attr.count<capacity){
    attr=new THREE.BufferAttribute(new Float32Array(Math.min(this.limit,Math.max(64,Math.ceil(capacity*1.2)))*size),size).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name,attr);
   }
   attributes[name]=attr;d[name]=attr.array;
  }
  this.numeralPoints=null;this.shakeColour=null;this.keys??=[];this.counts=Array(10).fill(0);
  let count=0;
  for(let tri=0;tri<indices.length;tri++){
   const i=indices[tri],base=i/3,colour=base*4,key=seeds[tri],fraction=extras[tri]*extraRate;
   const bonus=Math.min(extraLeft,Math.floor(fraction)+(random(key^0x9e3779b9)<fraction%1?1:0)),n=counts[tri]+bonus;extraLeft-=bonus;
   const element=builder.elements[builder.owners[base]]??null,born=arrivals?.born(element)??-100;
   for(let k=0;k<n&&count<this.limit;k++,count++){
    const seed=random(key+Math.imul(k+1,2654435761)),u=Math.sqrt(seed),v=random(key+Math.imul(k+2,1597334677)),a=1-u,b=u*(1-v),e=u*v;
    for(let axis=0;axis<3;axis++)d.position[count*3+axis]=a*p[i+axis]+b*p[i+3+axis]+e*p[i+6+axis];
    for(let axis=0;axis<4;axis++)d.ink[count*4+axis]=a*c[colour+axis]+b*c[colour+4+axis]+e*c[colour+8+axis];
    const profile=a*builder.profiles[base]+b*builder.profiles[base+1]+e*builder.profiles[base+2],light=Math.abs(profile)<=1.001?.62+.46*Math.sqrt(Math.max(0,1-profile*profile))+.12*profile:1;
    this.keys[count]=element;d.born[count]=born;d.diameter[count]=0;
    for(let axis=0;axis<4;axis++)d.edge[count*4+axis]=a*builder.edges[base*4+axis]+b*builder.edges[(base+1)*4+axis]+e*builder.edges[(base+2)*4+axis];
    if(builder.exits){
     const x=builder.exits;
     d.exitData[count*3]=a*x[i]+b*x[i+3]+e*x[i+6];d.exitData[count*3+1]=x[i+1];d.exitData[count*3+2]=x[i+2];
    }
    const part=builder.groups[base];d.part[count]=part;this.counts[part]++;
    d.seed[count]=seed;d.offset[count*2]=d.offset[count*2+1]=0;
    d.shade[count]=light*(a*builder.shades[base]+b*builder.shades[base+1]+e*builder.shades[base+2]);
   }
  }
  this.keys.length=count;this.count=count;g.setDrawRange(0,count);
  for(const attr of Object.values(attributes))updatePrefix(attr,count*attr.itemSize);
 }
 indicator(hand,density=1){
  this.begin();const length=hand.outer-hand.inner,n=Math.min(this.limit-320,Math.ceil(length*hand.width*2.2*density));
  // Sample colour along the same app-coloured hand, with tightly packed grains.
  const ink=this.indicatorInk||[.71,.76,.81,.9];
  for(let i=0;i<n+320;i++){
   const t=grainRandom(i*11+5),seed=grainRandom(i*11+7),trail=i>=n;
   this.add([hand.inner+t*length,(grainRandom(i*11+9)-.5)*hand.width,-6],ink,8,seed,trail?-1:1);
  }
  this.commit();
 }
 // Sample the existing text drawing, preserving its font and placement. Black
 // plate backgrounds are excluded; text and coloured borders remain legible.
 image(image,{part,anchor,width,height,density=1,billboard=false,key=''}){
  const step=Math.max(1,Math.round(2/Math.sqrt(density))),sx=width/image.width,sy=height/image.height;
  for(let y=0;y<image.height;y+=step)for(let x=0;x<image.width;x+=step){
   const i=(y*image.width+x)*4,a=image.data[i+3]/255,r=image.data[i]/255,g=image.data[i+1]/255,b=image.data[i+2]/255;
   if(a<.15||Math.max(r,g,b)<.13)continue;
   const dx=(x-image.width/2)*sx,dy=(image.height/2-y)*sy;
   this.add(billboard?anchor:[anchor[0]+dx,anchor[1]+dy,anchor[2]],[r,g,b,a],part,random(Math.imul(x+1,73856093)^Math.imul(y+1,19349663)),1,billboard?[dx,dy]:[0,0]);
  }
 }
 shake(state,colour){
  if(this.shakeColour!==colour){
   const ink=new THREE.Color(colour);
   // Existing point ink stores CSS channel values, without sRGB linearisation.
   ink.convertLinearToSRGB();
   this.begin();
   for(const g of shakeGrains){
    this.add([g.angle,g.radius,0],[ink.r,ink.g,ink.b,g.alpha],7,g.seed);
    this.data.diameter[this.data.diameter.length-1]=g.size;
   }
   this.commit();this.shakeColour=colour;
  }
  this.material.uniforms.shakeOrbit.value.set(state.phase,state.level);
  this.material.uniforms.shakeBody.value.set(state.x??0,state.y??0,state.stretch??0,state.energy??0);this.material.uniforms.shakeChaos.value=state.chaos??0;this.material.uniforms.shakeScale.value=state.scale??1;
 }
 numeral(field,colour,size=1){
  if(this.numeralPoints!==field.points){
   this.begin();for(const p of field.points)this.add([0,0,0],[...colour,0],7,p.seed);this.commit();this.numeralPoints=field.points;
  }
  const g=this.geometry;
  this.movingNumeralGrains=writeNumberGrains(field.points,g.getAttribute('position').array,g.getAttribute('ink').array,g.getAttribute('diameter').array,colour,size);
  for(const key of ['position','ink','diameter'])g.getAttribute(key).needsUpdate=true;
 }
 commit(){this.numeralPoints=null;this.shakeColour=null;
  const g=this.geometry;
  if(Object.entries(this.data).some(([name,v])=>g.getAttribute(name)&&g.getAttribute(name).array.length<v.length))g.dispose();
  for(const [name,values]of Object.entries(this.data)){
   const size=attributeSizes[name];let attribute=g.getAttribute(name);
   if(!attribute||attribute.array.length<values.length){attribute=new THREE.BufferAttribute(new Float32Array(Math.max(64,Math.ceil(values.length*1.2/size))*size),size).setUsage(THREE.DynamicDrawUsage);g.setAttribute(name,attribute);}
   attribute.array.set(values);updatePrefix(attribute,values.length);
  }
  this.counts=Array(10).fill(0);for(const part of this.data.part)this.counts[part]++;
  this.count=this.data.part.length;g.setDrawRange(0,this.count);this.data=null;
 }
 refreshBirths(arrivals){const a=this.geometry.getAttribute('born');if(!a)return;for(let i=0;i<this.keys.length;i++)a.array[i]=arrivals.born(this.keys[i]);a.needsUpdate=true;}
 render({morph,depth,clock,pixels,size,motion,shading,edgeDust=0,edgeSpread=5,gather=1,calm=0,linkAmount=1,linkSpread=1}){
  const u=this.material.uniforms;for(const [key,value]of Object.entries({morph,depth,clock,pixels,size,motion,shading,edgeDust,edgeSpread,gather,calm,linkAmount,linkSpread}))u[key].value=value;
  this.activeCount=(this.counts||[]).reduce((n,count,i)=>n+(i===2&&linkAmount===0?0:morph[i]>.001?count:edgeDust>0&&i<5?Math.round(count*.32):0),0);this.points.visible=this.activeCount>0;
 }
}
