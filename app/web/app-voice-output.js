import {instrumentOutput} from './audio-output.js';
import {fromBase64} from './string-audio.js';
import {stringRoom} from './audio-room.js';

// App announcements overlap. Each can release its own graph while all of them
// share one hardware stream for the duration of the exhibition sound session.
export class AppVoiceOutput {
 constructor(router=instrumentOutput){this.router=router;}
 open(){
  if(!this.context||this.context.state==='closed'){
   this.context=this.router.createContext();
   this.outputs=new Map();this.buffers=new WeakMap();this.ready=null;this.room=null;
  }
  return this.context;
 }
 prepare(ctx=this.open()){
  if(!this.ready){
   this.ready=Promise.all([ctx.resume(),this.router.prepare(ctx),ctx.audioWorklet.addModule(new URL('./voice-reveal-worklet.js',import.meta.url))])
    .then(()=>{if(ctx===this.context)this.room=stringRoom(ctx);})
    .catch(error=>{if(ctx===this.context)this.close();throw error;});
  }
  return this.ready;
 }
 decode(ctx,sample){
  const cache=this.buffers;
  if(!cache.has(sample))cache.set(sample,ctx.decodeAudioData(fromBase64(sample.audio).buffer)
   .catch(error=>{cache.delete(sample);throw error;}));
  return cache.get(sample);
 }
 bus(ctx,track){
  if(ctx!==this.context)throw Error('The app voice output has closed.');
  if(!this.outputs.has(track)){
   const bus=ctx.createGain();
   this.router.connectPhone(ctx,bus,track,{traffic:false,transition:false});
   this.outputs.set(track,bus);
  }
  return this.outputs.get(track);
 }
 connect(ctx,source,track){source.connect(this.bus(ctx,track));}
 close(){
  const ctx=this.context;
  this.context=null;this.ready=null;this.room=null;this.buffers=null;this.outputs?.clear();
  if(ctx){this.router.disconnect(ctx);if(ctx.state!=='closed')void ctx.close().catch(()=>{});}
 }
}
