import {KineticEngine} from './layer-engine.js';
class KineticProcessor extends AudioWorkletProcessor{
 constructor(){super();this.e=new KineticEngine(sampleRate);this.e.frame=currentFrame;this.blocks=0;
  this.port.onmessage=({data})=>this.e.send(data);
 }
 process(inputs,outputs){const out=outputs[0];if(!out?.length)return true;
  for(let i=0;i<out[0].length;i++){const [l,r]=this.e.tick();out[0][i]=l;if(out[1])out[1][i]=r;}
  if(this.e.events.length){this.port.postMessage({events:this.e.events});this.e.events=[];}
  if(++this.blocks%12===0){this.port.postMessage({peak:this.e.peak,voices:this.e.active,parts:[...new Set(this.e.voices.filter(v=>!v.dead).map(v=>v.part))],frame:this.e.frame});this.e.peak=0;}
  return true;
 }
}
registerProcessor('airfield-kinetic',KineticProcessor);
