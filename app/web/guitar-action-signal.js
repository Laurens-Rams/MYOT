// Passive taps on the new voice and the shared phone mix. No output or gain
// change: these distinguish accepting a cue from producing browser audio.
export class GuitarActionSignal {
 constructor(ctx,voice,mix,route){
  this.ctx=ctx;this.next=0;this.samples=new Float32Array(512);
  this.taps=[voice,mix,route].map(source=>{if(!source)return null;const meter=ctx.createAnalyser();meter.fftSize=512;source.connect(meter);return meter;});
 }
 read(now){
  if(now<this.next)return null;this.next=now+80;
  const peaks=this.taps.map(meter=>{if(!meter)return null;meter.getFloatTimeDomainData(this.samples);let peak=0;for(const n of this.samples)peak=Math.max(peak,Math.abs(n));return peak;});
  return {context:this.ctx.state,voicePeak:peaks[0],mixPeak:peaks[1],routePeak:peaks[2]};
 }
}
