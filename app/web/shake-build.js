// Nearby accepted shakes form one gesture. Only a new accepted observation can
// extend playback or confirm elapsed build time across a brief detection gap.
export class ShakeBuild {
 constructor(){this.level=0;this.active=false;this.elapsed=0;this.lastMovement=-Infinity;this.lastSample=-Infinity;this.lastTrigger=-Infinity;this.sustained=0;this.progress=0;this.required=5;}
 get musicalLevel(){return [0,0,1,2,4][this.level];}
 update(frame,now,threshold=7,build=5,reset=1,pause=2){
  build=Math.max(1,build);reset=Math.max(.2,reset);pause=Math.max(.3,Math.min(4,pause));this.required=build;this.window=pause;this.pause=pause;
  const was=this.active,at=Number.isFinite(frame.at)?frame.at:now,gap=now-this.lastMovement;
  const connected=frame.connected!==false,fresh=connected&&frame.rateFresh!==false&&frame.fresh!==false&&!frame.guarded;
  if(!connected){this.elapsed=0;this.level=0;this.active=false;this.lastMovement=-Infinity;return false;}
  if(gap>=pause+reset){this.elapsed=0;this.level=0;}
  const moving=fresh&&at>this.lastSample&&Number.isFinite(frame.controlRate)&&frame.controlRate>=(was&&gap<pause?Math.max(3.01,threshold*.5):threshold);
  if(moving){
   if(gap<=pause)this.elapsed=Math.min(build,this.elapsed+Math.max(0,gap));
   this.lastMovement=now;this.lastTrigger=now;
   this.level=Math.min(4,1+Math.floor(3*this.elapsed/build+1e-8));
  }
  this.active=connected&&now-this.lastMovement<pause;this.lastSample=Math.max(this.lastSample,at);
  this.bridging=this.active&&!moving;this.progress=Math.min(build,this.elapsed);this.sustained=this.progress/build;
  return moving&&!was;
 }
}
