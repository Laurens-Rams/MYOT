import {SynthFieldEngine} from './synth-field-engine.js';
// Prepared once away from the main thread. Playback only resamples this short
// real Synth Field voice; it adds no continuously running synthesis worklet.
export function openingSynthSamples(rate=24000){
 const engine=new SynthFieldEngine(rate),left=new Float32Array(Math.ceil(rate*1.3)),right=new Float32Array(left.length);
 engine.set({gate:true,leaseMs:1000,activityMode:true,bedBreathing:false,bed_level:0,burst_level:1,attack:.018,decay:.5,brightness:.6,friction:.25,echo:0,feedback:0,width:.5});
 engine.set({activityHit:{note:72,layer:'app-opening',strength:.5,duration:.36,release:.3,burstBlend:.65}});
 for(let i=0;i<left.length;i+=128)engine.process(left.subarray(i,i+128),right.subarray(i,i+128));
 return [left,right];
}
