import {retimeEvents} from './drum-distance-tempo.js';
const clamp=(value,low=0,high=1)=>Math.max(low,Math.min(high,value));
const finite=(value,fallback)=>Number.isFinite(value)?value:fallback;
const smooth=value=>value*value*(3-2*value);
function draw(seed,id,index){
 let value=(seed|0)^Math.imul(id+1,0x9e3779b1)^Math.imul(index+1,0x85ebca6b);
 value=Math.imul(value^(value>>>16),0x7feb352d);value=Math.imul(value^(value>>>15),0x846ca68b);
 return ((value^(value>>>16))>>>0)/4294967296;
}

// An illustrative one-shot introduction, downstream of activity selection.
// It never claims to measure classifier confidence. Only fresh packet groups
// request voice fragments; time orders those fragments and hands back the kit.
export class DrumIntro {
 constructor(now=0){this.armedAt=now;this.enabled=false;this.seed=null;this.identity=null;this.reset(now);}
 reset(now){
  this.armedAt=now;this.started=null;this.endAt=null;this.finished=false;
  this.progress=0;this.stage=this.enabled?'armed':'off';this.cursor=0;
  this.queue=[];this.scheduled=[];this.lastGroup=-Infinity;
 }
 cancelPending(){this.queue=[];}
 progressAt(time){return this.started===null?0:this.endAt<=this.started?1:clamp((time-this.started)/(this.endAt-this.started));}
 gainAt(time){
  if(!this.enabled)return 1;
  if(this.morph)return smooth(clamp((this.progressAt(time)-.12)/.42));
  return smooth(clamp((this.progressAt(time)-.5)*2));
 }
 controlsAt(time){
  const progress=this.progressAt(time),morph=smooth(clamp((progress-.22)/.58));
  return {drumify:this.drumifyStart+(this.drumifyEnd-this.drumifyStart)*morph,
   pitchProgress:morph,voiceGain:this.enabled&&!this.finished?(this.gain??.55)*.7*(1-smooth(clamp((progress-.8)/.2))):0,
   beatGain:this.gainAt(time)};
 }
 update(sample,now,timing,params={}){
  this.morph=params.intro_morph===true;
  this.drumifyStart=clamp(finite(params.intro_drumify_start,0));
  this.drumifyEnd=clamp(finite(params.intro_drumify_end,1));
  const enabled=params.intro_enabled===true,seed=Math.round(finite(params.intro_seed,1));
  if(enabled!==this.enabled||this.seed!==null&&seed!==this.seed){this.enabled=enabled;this.identity=null;this.reset(now);}
  this.seed=seed;
  if(!enabled){this.stage='off';this.progress=0;this.cancelPending();return [];}
  const valid=typeof sample?.identity==='string'&&!!sample.identity.trim()&&sample.fresh!==false&&!sample.signalHeld&&!sample.signalExpired;
  // New phones may occupy a slot whose previous introduction already ended.
  if(valid&&this.identity!==null&&this.identity!==sample.identity)this.reset(now);
  if(valid)this.identity=sample.identity;
  // A clock change cannot leave fragments from the old grid waiting to play.
  if(this.clock&&(Math.abs(timing.beat-(this.clock.beat+(now-this.clock.at)*this.clock.bpm/60))>.1)){
   this.cancelPending();
   if(this.started!==null){this.endAt=now;this.finished=true;this.progress=1;this.stage='settled';}
  }
  if(!this.finished&&this.clock&&this.clock.bpm!==timing.bpm){const fields=['started','endAt','nextHit'].filter(k=>Number.isFinite(this[k])),positions=fields.map(k=>({at:this[k]}));retimeEvents(positions,this.clock,timing);fields.forEach((k,i)=>this[k]=positions[i].at);retimeEvents(this.queue,this.clock,timing);}
  this.clock={bpm:timing.bpm,beat:timing.beat,at:now};
  if(this.started!==null){
   this.progress=this.endAt<=this.started?1:this.progressAt(now);
   this.finished=now>=this.endAt;
   this.stage=this.finished?'settled':this.progress<.5?'scattered':'forming';
   if(this.finished){this.cancelPending();return [];}
  }
  if(!valid){this.cancelPending();return [];}
  const minimum=Math.max(1,finite(params.minimum,128));
  const reference=Math.max(minimum+1,finite(params.reference,24000));
  const gain=clamp(finite(params.intro_gain,.55),0,2);
  // A live level edit also applies to fragments waiting for their grid slot.
  // Discard those requests instead of playing their captured old velocity;
  // the introduction clock and consumed input cursor keep their place.
  if(this.gain!==undefined&&gain!==this.gain)this.cancelPending();
  this.gain=gain;
  const ready=[];
  for(const event of sample.events||[]){
   if(!Number.isFinite(event.id)||event.id<=this.cursor)continue;
   this.cursor=event.id;
   if(!Number.isFinite(event.at)||event.at<this.armedAt||event.at>now+.02||now-event.at>.35||
    !Number.isFinite(event.up)||!Number.isFinite(event.down)||event.up<0||event.down<0)continue;
   const bytes=event.up+event.down;if(bytes<minimum)continue;
   if(this.started===null){
    this.started=now;const beats=[4,8,16].includes(params.intro_beats)?params.intro_beats:8;
    this.endAt=timing.timeFor(Math.ceil(timing.beat+beats-1e-9));
    this.progress=0;this.stage='scattered';
   }
   const progress=this.progressAt(now),duration=this.endAt-this.started;
   // Let the first phrase speak before retriggering the same choke group.
   // Each accepted request makes one stroke, never a generated kick cluster.
   const gap=this.morph?(progress<.3?Math.min(2,duration*.3):progress<.6?.65:.4):.34;
   if(now-this.lastGroup<gap-1e-9||gain<=0)continue;
   const strength=clamp((bytes-minimum)/(reference-minimum));
   const count=this.morph?1:2+Math.min(2,Math.floor(strength*3));
   const order=smooth(clamp((progress-(this.morph?.3:.12))/(this.morph?.35:.65))),division=this.morph?2:progress<.65?4:2;
   const base=now+.012,baseBeat=timing.beat+(base-now)*timing.bpm/60;
   const slot=Math.ceil(baseBeat*division-1e-9)/division,group=[];
   this.scheduled=this.scheduled.filter(at=>at>now-1);
   for(let index=0;index<count;index++){
    const irregular=base+index*.065+draw(seed,event.id,index)*.045;
    const aligned=timing.timeFor(slot+index/division);
    const at=irregular+(aligned-irregular)*order;
    if(at<now||at>=this.endAt)continue;
    // No delayed reservoir: overloaded inputs lose fragments, never postpone
    // them. The same bound also covers quantisation bunching adjacent groups.
    const times=[...this.scheduled,...group.map(hit=>hit.at),at].sort((a,b)=>a-b);
    if(times.some((end,i)=>i>=12&&end-times[i-12]<1-1e-9))continue;
    if([...this.scheduled,...group.map(hit=>hit.at)].some(time=>Math.abs(time-at)<.035))continue;
    const fade=1-smooth(clamp((this.progressAt(at)-.55)/.45));
    const pick=draw(seed,event.id,index+19);
    let note=96+Math.floor(pick*8);
    if(this.morph){
     const focus=clamp(finite(params.intro_kick_focus,.65),.5,1);
     // Late strokes share a simple kick/snare/hat grid with the deep kit.
     // Earlier phrases remain loose; their first stroke is always the voice.
     const slotIndex=((Math.round(slot*2)%4)+4)%4;
     note=progress<.3?96:progress>=.65?[96,98,97,102][slotIndex]:pick<focus?96:pick<focus+(1-focus)/2?97:98;
    }
    const kick=note===96;
    const velocity=Math.round((62+38*strength)*(this.morph?(kick?1:.45):gain*fade));
    if(velocity<=0)continue;
    group.push({type:'intro',note,
     velocity:clamp(velocity,1,110),length:Math.max(.02,Math.min(this.morph&&progress<.3?1.5:.08,this.endAt-at)),at,
     intro:true,traffic:!sample.openingPreview,audition:!!sample.openingPreview,cue:true,sourceId:event.id});
   }
   // The transition must answer immediately even if spacing protection leaves
   // only one fragment in its first authored request.
   if(group.length<(sample.openingPreview||this.morph?1:2))continue;
   this.lastGroup=now;this.scheduled.push(...group.map(hit=>hit.at));this.queue.push(...group);
  }
  this.queue.sort((a,b)=>a.at-b.at);
  this.queue=this.queue.filter(event=>{
   if(event.at>now+.09)return true;
   if(event.at>=now-.025)ready.push(event);
   return false;
  });
  return ready;
 }
}
