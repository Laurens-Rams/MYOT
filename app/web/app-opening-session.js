import {appOpeningRows,AppOpeningGate,drumOpeningTiming} from './app-opening-model.js';
import {loadSoundSettings} from './sound-transitions.js';
export class AppOpeningSession {
 constructor({audio,layers,now=()=>performance.now(),settings=loadSoundSettings,beatAt=()=>0}={}){Object.assign(this,{audio,layers,now,settings,beatAt});this.gate=new AppOpeningGate();this.playing=new Map();}
 drumEntryWait(track,state,receivedAt=this.now()){
  const options=this.settings();
  if(options.appCues===false||!(options.appCueLevel>0)||!this.audio.ready)return 0;
  const row=appOpeningRows(state,this.now(),receivedAt).find(r=>r.track===track),old=this.gate.previous.get(track);
  if(!(row?.ready&&row.cue==='drums'&&old?.identity===row.identity&&old.service!==row.service))return 0;
  const studio=state.graph.graph.studio,music={...studio.shared,...studio.overrides?.[track-1]};
  return drumOpeningTiming(music,this.beatAt(this.now()/1000)).leadMs;
 }
 update(state,{enabled=false,receivedAt=this.now()}={}){
  this.state=state;const now=this.now(),options=this.settings(),on=enabled&&options.appCues!==false;
  const rows=appOpeningRows(state,now,receivedAt),current=new Map(rows.map(r=>[r.track,r]));
  this.layers?.update(state,rows,{enabled,options,now,receivedAt});
  for(const [track,old] of this.playing){const r=current.get(track);if(!on||!(options.appCueLevel>0)||!r?.ready||r.identity!==old.identity||r.service!==old.service||r.cue!==old.cue){this.audio.cancel(track,'opening');this.playing.delete(track);}}
  for(const event of this.gate.update(rows,on,now)){
   if(!(options.appCueLevel>0)){this.gate.consume(event.track);continue;}
   if(this.audio.play(event,state,{level:options.appCueLevel,beat:this.beatAt(now/1000)})){this.gate.consume(event.track);this.playing.set(event.track,event);}
  }
 }
 start(){return this.audio.start();}
 stop(){this.layers?.stop();this.gate.reset();this.playing.clear();this.audio.stop();}
}
