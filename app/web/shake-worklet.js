import {ShakeDSP} from './shake-dsp.js';
class ShakeProcessor extends AudioWorkletProcessor{
 constructor(){super();this.dsp=new ShakeDSP(sampleRate);this.port.onmessage=({data})=>this.dsp.set(data);}
 process(inputs,outputs){const input=inputs[0]||[],out=outputs[0];
  if(this.dsp.copyDryBlock(input,out))return true;
  for(let i=0;i<out[0].length;i++){const l=input[0]?.[i]||0,r=input[1]?.[i]??l,y=this.dsp.process(l,r);out[0][i]=y[0];out[1][i]=y[1];}return true;}
}registerProcessor('airfield-shake',ShakeProcessor);
