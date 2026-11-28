import * as THREE from '/circle/vendor/three/three.module.min.js';
import {shakeGrains,shakePoint,selectShakeLinks,shakeLinkFade,shakeSettings} from './centre-shake.js';

// One small reusable mesh, no textures, nearest-neighbour searches or particle pool.
export class ShakeLinks {
 constructor(){
  this.geometry=new THREE.BufferGeometry();
  this.positions=new Float32Array(72*6*3);this.alphas=new Float32Array(72*6);this.sides=new Float32Array(72*6);
  for(const [key,array,size]of [['position',this.positions,3],['alpha',this.alphas,1],['side',this.sides,1]])this.geometry.setAttribute(key,new THREE.BufferAttribute(array,size).setUsage(THREE.DynamicDrawUsage));
  this.material=new THREE.ShaderMaterial({transparent:true,depthTest:false,depthWrite:false,
   uniforms:{colour:{value:new THREE.Color('white')},opacity:{value:1}},
   vertexShader:'attribute float alpha;attribute float side;varying float vAlpha;varying float vSide;void main(){vAlpha=alpha;vSide=side;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:'uniform vec3 colour;uniform float opacity;varying float vAlpha;varying float vSide;void main(){float edge=1.-smoothstep(.65,1.,abs(vSide));gl_FragColor=vec4(colour,opacity*vAlpha*edge);}' });
  this.mesh=new THREE.Mesh(this.geometry,this.material);this.mesh.frustumCulled=false;this.mesh.renderOrder=-1;this.mesh.visible=false;
 }
 update(state,visuals,opacity=1){
  const settings=shakeSettings(visuals),key=[settings.shakeLinks,settings.shakeInnerLinks,settings.shakeLineOpacity].join('/');
  if(key!==this.key){this.key=key;this.edges=selectShakeLinks(settings);}
  this.mesh.visible=!!state&&this.edges.length>0&&opacity>0;if(!this.mesh.visible)return;
  const points=shakeGrains.map(g=>shakePoint(g,state));let vertex=0;
  const corners=[[0,-1],[1,-1],[1,1],[0,-1],[1,1],[0,1]];
  for(const [a,b]of this.edges){
   const from=points[a],to=points[b],dx=to.x-from.x,dy=to.y-from.y,length=Math.max(.001,Math.hypot(dx,dy)),width=settings.shakeLineWidth*.5;
   const nx=-dy/length*width,ny=dx/length*width,alpha=shakeLinkFade(from,to,state.scale);
   for(const [end,side]of corners){const p=end?to:from;this.positions[vertex*3]=p.x+nx*side;this.positions[vertex*3+1]=p.y+ny*side;this.positions[vertex*3+2]=0;this.alphas[vertex]=alpha;this.sides[vertex]=side;vertex++;}
  }
  this.geometry.setDrawRange(0,vertex);for(const attr of Object.values(this.geometry.attributes))attr.needsUpdate=true;
  this.material.uniforms.colour.value.set(visuals.centreColour||'#ffffff').convertLinearToSRGB();
  this.material.uniforms.opacity.value=settings.shakeLineOpacity*opacity;
 }
}
