// Shared transparent finish for the circle's traffic, text and musical ink.
// Two reused quarter-size targets: bright pass, contiguous Gaussian, composite.
import {bloomKernel} from './bloom-kernel.js';
const VERTEX=`#version 300 es
out vec2 uv;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}`;
const BRIGHT=`#version 300 es
precision highp float;in vec2 uv;out vec4 outColor;
uniform sampler2D image;uniform vec2 sourcePixel;uniform float cutoff;
vec4 light(vec2 p){vec4 c=texture(image,p);
 float luminance=dot(c.rgb,vec3(.2126,.7152,.0722));
 float bright=smoothstep(cutoff, max(cutoff+.001,min(1.,cutoff+.12)),luminance);
 return c*bright;}
void main(){outColor=(light(uv+sourcePixel)+light(uv-sourcePixel)
 +light(uv+vec2(sourcePixel.x,-sourcePixel.y))+light(uv+vec2(-sourcePixel.x,sourcePixel.y)))*.25;}`;
const BLUR=`#version 300 es
precision highp float;in vec2 uv;out vec4 outColor;
uniform sampler2D image;uniform vec2 stepSize;uniform float centre;uniform vec2 kernel[8];
void main(){outColor=texture(image,uv)*centre;
 for(int i=0;i<8;i++){
  vec2 offset=stepSize*kernel[i].x;
  outColor+=(texture(image,uv+offset)+texture(image,uv-offset))*kernel[i].y;
 }}`;
const COMPOSITE=`#version 300 es
precision highp float;in vec2 uv;out vec4 outColor;
uniform sampler2D image;uniform sampler2D glow;
uniform float bloom;uniform float grain;uniform float clock;
float noise(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float calmGrain(vec2 p){float frame=floor(clock),t=fract(clock);t=t*t*(3.-2.*t);return mix(noise(p+frame*17.),noise(p+(frame+1.)*17.),t);}
void main(){vec4 sharp=texture(image,uv),soft=texture(glow,uv)*bloom;
// Preserve crisp source ink. Only thresholded light contributes a halo.
vec4 c=min(vec4(1.),sharp+soft);
float textureAmount=1.+(calmGrain(gl_FragCoord.xy)-.5)*grain*.7;
c*=textureAmount;outColor=clamp(c,0.,1.);}`;
function program(gl,fragment){
 const p=gl.createProgram();
 for(const [type,code] of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,fragment]]){
  const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const message=gl.getShaderInfoLog(s);gl.deleteShader(s);gl.deleteProgram(p);throw Error(message);}
  gl.attachShader(p,s);gl.deleteShader(s);
 }
 gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
 const u={};for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){const {name}=gl.getActiveUniform(p,i);u[name]=gl.getUniformLocation(p,name);}
 return {p,u};
}
export class PianoFinish{
 constructor(canvas){
  this.canvas=canvas;this.dirty=false;this.frames=0;this.passes=0;
  const doc=canvas.ownerDocument;
  this.gl=doc&&canvas.dataset.pianoFinish!=='plain'?canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,stencil:false,premultipliedAlpha:true,powerPreference:'low-power'}):null;
  this.source=this.gl?doc.createElement('canvas'):canvas;
  this.ink=this.source.getContext('2d');
  if(this.gl){
   try{this.init();}catch{
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    // A graphics-driver failure must not take down the live traffic view.
    const replacement=canvas.cloneNode(false);replacement.dataset.pianoFinish='plain';canvas.replaceWith(replacement);
    this.canvas=this.source=replacement;this.gl=null;this.ink=replacement.getContext('2d');return;
   }
   this.contextLost=e=>{e.preventDefault();this.lost=true;};
   this.contextRestored=()=>{try{this.init();this.size=0;this.lost=false;}catch{this.lost=true;}};
   canvas.addEventListener('webglcontextlost',this.contextLost);
   canvas.addEventListener('webglcontextrestored',this.contextRestored);
  }
 }
 init(){
  const g=this.gl;this.bright=program(g,BRIGHT);this.blur=program(g,BLUR);this.composite=program(g,COMPOSITE);
  this.vao=g.createVertexArray();this.fbo=g.createFramebuffer();
  this.textures=Array.from({length:3},()=>{const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);
   g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);
   g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);return t;});
 }
 begin(size){
  if(this.lost)return null;
  if(this.size!==size){
   this.size=size;this.canvas.width=this.canvas.height=size;this.source.width=this.source.height=size;
   this.small=Math.max(64,Math.ceil(size/4));
   if(this.gl)for(let i=0;i<3;i++){this.bind(i);const s=i?this.small:size;this.gl.texImage2D(this.gl.TEXTURE_2D,0,this.gl.RGBA,s,s,0,this.gl.RGBA,this.gl.UNSIGNED_BYTE,null);}
  }
  this.ink.setTransform(size/900,0,0,size/900,0,0);this.ink.clearRect(0,0,900,900);return this.ink;
 }
 bind(index,unit=0){const g=this.gl;g.activeTexture(g.TEXTURE0+unit);g.bindTexture(g.TEXTURE_2D,this.textures[index]);}
 target(index){const g=this.gl;g.bindFramebuffer(g.FRAMEBUFFER,index===null?null:this.fbo);if(index!==null)g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,this.textures[index],0);}
 finish(now,{bloom=.65,grain=.12,grainSpeed=.2,threshold=.65,radius=1,attack=0,reduceMotion=false}={}){
  this.dirty=true;this.frames++;this.passes=0;
  if(!this.gl||this.lost)return;
  const g=this.gl;g.bindVertexArray(this.vao);g.disable(g.BLEND);
  this.bind(0);g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,true);g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
  g.texSubImage2D(g.TEXTURE_2D,0,0,0,g.RGBA,g.UNSIGNED_BYTE,this.source);
  if(bloom>0){
   g.viewport(0,0,this.small,this.small);
   const bright=this.bright;g.useProgram(bright.p);g.uniform1i(bright.u.image,0);
   g.uniform2f(bright.u.sourcePixel,1/this.size,1/this.size);g.uniform1f(bright.u.cutoff,Math.max(0,Math.min(1,threshold)));
   this.target(1);g.drawArrays(g.TRIANGLES,0,3);this.passes++;
   if(this.kernelRadius!==radius){this.kernelRadius=radius;this.kernel=bloomKernel(radius);}
   const {p,u}=this.blur;g.useProgram(p);g.uniform1i(u.image,0);
   g.uniform1f(u.centre,this.kernel.centre);g.uniform2fv(u['kernel[0]'],this.kernel.pairs);
   this.bind(1);g.uniform2f(u.stepSize,1/this.small,0);this.target(2);g.drawArrays(g.TRIANGLES,0,3);
   this.bind(2);g.uniform2f(u.stepSize,0,1/this.small);this.target(1);g.drawArrays(g.TRIANGLES,0,3);this.passes+=2;
  }
  const {p,u}=this.composite;g.useProgram(p);this.bind(0);this.bind(1,1);g.uniform1i(u.image,0);g.uniform1i(u.glow,1);
  g.uniform1f(u.bloom,Math.max(0,Math.min(4,bloom))*(.8+.55*attack));g.uniform1f(u.grain,Math.max(0,Math.min(1,grain)));
  g.uniform1f(u.clock,reduceMotion?0:(now/1000*grainSpeed)%8192);
  this.target(null);g.viewport(0,0,this.size,this.size);g.drawArrays(g.TRIANGLES,0,3);this.passes++;
 }
 dispose(){
  const gl=this.gl;
  if(!gl)return;
  this.canvas.removeEventListener('webglcontextlost',this.contextLost);
  this.canvas.removeEventListener('webglcontextrestored',this.contextRestored);
  if(!gl.isContextLost()){
   for(const texture of this.textures)gl.deleteTexture(texture);
   for(const pass of [this.bright,this.blur,this.composite])gl.deleteProgram(pass.p);
   gl.deleteFramebuffer(this.fbo);gl.deleteVertexArray(this.vao);
   gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  this.gl=null;
 }
 clear(){
  if(!this.dirty)return;this.dirty=false;this.passes=0;
  if(this.gl&&!this.lost){this.target(null);this.gl.clearColor(0,0,0,0);this.gl.clear(this.gl.COLOR_BUFFER_BIT);}
  else if(!this.gl){this.ink.setTransform(1,0,0,1,0,0);this.ink.clearRect(0,0,this.canvas.width,this.canvas.height);}
 }
}
