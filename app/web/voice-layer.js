import {gainCC} from './drum-expression.js';

// One uninterrupted phrase. This owns only the native Intro branch; it never
// supplies traffic, alters an assignment, or fades the instrument underneath.
export class VoiceLayer {
 constructor(track,session,params){Object.assign(this,{track,session,params});this.readyAt=null;this.started=null;this.finished=false;}
 take(now){
  if(this.finished||this.readyAt===null||now<this.readyAt)return [];
  const events=[],cc=(number,value)=>events.push({type:'cc',track:this.track,cc:number,value,at:now});
  if(this.started===null){
   this.started=now;
   cc(92,Math.round(127*(this.params.intro_layer_drumify??0)));
   cc(93,Math.round(127*((this.params.intro_layer_pitch??0)+12)/24));
   cc(95,0);cc(94,gainCC(.7*(this.params.intro_gain??.55)));
   events.push({type:'intro',track:this.track,note:96,velocity:100,length:2,at:now+.04,audition:true});
  }
  const age=now-this.started;
  if(age>=3){cc(94,0);this.finished=true;}
  else if(age>2.6)cc(94,gainCC(.7*(this.params.intro_gain??.55)*(3-age)/.4));
  return events;
 }
}
