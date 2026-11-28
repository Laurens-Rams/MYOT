// Allocate a convolution kernel only for a room that will receive notes.
export function openPianoRoom(ctx,mix,impulse){
 if(mix.roomReady)return;
 if(!mix.reverb){
  mix.reverb=ctx.createConvolver();mix.roomBus.connect(mix.reverb);mix.reverb.connect(mix.wet);
 }
 mix.reverb.buffer=impulse;mix.roomReady=true;
}
export function clearPianoRoom(mix){
 if(!mix.roomReady)return;
 mix.roomBus.disconnect(mix.reverb);mix.reverb.disconnect();
 mix.reverb=null;mix.roomReady=false;
}
// The original sample, note-envelope, colour and distance paths feed these
// independent copies of the original final room/compressor/level chain.
// Splitting the common compressor changes only interaction between simultaneous
// phones; one phone retains the original processing and parameter values.
export class PianoStems {
 constructor(audio,router){
  this.audio=audio;this.router=router;const ctx=audio.context;
  audio.analyser.disconnect(ctx.destination);
  this.mixes=audio.tracks.map((track,index)=>{
   const bus=ctx.createGain(),roomBus=ctx.createGain(),dry=ctx.createGain(),wet=ctx.createGain(),reverb=ctx.createConvolver(),compressor=ctx.createDynamicsCompressor(),master=ctx.createGain(),analyser=ctx.createAnalyser(),leftHand=ctx.createStereoPanner();
   analyser.fftSize=1024;master.gain.value=0;leftHand.pan.value=-.5;
   for(const key of ['threshold','knee','ratio','attack','release'])compressor[key].value=audio.compressor[key].value;
   bus.connect(dry);roomBus.connect(reverb);reverb.connect(wet);dry.connect(compressor);wet.connect(compressor);compressor.connect(master);master.connect(analyser);
   leftHand.connect(bus);router.connectPhone(ctx,analyser,index+1);
   track.direct.disconnect(audio.bus);track.direct.connect(bus);track.room.disconnect(audio.roomBus);track.room.connect(roomBus);
   return {bus,roomBus,dry,wet,reverb,compressor,master,analyser,leftHand,samples:new Float32Array(1024)};
  });
  this.update();
 }
 update(){const a=this.audio,t=a.currentTime;for(const m of this.mixes){m.master.gain.setTargetAtTime(a.enabled?a.params.volume*.55:0,t,.025);m.dry.gain.setTargetAtTime(1-a.params.reverb*.35,t,.025);m.wet.gain.setTargetAtTime(a.params.reverb*.8,t,.025);}}
 resume(){for(const m of this.mixes){m.master.gain.cancelScheduledValues(this.audio.currentTime);m.master.gain.setTargetAtTime(this.audio.params.volume*.55,this.audio.currentTime,.015);}}
 stop(){for(const m of this.mixes){m.master.gain.cancelScheduledValues(this.audio.currentTime);m.master.gain.setTargetAtTime(0,this.audio.currentTime,.005);clearPianoRoom(m);}}
 peak(){let peak=0;for(const m of this.mixes){m.analyser.getFloatTimeDomainData(m.samples);for(const v of m.samples)peak=Math.max(peak,Math.abs(v));}return peak;}
}
