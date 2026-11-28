import {tensionNotes} from './movement-harmony.js';
import {HarmonyPhrase} from './harmony-phrase.js';

export const DISTANCE_SETTLE_SECONDS=.9;
export const CHORD_SPACE_SECONDS=1.2;
export const DISTANCE_TOLERANCE=.015;

// Uses fresh measured distance targets, not UI interpolation or polling time.
// The anchor accumulates small changes, so slow travel is not mistaken for rest.
export class DistanceHarmony {
 constructor(){this.reset();}
 reset(){
  this.key=null;this.seq=null;this.at=null;this.anchor=null;this.quietAt=null;
  this.engaged=false;this.armed=false;this.lastNote=null;this.phase='rest';
  this.resolveUntil=-Infinity;this.resolutionId=0;
  this.distance=null;this.phrase=new HarmonyPhrase();
 }
 observe({style='standard',notes,root,scale,identity,seq,at,now,distance,freshFor=8}){
  if(style!=='fifth_tension'){
   const invalidated=this.key!==null;this.reset();return {phase:'standard',notes,invalidated};
  }
  const key=JSON.stringify([style,notes,root,scale,identity]);
  let invalidated=this.key!==null&&this.key!==key;
  if(this.key!==key){this.reset();this.key=key;}
  const valid=Number.isFinite(seq)&&Number.isFinite(at)&&Number.isFinite(now)&&Number.isFinite(distance)&&now-at<freshFor;
  if(!valid||(this.at!==null&&at-this.at>=freshFor)){
   this.reset();this.key=key;invalidated=true;
   if(!valid)return {phase:'unavailable',notes:[],invalidated};
  }
  if(this.seq===null||(seq>this.seq&&at>this.at)){
   const activity=this.distance===null?0:Math.abs(distance-this.distance)/Math.max(.05,at-this.at);
   this.distance=distance;
   this.seq=seq;this.at=at;
   if(this.anchor===null)this.anchor=distance;
   if(now<this.resolveUntil){
    // Motion during the chord cannot interrupt it or build the next phrase.
    this.anchor=distance;
   }else if(Math.abs(distance-this.anchor)>=DISTANCE_TOLERANCE){
    this.anchor=distance;this.quietAt=null;this.engaged=true;this.phase='moving';this.resolveUntil=-Infinity;
   }else if(this.engaged){
    this.phase='settling';
    if(this.quietAt===null)this.quietAt=at;
   }
   const phraseEnd=this.phrase.observe(at,activity,this.engaged);
   if(this.armed&&(phraseEnd||(this.quietAt!==null&&at-this.quietAt>=DISTANCE_SETTLE_SECONDS))){
     this.engaged=false;this.armed=false;this.phase='resolve';
     this.resolveUntil=now+CHORD_SPACE_SECONDS;this.resolutionId++;this.quietAt=null;this.phrase.reset();
   }
  }
  if(this.phase==='resolve'&&now>=this.resolveUntil)this.phase='rest';
  return {phase:this.phase,notes:this.engaged?[...new Set(tensionNotes(notes,root))]:notes,
   invalidated,resolutionId:this.resolutionId};
 }
 // Only accepted Genie notes arm the ending; idle entry and steady beats do not.
 played(note){if(this.engaged&&Number.isInteger(note)){this.armed=true;this.lastNote=note;}}
 get waiting(){return this.engaged&&this.armed&&this.phase==='settling';}
 holds(now){return this.waiting||now<this.resolveUntil;}
}
