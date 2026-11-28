// Cancellation is a traffic hypothesis, never an observation of the keyboard.
// Silence/absent typing evidence alone cannot end a latched build.
export class MapsBuildExit {
 constructor(){this.reset();}
 reset(now=-Infinity){this.lastTyping=now;this.lastMatch=-Infinity;this.first=null;this.lastLoad=-Infinity;this.count=0;}
 update(cue,now,balanced=false){
  if(cue?.available&&cue.typing||balanced){this.lastTyping=now;this.first=null;this.count=0;return false;}
  if(now-this.lastLoad>.7){this.first=null;this.count=0;}
  if(!cue?.available||!cue.loading||cue.search||!(cue.downBytes>=65536)||!Number.isFinite(cue.matchedStamp)||cue.matchedStamp<=this.lastMatch)return false;
  this.lastMatch=cue.matchedStamp;
  if(now-this.lastTyping<1.5)return false;
  this.first??=now;this.lastLoad=now;this.count++;
  return this.count>=3&&now-this.first>=.8;
 }
}
