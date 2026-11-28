import {retimeEvents} from './drum-distance-tempo.js';
import {DrumIntro} from './drum-intro.js';
import {kitSettings} from './traffic-kit.js';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const smooth=v=>v*v*(3-2*v);
// Reversed/equal window endpoints become an instantaneous step at From.
// Every other window interpolates smoothly between the two displayed points.
const ramp=(p,a,b)=>b<=a?(p>=a?1:0):smooth(clamp((p-a)/(b-a)));
const lerp=(a,b,t)=>a+(b-a)*t;

// Authored transition only. The request admits a single handover; this local
// clock then repeats the user's exact pad order. It never invents traffic.
export class DrumDrop extends DrumIntro {
 reset(now){super.reset(now);this.step=0;this.nextHit=null;this.p=kitSettings();}
 gainAt(time){return !this.enabled?1:ramp(this.progressAt(time),this.p.intro_beat_from,this.p.intro_beat_until);}
 controlsAt(time){
  const p=this.p,t=this.progressAt(time),m=ramp(t,p.intro_morph_from,p.intro_morph_until);
  return {drumify:lerp(p.intro_drumify_start,p.intro_drumify_end,m),
   pitch:lerp(p.intro_pitch_start,p.intro_pitch_end,m),
   sampleStart:lerp(p.intro_sample_start,p.intro_sample_end,ramp(t,p.intro_sample_from,p.intro_sample_until)),
   intervalBeats:p.intro_repeat_start*(p.intro_repeat_end/p.intro_repeat_start)**ramp(t,p.intro_speed_start,p.intro_speed_end),
   voiceGain:this.enabled&&this.started!==null&&t<1?p.intro_gain*.7:0,beatGain:this.gainAt(time),step:this.step%8+1};
 }
 update(sample,now,timing,params={}){
  const p=kitSettings(params),enabled=p.intro_enabled===true;
  if(enabled!==this.enabled||this.seed!==null&&this.seed!==p.intro_seed){this.enabled=enabled;this.identity=null;this.reset(now);}
  this.p=p;this.seed=p.intro_seed;this.morph=true;
  if(!enabled){this.stage='off';this.cancelPending();return [];}
  const valid=typeof sample?.identity==='string'&&!!sample.identity.trim()&&sample.fresh!==false&&!sample.signalHeld&&!sample.signalExpired;
  if(valid&&this.identity!==null&&this.identity!==sample.identity){this.reset(now);this.p=p;}
  if(valid)this.identity=sample.identity;
  if(this.clock&&(Math.abs(timing.beat-(this.clock.beat+(now-this.clock.at)*this.clock.bpm/60))>.1)){
   if(this.started!==null){this.endAt=now;this.finished=true;}
  }
  if(!this.finished&&this.clock&&this.clock.bpm!==timing.bpm){const fields=['started','endAt','nextHit'].filter(k=>Number.isFinite(this[k])),positions=fields.map(k=>({at:this[k]}));retimeEvents(positions,this.clock,timing);fields.forEach((k,i)=>this[k]=positions[i].at);retimeEvents(this.queue,this.clock,timing);}
  this.clock={bpm:timing.bpm,beat:timing.beat,at:now};
  if(this.started!==null){this.progress=this.progressAt(now);this.finished=now>=this.endAt;this.stage=this.finished?'settled':this.progress<.4?'phrase':'building';}
  if(this.finished)return [];
  if(!valid){this.nextHit=null;return [];}
  if(this.started===null){
   const request=(sample.events||[]).find(e=>Number.isFinite(e.id)&&e.id>this.cursor&&Number.isFinite(e.at)&&e.at>=this.armedAt&&e.at<=now+.02&&now-e.at<=.35&&Number.isFinite(e.up)&&Number.isFinite(e.down)&&e.up>=0&&e.down>=0&&e.up+e.down>=p.minimum);
   if(!request)return [];
   this.cursor=request.id;this.started=now;this.endAt=timing.timeFor(Math.ceil(timing.beat+p.intro_beats-1e-9));this.nextHit=now+.012;this.stage='phrase';
  }
  // A stalled tab or missing input drops missed strokes. Never catch up in a roll.
  if(this.nextHit===null||this.nextHit<now-.025)this.nextHit=now+.012;
  const result=[];
  while(this.nextHit<=now+.06&&this.nextHit<this.endAt){
   const at=this.nextHit,c=this.controlsAt(at),interval=Math.max(.075,c.intervalBeats*60/timing.bpm),note=p.intro_pattern[this.step%8];
   this.step++;this.nextHit=at+interval;
   if(note&&p.intro_gain>0)result.push({type:'intro',note,velocity:Math.round(p.intro_velocity),length:Math.max(.02,Math.min(2,interval*p.intro_gate,this.endAt-at)),at,intro:true,traffic:false,audition:true,cue:true,sourceId:this.cursor});
  }
  return result;
 }
}
