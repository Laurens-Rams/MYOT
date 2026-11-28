import {TextureDSP} from './texture-dsp.js';
import {TextureCrossfade} from './texture-crossfade.js';

class TextureProcessor extends AudioWorkletProcessor {
 constructor(options){
  super();
  const initial=options?.processorOptions||{};
  this.layered=initial.profileKey!==undefined;
  this.engine=this.layered?new TextureCrossfade(sampleRate):new TextureDSP(sampleRate);
  this.fadeFrames=Math.max(2,Math.round(.004*sampleRate));
  this.remaining=0;this.lastLeft=0;this.lastRight=0;this.hasOutput=false;
  this.apply(initial);
  this.lease=Math.round((initial.lease||0)*sampleRate)||-1;
  this.port.onmessage=({data})=>{
   const wasEnabled=this.settings?.enabled,wasPlaying=this.lease>0,oldMode=this.settings?.mode;
   if(data.reset)this.engine.reset();
   if(data.settings)this.apply(data);
   if(data.lease!==undefined){
    const frames=Math.round(Math.max(0,Math.min(2,data.lease))*sampleRate);
    if(!frames&&wasPlaying&&!data.reset)this.engine.reset();
    this.lease=frames||-1;
   }
   if(data.reset||wasPlaying!==(this.lease>0)||wasEnabled!==this.settings?.enabled||
      (!this.layered&&oldMode!==this.settings?.mode))this.beginFade();
   if(data.ack)this.port.postMessage({ack:data.ack,enabled:this.settings?.enabled,lease:this.lease});
  };
 }
 apply(data){
  this.settings=data.settings||{};
  if(this.layered)this.engine.set(this.settings,data.bpm,data.profileKey??'base',data.fadeSeconds);
  else this.engine.set(this.settings,data.bpm);
 }
 beginFade(){
  if(!this.hasOutput)return;
  // The effect can be reset between two render blocks while its wet bus
  // is still audible. Join the last rendered sample to the new signal.
  this.fromLeft=this.lastLeft;this.fromRight=this.lastRight;this.remaining=this.fadeFrames;
 }
 process(inputs,outputs){
  const input=inputs[0],out=outputs[0],left=input?.[0],right=input?.[1]??left;
  for(let i=0;i<out[0].length;i++){
   let l=left?.[i]??0,r=right?.[i]??0;
   if(this.lease>0){
    this.lease--;
    const y=this.engine.process(l,r);l=y[0];r=y[1];
   }else if(this.lease===0){
    this.engine.reset();this.lease=-1;this.beginFade();
   }
   if(this.remaining>0){
    const t=this.remaining/this.fadeFrames,w=t*t*(3-2*t);
    l+=(this.fromLeft-l)*w;r+=(this.fromRight-r)*w;this.remaining--;
   }
   out[0][i]=l;out[1][i]=r;this.lastLeft=l;this.lastRight=r;this.hasOutput=true;
  }
  return true;
 }
}
registerProcessor('airfield-textures',TextureProcessor);
