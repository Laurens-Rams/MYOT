import {PianoEngine} from './piano-engine.js';

// Same local Piano Genie inference as Piano; only the audio sink differs.
// No Piano samples or second AudioContext, and no authored replacement pitches.
export class SpotifySynthPlayer {
 constructor({context,send,onNote=()=>{},engineFactory=o=>new PianoEngine(o)}){
  Object.assign(this,{context,send,onNote});this.tracks=new Map();this.error=null;this.epoch=0;
  const owner=this;
  this.engine=engineFactory({onNote:event=>onNote({...event,model:true}),audio:{
   get context(){return context();},get currentTime(){return context()?.currentTime??0;},
   resume:async()=>{},load:async done=>done?.(0,0),peak:()=>0,setSound(){},dispose(){},
   play(hit){
    if(!owner.tracks.get(hit.track)?.gate||!owner.active||context()?.state!=='running')return null;
    const at=context().currentTime;
    send(hit.track,{activityHit:{...hit,note:hit.note,strength:hit.velocity*(hit.voiceGain??1),
     delay:Math.max(0,Math.min(.2,(hit.time??at)-at)),layer:hit.group}});
    return Math.max(at,hit.time??at);
   },
   releaseGroup(group,track=null,duration=.08){for(const [n] of owner.tracks)if(track===null||n===track)send(n,{activityRelease:{group,duration}});},
   releaseTrack(track){send(track,{activityRelease:{group:null,duration:.08}});},
   stop(){for(const [n] of owner.tracks)send(n,{activityRelease:{group:null,duration:.08}});}
  }});
 }
 start(){
  if(this.active)return this.loading;
  this.active=true;this.error=null;const epoch=++this.epoch;
  this.loading=this.engine.start().catch(e=>{if(epoch===this.epoch)this.error=e.message;}).finally(()=>{if(epoch===this.epoch)this.loading=null;});
  return this.loading;
 }
 sync(track,source,gate){
  const prior=this.tracks.get(track);
  if(prior&&(prior.source!==source||prior.gate&&!gate))this.engine.resetTrack(track);
  this.tracks.set(track,{source,gate});
  if(gate&&!this.active)void this.start();
 }
 play(track,hit){
  if(!this.tracks.get(track)?.gate)return;
  if(!hit.modelOnly){this.send(track,{activityHit:hit});this.onNote({...hit,track,velocity:hit.strength,model:false});return;}
  if(this.engine.phase!=='ready'||!hit.keyList?.length)return; // Never queue stale actions while loading.
  const at=this.context()?.currentTime??0;
  return this.engine.hit({...hit,track,time:at,validUntil:at+.12,group:hit.layer,reason:'Traffic',
   velocity:hit.strength,keyList:hit.keyList,harmonyKeys:hit.keyList,chordLevel:1,
   modelOnly:true,temperature:.28,repeatLimit:1,soloFreedom:true,deltaTime:hit.deltaTime??.24});
 }
 status(){return this.error?'Melody model unavailable · restart sound':this.loading?'Loading Piano Genie…':this.engine.phase==='ready'?'Piano Genie ready':'Waiting';}
 stop(){++this.epoch;this.active=false;this.loading=null;this.engine.dispose();this.tracks.clear();}
}
