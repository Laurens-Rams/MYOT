import {matchChordVoices} from './piano-chord-glide.js';
import {shakeTarget,shakeArticulation} from './harmonic-shake.js';

export function shakeSynth(engine,{notes=[],upper=[],...settings}){
 if(!engine.gate||engine.frames>=engine.lease||!(settings.amount>0)||!notes.length)return false;
 const now=engine.frames,r=engine.rate,all=[...new Set([...notes,...upper])],voices=engine.bed.filter(v=>!v.off);
 const plan=matchChordVoices(voices,all);
 function slide(v,note,seconds){
  const shape=shakeArticulation(seconds,settings),from=v.d;
  v.shakePitch={from,to:440*2**((note-69)/12)/r,start:now,end:now+shape.slide*r};v.note=note;return shape;
 }
 for(const {voice,note} of plan.pairs)if(voice)slide(voice,note,2);
 for(const v of plan.retire)v.off=true;
 engine.bedKey='';engine.bedNotes(notes,upper);
 // Phases and timbres continue. Renew only the currently audible foreground,
 // never queued future Genie notes or a phone's call ringtone.
 for(const v of engine.foreground){
  if(v.dead||v.ringtone||v.env<.0001||now-v.start>r*2.5)continue;
  const duration=(v.holdUntil-v.start)/r,shape=slide(v,shakeTarget(v.note,notes),duration);
  v.shakeSwell={start:now,rise:shape.rise*r,landing:shape.slide*r,end:now+shape.length*r,amount:shape.amount,touch:shape.touch,oldEnv:v.env};
  v.off=false;v.dead=false;v.holdUntil=now+shape.length*r;v.spotifyStop=undefined;
 }
 return true;
}
export function synthShakePitch(v,frame){
 const g=v.shakePitch;if(!g)return;
 const t=Math.max(0,Math.min(1,(frame-g.start)/(g.end-g.start)));v.d=g.from*(g.to/g.from)**t;
 if(t===1)v.shakePitch=null;
}
export function synthShakeEnvelope(v,frame,rate,alive){
 const s=v.shakeSwell;if(!s||!alive)return null;
 const age=frame-s.start;if(frame>=s.end){v.shakeSwell=null;v.off=true;return 0;}
 const rise=Math.min(1,age/Math.max(1,s.rise)),decay=Math.exp(-2.4*Math.max(0,age-s.rise)/Math.max(1,s.end-s.start-s.rise));
 const landingAge=(age-s.landing)/rate,landing=landingAge<0?0:s.touch*(1-Math.exp(-landingAge/.006))*Math.exp(-landingAge/.18);
 return s.oldEnv*(1-rise)+Math.min(.9,v.energy*(rise*decay+landing)*s.amount);
}
