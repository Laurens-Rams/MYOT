// A short tempo-locked layer. No kit MIDI, pitch wheel or Maps layer is changed.
export class DrumShaker {
 constructor(cue){this.cue=cue;this.sessions=new Map();this.buffers=[];}
 async load(){
  if(this.buffers.length)return;
  this.loading??=import('./drum-shaker-samples.js').then(async ({SHAKER_SAMPLES})=>{
   this.buffers=await Promise.all(['soft','accent'].map(name=>this.cue.context.decodeAudioData(Uint8Array.from(atob(SHAKER_SAMPLES[name]),c=>c.charCodeAt(0)).buffer)));
  }).catch(e=>{this.loading=null;throw e;});
  return this.loading;
 }
 start(track,settings,now,timing,volume=1){
  if(!this.buffers.length||!(settings.amount>0)||!(settings.shakerLevel>0))return false;
  this.cancel(track);const division=settings.shakerDivision===.5?.5:.25;
  this.sessions.set(track,{start:now,hold:settings.hold,end:now+settings.hold+settings.release,release:settings.release,
   next:Math.ceil((timing.beat-1e-6)/division)*division,division,index:0,amount:settings.amount*settings.shakerLevel,volume});return true;
 }
 tick(now,clock){
  for(const [track,s]of this.sessions){
   if(now>=s.end){this.sessions.delete(track);continue;}
   const timing=clock(track);if(!timing||!Number.isFinite(timing.beat))continue;
   // Skip missed time; a background stall must not dump a backlog of rattles.
   s.next=Math.max(s.next,Math.ceil((timing.beat-.12*timing.bpm/60)/s.division)*s.division);
   while(timing.timeFor(s.next)<=now+.055){
    const at=timing.timeFor(s.next);s.next+=s.division;if(at>=s.end)break;
    const fade=Math.min(1,Math.max(0,(s.end-at)/s.release));
    const index=s.index++,accent=index%4===2,weight=[.8,.43,1,.53][index%4];
    this.hit(track,Math.max(0,at-now),s.amount*s.volume*weight*fade,accent,index);
   }
  }
 }
 hit(track,delay,amount,accent,index){
  const c=this.cue,ctx=c.context;if(ctx?.state!=='running'||amount<=0)return;
  if(!this.outputs)this.outputs=Array.from({length:5},(_,i)=>{const g=ctx.createGain();g.gain.value=.65;c.router.connectPhone(ctx,g,i+1,{traffic:false});return g;});
  const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner(),at=ctx.currentTime+delay;
  source.buffer=this.buffers[accent?1:0];pan.pan.value=index%2?.28:-.28;const length=Math.min(.32,source.buffer.duration);gain.gain.setValueAtTime(.26*amount,at);gain.gain.setValueAtTime(.26*amount,at+Math.max(0,length-.02));gain.gain.linearRampToValueAtTime(0,at+length);
  source.connect(gain);gain.connect(pan);pan.connect(this.outputs[track-1]);
  const voice={source,gain,pan,track,shaker:true};c.voices.add(voice);source.onended=()=>{source.disconnect();gain.disconnect();pan.disconnect();c.voices.delete(voice);};source.start(at);source.stop(at+Math.min(.32,source.buffer.duration));
 }
 cancel(track){
  if(track===undefined)this.sessions.clear();else this.sessions.delete(track);
  for(const v of this.cue.voices)if(v.shaker&&(track===undefined||v.track===track)){const t=this.cue.context.currentTime;v.gain.gain.cancelScheduledValues(t);v.gain.gain.setTargetAtTime(0,t,.01);try{v.source.stop(t+.05);}catch{}}
 }
}
