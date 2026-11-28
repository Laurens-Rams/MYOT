import {MovementLevel,MAX_LEVEL,clamp} from './drum-patterns.js';
import {nextDrumGrid} from './drum-expression.js';
import {PianoMovement} from './movement-expression.js';

// One rhythmic answer per deliberate burst. A held fast stream cannot earn
// another; fresh quiet observations must rearm it and a beat must pass.
export class DistanceDrumGesture {
 constructor(){this.reset();}
 reset(){this.motion=new PianoMovement();this.key=null;this.at=null;this.armed=true;this.quiet=null;this.last=-Infinity;this.index=0;}
 update(reading,now,bpm){
  if(this.key!==reading.key){this.reset();this.key=reading.key;}
  const amount=this.motion.update(reading,now);
  if(!reading.ready){this.quiet=null;return null;}
  if(this.at!==null&&reading.at<=this.at)return null;
  if(this.at!==null&&reading.at-this.at>.18)this.quiet=null;
  this.at=reading.at;
  if(reading.rate<8){
   this.quiet??=reading.at;
   if(reading.at-this.quiet>=.2-1e-8)this.armed=true;
  }else this.quiet=null;
  if(!amount||!this.armed||now-this.last<Math.max(400,60000/bpm))return null;
  this.armed=false;this.last=now;return this.index++%4;
 }
}

export function distanceDrumResponse({timing,now,index=0,amount=.6}){
 if(amount<=0)return [];
 const start=nextDrumGrid(timing,now),step=60/timing.bpm/4;
 // Double kick is the recurring anchor; the alternate answers add only one
 // snare or low tom, and always resolve back to kick within three sixteenths.
 const patterns=[[[36,0],[36,1]],[[36,0],[41,1],[36,2]],[[36,0],[36,2]],[[36,0],[40,1],[36,3]]];
 const notes=patterns[index%4];
 return notes.map(([note,offset],i)=>({note,voice:note===36?0:note===41?1:4,at:start+offset*step,
  velocity:Math.round((note===36?(i===notes.length-1?108:96):76)*(.75+.25*clamp(amount))),cue:true,source:'movement-answer'}));
}

// Count movement bursts, not samples. A light start can become strong within
// the same burst without earning twice. Held readings cannot accumulate levels.
export class GestureLevel extends MovementLevel {
 update(frame,now,threshold=9,steps=3,window=2,strongThreshold=14){
  this.tick(now);
  if(!frame?.fresh||!frame.rateFresh||!Number.isFinite(frame.controlRate)){
   this.burst=null;this.quietSince=null;this.gestures=[];this.progress=0;return false;
  }
  if(frame.identity!==this.identity){this.reset();this.burst=null;this.identity=frame.identity;}
  this.required=Math.round(clamp(steps,1,8));this.window=clamp(window,.5,8);
  if(frame.at===this.at)return false;
  this.at=frame.at;
  if(this.lastSample!==null&&now-this.lastSample>.35){this.burst=null;this.quietSince=null;this.gestures=[];}
  this.lastSample=now;const rate=frame.controlRate,strong=Math.max(threshold+1,strongThreshold);
  if(rate<=Math.min(3,threshold*.45)){
   this.quietSince??=now;
   if(now-this.quietSince>=.18){this.armed=true;this.burst=null;}
  }else{
   if(this.quietSince!==null&&now-this.quietSince>=.18){this.armed=true;this.burst=null;}
   this.quietSince=null;this.lastMotion=now;this.decayAt=now+3;
  }
  this.gestures=this.gestures.filter(at=>now-at<=this.window);
  let accepted=false,promoted=false;
  if(rate>=threshold&&this.armed&&now-this.lastTrigger>=.4){
   this.armed=false;this.burst={at:now,earned:false,strong:rate>=strong};
   this.gestures.push(now);accepted=true;
  }else if(rate>=strong&&this.burst&&!this.burst.strong){
   this.burst.strong=true;promoted=true;accepted=!this.burst.earned;
  }
  if(accepted){
   const earn=!this.burst.earned&&(this.burst.strong||this.gestures.length>=this.required);
   const upgraded=earn&&this.level<MAX_LEVEL;
   if(earn){this.level=Math.min(MAX_LEVEL,this.level+1);this.gestures=[];this.burst.earned=true;}
   this.lastTrigger=now;this.lastGesture={strong:this.burst.strong,upgraded,promoted,at:now};
  }
  this.progress=this.gestures.length;this.sustained=0;return accepted;
 }
}

// Existing kit pads only: no added sample or bright cymbal. One hit acknowledges
// a light gesture; a two-hit answer marks an earned level.
export function shakeResponse({timing,now,amount=.6,style=.5,kind='style',upgraded=false,strong=false}){
 if(amount<=0||['message','rattle','off'].includes(kind))return [];
 const chosen=kind==='style'?(style<.25?'snare':style>.75?'tom':'kick'):kind;
 const start=nextDrumGrid(timing,now),step=60/timing.bpm/4;
 const notes=upgraded?({kick:[36,36],tom:[40,36],snare:[41,36]})[chosen]||[40,36]:[({kick:36,tom:40,snare:37})[chosen]||36];
 const soft=1-.22*Math.max(0,(style-.5)*2),strength=clamp(amount);
 return notes.map((note,i)=>({note,voice:note===36?0:note===40?4:note===37?5:1,at:start+i*step,
  velocity:Math.round((upgraded?(i===notes.length-1?95:69):strong?91:70)*soft*(.65+.35*strength)),cue:true,source:'shake'}));
}

export function queueShakeResponse(track,response){
 // Replace a pending light cue if its peak qualifies as strong. Suppress nearby
 // ordinary hits on the same pad so the acknowledgement doesn't double-trigger.
 track.events=track.events.filter(e=>!e.cue&&!response.some(c=>e.note===c.note&&Math.abs(e.at-c.at)<.10));
 track.events.push(...response);
}

// A separate voice, exclusively for an earned movement level (never a fixed
// test-level change or another shake at the maximum level).
export function levelUpCue({shake,upgraded,mode,kind,timing,now,amount=.6}){
 if(!shake||!upgraded||mode==='fixed'||!['message','rattle'].includes(kind)||amount<=0)return null;
 return {type:'level-cue',kind,amount,at:nextDrumGrid(timing,now),cue:true};
}
