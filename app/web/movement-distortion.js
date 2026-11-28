// A parallel soft clipper: no oscillator, retrigger or synthetic note source.
export function distortionCurve(){return Float32Array.from({length:4097},(_,i)=>.23*Math.tanh(9*(i/2048-1)));}
export function movementDistortion(context,source){
 if(!context.createWaveShaper)return null;
 const dry=context.createGain(),wet=context.createGain(),shape=context.createWaveShaper(),out=context.createGain();
 shape.curve=distortionCurve();shape.oversample='2x';dry.gain.value=1;wet.gain.value=0;
 source.connect(dry);source.connect(shape);shape.connect(wet);dry.connect(out);wet.connect(out);
 return {out,dry,wet,shape};
}
export function setDistortion(route,amount){
 if(!route)return;const {context,distortion:d}=route;if(!d||context.state==='closed')return;
 const now=context.currentTime,mix=Math.max(0,Math.min(1,amount))*.8;
 for(const [param,value,rest] of [[d.dry.gain,1-mix,1],[d.wet.gain,mix,0]]){
  if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(now);else param.cancelScheduledValues(now);
  param.setTargetAtTime(value,now,.015);param.setTargetAtTime(rest,now+.25,.04);
 }
}
