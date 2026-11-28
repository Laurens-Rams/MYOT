import {PianoClock} from './piano-clock.js';

// Reuse the tuned distance rhythm and close-motif clock, without Jazz hands,
// traffic timing or a second sound engine. Activity foreground owns those cues.
class BackgroundClock extends PianoClock {
 constructor(options){super({...options,withJam:false,lookahead:0});}
 modelOnly(){return true;}
}

export class PianoBackground {
 constructor(track=1,{random=Math.random}={}){
  this.track=track;this.pending=[];
  this.clock=new BackgroundClock({random,onHit:hit=>this.pending.push(hit)});
  this.reset();
 }
 reset(){
  this.clock.enable(false,0);this.clock.reset();this.pending=[];
  this.identity=null;this.active=false;this.resumeAt=-Infinity;
  this.held=null;this.palettes=new Map();
 }
 take({now,active,identity,foreground,hits,options,state}){
  if(!active){this.reset();return [];}
  if(this.identity!==identity){this.reset();this.identity=identity;}
  this.active=true;
  if(foreground){
   if(this.clock.enabled){
    const t=this.clock.tracks[this.track-1];this.held={closeHeld:t.closeHeld,closeBuild:t.closeBuild};
    this.clock.enable(false,now);
   }
   this.resumeAt=now+.55;return [];
  }
  if(now<this.resumeAt)return [];
  if(options.backgroundMode==='packets'){
   this.clock.enable(false,now);this.held=null;
   return hits.map(h=>({...h,group:'ordinary',velocity:h.velocity*options.ordinaryLevel}));
  }
  if(!state?.graph?.graph)return [];
  const graph=state.graph.graph,source=state.graph.tracks.find(t=>t.track===this.track);
  const music=graph.studio?.overrides?.[this.track-1]||graph.studio?.shared||{};
  const params=type=>graph.nodes.find(n=>n.type===type||n.id===type)?.params||{};
  const rhythm={far_division:'1n',near_division:'16n',close_build:true,close_style:'motifs',...params('rhythm'),
   ...(Number.isFinite(music.bpm)?{bpm:music.bpm}:{}),mode:'distance'};
  const quiet={...state,graph:{...state.graph,tracks:[{...source,generation:identity}],graph:{
   // This is a local musical view, never written back to the live graph.
   nodes:[{type:'rhythm',params:rhythm},{type:'genie',params:{...params('genie'),...music,chord_amount:0}},
    {type:'piano',params:params('piano')}],edges:[]}}};
  this.pending=[];
  this.clock.enable(true,now);
  // Keep the held-close energy through typing, but start a new phrase with
  // breathing room. A retreat during the foreground lets that energy go.
  if(this.held){
   const t=this.clock.tracks[this.track-1];
   if(source.closeness>=.95)Object.assign(t,this.held,{closeAt:now});
   this.held=null;
  }
  this.clock.update(quiet,now);this.clock.tick(now);
  return this.pending.map(event=>({...event,kind:'background',group:'ordinary',backgroundEvent:event,
   // Retain the old accents/dynamics at the newly requested background level.
   velocity:event.velocity*options.ordinaryLevel*.25}));
 }
 keys(hit,allowed){
  const replay=hit.backgroundEvent.replayNote;
  if(Number.isInteger(replay)){
   if(allowed.includes(replay))return [replay];
   const palette=this.palettes.get(replay)||[];
   const fraction=palette.length>1?palette.indexOf(replay)/(palette.length-1):.5;
   return [allowed[Math.round(Math.max(0,fraction)*(allowed.length-1))]];
  }
  const intersection=hit.backgroundEvent.keyList.filter(n=>allowed.includes(n));
  return intersection.length?intersection:allowed;
 }
 played(hit,note,palette){
  const event=hit.backgroundEvent,t=this.clock.tracks[this.track-1];
  if(!Number.isInteger(note)||!t.active||t.epoch!==event.epoch)return;
  this.clock.played(event,note);
  this.palettes.set(note,[...palette]);
 }
 get build(){return this.clock.tracks[this.track-1].closeBuild||0;}
 get phrase(){return this.clock.tracks[this.track-1].phrase;}
}
