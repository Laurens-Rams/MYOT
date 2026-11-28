import * as THREE from '/circle/vendor/three/three.module.min.js';
import {bloomKernel} from './bloom-kernel.js';
const vertex=`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const bright=`varying vec2 vUv;uniform sampler2D image;uniform vec2 pixel;uniform float cutoff;
vec4 light(vec2 p){vec4 c=texture2D(image,p);float l=dot(c.rgb,vec3(.2126,.7152,.0722));return c*smoothstep(cutoff,max(cutoff+.001,min(1.,cutoff+.12)),l);}
void main(){gl_FragColor=(light(vUv+pixel)+light(vUv-pixel)+light(vUv+vec2(pixel.x,-pixel.y))+light(vUv+vec2(-pixel.x,pixel.y)))*.25;}`;
const blur=`varying vec2 vUv;uniform sampler2D image;uniform vec2 stepSize;uniform float centre;uniform vec2 kernel[8];
void main(){vec4 c=texture2D(image,vUv)*centre;for(int i=0;i<8;i++){vec2 d=stepSize*kernel[i].x;c+=(texture2D(image,vUv+d)+texture2D(image,vUv-d))*kernel[i].y;}gl_FragColor=c;}`;
const composite=`varying vec2 vUv;uniform sampler2D image;uniform sampler2D glow;uniform float bloom;uniform float grain;uniform float clock;
float noise(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float calmGrain(vec2 p){float frame=floor(clock),t=fract(clock);t=t*t*(3.-2.*t);return mix(noise(p+frame*17.),noise(p+(frame+1.)*17.),t);}
// Source and bloom are premultiplied; retain alpha so empty pixels reveal CSS.
void main(){vec4 c=texture2D(image,vUv);if(bloom>0.)c+=texture2D(glow,vUv)*bloom;if(grain>0.)c.rgb*=1.+(calmGrain(gl_FragCoord.xy)-.5)*grain*.7;gl_FragColor=clamp(c,0.,1.);}`;
const mat=(fragmentShader,uniforms)=>new THREE.ShaderMaterial({vertexShader:vertex,fragmentShader,uniforms,depthTest:false,depthWrite:false});
export class SceneFinish{
 constructor(renderer){
  this.renderer=renderer;this.scene=new THREE.Scene();this.camera=new THREE.Camera();
  this.quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2));this.quad.frustumCulled=false;this.scene.add(this.quad);
  this.main=new THREE.WebGLRenderTarget(1,1,{samples:4,depthBuffer:false});
  this.a=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});this.b=this.a.clone();
  this.bright=mat(bright,{image:{value:null},pixel:{value:new THREE.Vector2()},cutoff:{value:.65}});
  this.blur=mat(blur,{image:{value:null},stepSize:{value:new THREE.Vector2()},centre:{value:1},kernel:{value:Array.from({length:8},()=>new THREE.Vector2())}});
  this.composite=mat(composite,{image:{value:this.main.texture},glow:{value:this.a.texture},bloom:{value:0},grain:{value:0},clock:{value:0}});
 }
 size(width,height=width,bloomWidth=width,bloomHeight=height){if(this.width===width&&this.height===height)return;this.width=width;this.height=height;this.small=Math.max(64,Math.ceil(bloomWidth/4));this.smallHeight=Math.max(64,Math.ceil(bloomHeight/4));this.main.setSize(width,height);this.a.setSize(this.small,this.smallHeight);this.b.setSize(this.small,this.smallHeight);}
 pass(material,target){this.quad.material=material;this.renderer.setRenderTarget(target);this.renderer.render(this.scene,this.camera);}
 finish(now,{pianoBloom=.65,pianoBloomRadius=1,pianoBloomThreshold=.65,pianoGrain=.12,pianoGrainSpeed=.2,reduceMotion=false},grainGlow=null){
  let passes=1;
  if(pianoBloom>0){
   const u=this.bright.uniforms;u.image.value=this.main.texture;u.pixel.value.set(1/this.width,1/this.height);u.cutoff.value=pianoBloomThreshold;this.pass(this.bright,this.a);
   if(grainGlow)grainGlow(this.a,this.small);
   const b=this.blur.uniforms;
   if(this.kernelRadius!==pianoBloomRadius){this.kernelRadius=pianoBloomRadius;const k=bloomKernel(pianoBloomRadius);b.centre.value=k.centre;
    for(let i=0;i<8;i++)b.kernel.value[i].set(k.pairs[i*2],k.pairs[i*2+1]);}
   b.image.value=this.a.texture;b.stepSize.value.set(1/this.small,0);this.pass(this.blur,this.b);
   b.image.value=this.b.texture;b.stepSize.value.set(0,1/this.smallHeight);this.pass(this.blur,this.a);passes+=3;
  }
  const u=this.composite.uniforms;u.bloom.value=pianoBloom;u.grain.value=pianoGrain;u.clock.value=reduceMotion?0:(now/1000*pianoGrainSpeed)%8192;
  this.pass(this.composite,null);return passes;
 }
}
