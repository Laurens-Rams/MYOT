import {DubGesture,DUB_SOUND} from './dub-instrument.js';
import {DistancePulse} from './distance-playing.js';

export function dubVoice(ctx,room,createNode=context=>new AudioWorkletNode(context,'dub-memory',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]})){
 const node=createNode(ctx);
 const high=ctx.createBiquadFilter(),low=ctx.createBiquadFilter(),dry=ctx.createGain(),wet=ctx.createGain(),reverb=ctx.createConvolver();
 const compressor=ctx.createDynamicsCompressor(),output=ctx.createGain(),movementTone=ctx.createBiquadFilter(),pan=ctx.createStereoPanner();
 movementTone.type='lowpass';movementTone.frequency.value=11000;movementTone.Q.value=.5;
 high.type='highpass';high.frequency.value=65;low.type='lowpass';low.frequency.value=11000;low.Q.value=.5;
 dry.gain.value=1-DUB_SOUND.space*.25;wet.gain.value=DUB_SOUND.space*.85;reverb.buffer=room;
 Object.entries({threshold:-12,knee:12,ratio:3,attack:.006,release:.15}).forEach(([k,v])=>compressor[k].value=v);
 node.connect(high);high.connect(low);low.connect(dry);dry.connect(compressor);low.connect(reverb);reverb.connect(wet);wet.connect(compressor);compressor.connect(movementTone);movementTone.connect(pan);pan.connect(output);output.gain.value=0;
 node.port.postMessage({gate:false,leaseMs:250});
 return {node,output,dry,wet,compressor,movementTone,pan,gesture:new DubGesture(),distancePulse:new DistancePulse()};
}

// Retain the audio graph, but discard musical history on an app handover.
export function resetDubVoice(voice){
 const audio=new Set(['node','output','dry','wet','compressor','movementTone','pan']);
 for(const key of Object.keys(voice))if(!audio.has(key))delete voice[key];
 voice.gesture=new DubGesture();voice.distancePulse=new DistancePulse();
 return voice;
}
