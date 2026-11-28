import * as THREE from '/circle/vendor/three/three.module.min.js';
import {responseUniforms,applyResponse,responseValue} from './musical-response.js';
// Four soft local pools, eight triangles in one existing scene pass. Unlike
// tinting occupied geometry, these also illuminate the empty space at a source.
export class ResponsePools{
 constructor(){
  this.geometry=new THREE.BufferGeometry();const positions=[],indices=[];
  for(let i=0;i<4;i++)for(const [x,y]of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){positions.push(x,y,0);indices.push(i);}
  this.geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));this.geometry.setAttribute('source',new THREE.Float32BufferAttribute(indices,1));
  this.material=new THREE.ShaderMaterial({transparent:true,depthTest:false,depthWrite:false,blending:THREE.AdditiveBlending,
   uniforms:{...responseUniforms(),depth:{value:1},radius:{value:95},ensemble:{value:1}},
   vertexShader:`attribute float source;uniform vec4 responseFields[4];uniform vec3 responseColours[4];uniform float responseLightLevels[4];uniform float responseLight;uniform float depth;uniform float radius;uniform float ensemble;varying vec2 uvPool;varying vec4 lightPool;
   void main(){int i=int(source);uvPool=position.xy;float energy=responseLightLevels[i];
    lightPool=vec4(responseColours[i],energy*responseLight*ensemble);
    vec3 p=vec3(responseFields[i].xy+position.xy*radius,-9.*depth);gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    if(lightPool.a<.001)gl_Position=vec4(2.,2.,2.,1.);
   }`,
   fragmentShader:`varying vec2 uvPool;varying vec4 lightPool;void main(){float d=dot(uvPool,uvPool);if(d>1.)discard;
    float glow=(.42*exp(-3.8*d)+.58*exp(-24.*d))*(1.-smoothstep(.65,1.,d));
    gl_FragColor=vec4(lightPool.rgb,glow*lightPool.a*.9);
   }`});
  this.mesh=new THREE.Mesh(this.geometry,this.material);this.mesh.renderOrder=-3;this.mesh.frustumCulled=false;
 }
 update(frame,v,depth,band){applyResponse(this.material,frame,v);const u=this.material.uniforms;
  u.depth.value=depth;u.radius.value=band?Math.min(110,60+(band.outer-band.inner)*.5):115;
  u.ensemble.value=Math.max(.6,1-((v.performanceEnsemble||1)-1)*.09);
  this.mesh.visible=responseValue(v,'responseLight')>0&&frame.lightLevels.some(x=>x>.001);
 }
}
