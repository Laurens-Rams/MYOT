import {RESPONSE_GLSL,responseUniforms} from './musical-response.js';
import * as THREE from '/circle/vendor/three/three.module.min.js';
import {backgroundSeed,GRAIN_MOTION_GLSL} from './grain-motion.js';
import {BAND_GLSL,bandUniforms,setBandUniforms} from './radial-band.js';
import {backgroundPalette,backgroundGrainCount} from './background-grains.js';
// A bounded, decorative memory of the existing app sectors. It is not extra
// traffic. Fixed seeds drift on the GPU; colours retain their source time slots.
export class SceneBed{
 constructor(){
  const count=3200,positions=new Float32Array(count*3),seeds=new Float32Array(count),phases=new Float32Array(count);
  for(let i=0;i<count;i++){
   const p=backgroundSeed(i);positions.set([p.x,p.y,0],i*3);phases[i]=p.phase;seeds[i]=p.seed;
  }
  this.geometry=new THREE.BufferGeometry();for(const [name,array,size]of [['position',positions,3],['seed',seeds,1],['phase',phases,1]])this.geometry.setAttribute(name,new THREE.BufferAttribute(array,size));
  this.colours=[new Float32Array(count*4),new Float32Array(count*4)];
  for(let i=0;i<2;i++)this.geometry.setAttribute(i?'nextInk':'ink',new THREE.BufferAttribute(this.colours[i],4).setUsage(THREE.DynamicDrawUsage));
  this.phases=phases;this.lastColour=-Infinity;
  this.material=new THREE.ShaderMaterial({transparent:true,depthTest:false,depthWrite:false,
   uniforms:{...bandUniforms(),...responseUniforms(),bloomOnly:{value:0},bloomCutoff:{value:.65},crisp:{value:1},motion:{value:1},amount:{value:0},depth:{value:1},clock:{value:0},pixels:{value:1},blend:{value:1},range:{value:new THREE.Vector2(0,400)}},
   vertexShader:`attribute float seed;attribute float phase;attribute vec4 ink;attribute vec4 nextInk;
   uniform float crisp;uniform float motion;uniform float clock;uniform float pixels;uniform float amount;uniform float depth;uniform float blend;uniform vec2 range;varying vec4 colour;
   ${BAND_GLSL}
   ${GRAIN_MOTION_GLSL}
   ${RESPONSE_GLSL}
   void main(){float r=length(position.xy),a=phase*6.2831853,margin=16.;
    float radius=sqrt(mix(pow(range.x+margin,2.),pow(range.y-margin,2.),r*r));
    vec2 p=normalize(position.xy)*radius;
    p+=grainDrift(clock,seed).xy*18.*sqrt(motion);
    p=bandPoint(p);p+=responseCurrent(p,clock)*responseFlow*5.;float attracted=responseGatherPresence(p);p+=responseDisplace(p);gl_Position=projectionMatrix*modelViewMatrix*vec4(p,-26.*depth,1.);
    gl_PointSize=max(1.4,pixels*(1.1+seed*.9));
    if(crisp>.5)gl_PointSize=max(1.,floor(gl_PointSize+.5));
    colour=mix(ink,nextInk,smoothstep(0.,1.,blend));colour.a*=amount*1.25*(.7+.3*sin(r*3.14159));colour.rgb=mix(colour.rgb,vec3(.94,.96,1.),sqrt(attracted)*.85)+responseLighting(p);colour.a=max(colour.a,attracted*1.15*sqrt(min(1.,amount)));
   }`,
   fragmentShader:`uniform float bloomOnly;uniform float bloomCutoff;uniform float crisp;varying vec4 colour;void main(){if(colour.a<.001)discard;if(bloomOnly>.5){float l=dot(colour.rgb*colour.a,vec3(.2126,.7152,.0722));gl_FragColor=vec4(colour.rgb,colour.a*smoothstep(bloomCutoff,bloomCutoff+.12,l)*.6);return;}if(crisp>.5){gl_FragColor=colour;return;}float r=length(gl_PointCoord-.5)*2.;float aa=max(.08,fwidth(r));float soft=1.-smoothstep(.2,1.+aa,r);gl_FragColor=vec4(colour.rgb,colour.a*soft);}`});
  this.mesh=new THREE.Points(this.geometry,this.material);this.mesh.renderOrder=-4;this.mesh.frustumCulled=false;this.count=0;
 }
 render({amount,depth,clock,stamp=clock,calm=false,motion=1,crisp=true,pixels,rimOptions,band,phones=1,budget=1}){
  this.mesh.visible=!!rimOptions&&amount>0;this.count=this.mesh.visible?backgroundGrainCount(phones,budget):0;if(!this.count)return;
  const u=this.material.uniforms;this.geometry.setDrawRange(0,this.count);setBandUniforms(this.material,band);
  // One small colour update at most four times/second. Interpolate the old and
  // new colours, including expiry/turn boundaries, instead of flashing them.
  if(stamp-this.lastColour>=.25||stamp<this.lastColour){
   const t=Math.min(1,Math.max(0,(stamp-this.lastColour)/.25)),f=t*t*(3-2*t),palette=backgroundPalette(rimOptions),[old,next]=this.colours;
   for(let i=0;i<3200;i++)for(let k=0;k<4;k++){const j=i*4+k;old[j]+=(next[j]-old[j])*f;next[j]=palette[Math.min(255,Math.floor(this.phases[i]*256))*4+k];}
   this.geometry.getAttribute('ink').needsUpdate=this.geometry.getAttribute('nextInk').needsUpdate=true;this.lastColour=stamp;
  }
  u.crisp.value=crisp?1:0;u.motion.value=calm?0:motion;u.amount.value=amount;u.depth.value=depth;u.clock.value=clock;u.pixels.value=pixels;u.blend.value=calm?1:Math.min(1,(stamp-this.lastColour)/.25);
  u.range.value.set(band?.sourceInner??rimOptions.handInner??0,band?.sourceOuter??Math.max(396,(rimOptions.trafficRange?.outer??380)+12));
 }
}
