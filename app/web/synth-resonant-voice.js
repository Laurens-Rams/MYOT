// Selected resonant audition B: pitched harmonic saw, moving resonant opening.
// Harmonic recurrence avoids thirty trigonometric calls per audio sample.
const TAU=2*Math.PI;
export function resonantTone(v,rate,frame,filter=0){
 const frequency=v.d*rate,age=(frame-v.start)/rate;
 if(!v.resonantWeights||frame%16===0){
  const count=Math.min(30,Math.floor(rate*.42/frequency));
  v.resonantWeights??=new Float64Array(count);
  const cutoff=(700+(2200+2600*v.resonantSize)*Math.exp(-age/.095))*(1-.65*filter);
  for(let k=1;k<=count;k++){
   const ratio=k*frequency/cutoff;
   v.resonantWeights[k-1]=1/(Math.sqrt((1-ratio*ratio)**2+(ratio/2.2)**2)*k**1.18);
  }
 }
 const sin=Math.sin(TAU*v.p),cos=Math.cos(TAU*v.p);let previous=0,current=sin,sum=0;
 for(const weight of v.resonantWeights){sum+=current*weight;const next=2*cos*current-previous;previous=current;current=next;}
 return Math.tanh(sum*.7)*.8;
}
export function resonantEnvelope(v,frame,rate,held){
 const age=(frame-v.start)/rate;
 if(!held&&v.resonantStop===undefined)v.resonantStop=frame;
 const tail=v.resonantStop===undefined?1:Math.exp(-(frame-v.resonantStop)/(rate*Math.min(.07,(v.releaseCap??v.packetRelease??.2)/6)));
 return (.12+.88*v.energy)*(1-Math.exp(-age/.0035))*Math.exp(-age/(.16+.09*v.resonantSize))*tail;
}
