// One fresh-input gate shared by the kick source and the compact tom answers.
import {retimeEvents} from './drum-distance-tempo.js';
import {kitSettings} from './traffic-kit.js';
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
export class FreshBursts {
 constructor(now=0){this.started=now;this.cursor=0;}
 read(sample,now,timing,params={}){
  const p=kitSettings(params),key=JSON.stringify(Object.entries(p).filter(([k])=>k.startsWith('expressive_')||['up_gain','down_gain','tom_base'].includes(k)));
  const changed=this.key!==undefined&&(key!==this.key||this.identity!==sample?.identity||Math.abs(timing.beat-(this.beat+(now-this.now)*this.bpm/60))>.1);
  const invalid=!sample?.identity||sample.fresh===false||sample.signalHeld||sample.signalExpired;
  this.cleared=changed||invalid;
  if(changed){this.cursor=0;this.started=now;}
  Object.assign(this,{key,identity:sample?.identity,bpm:timing.bpm,beat:timing.beat,now});
  if(invalid){this.started=now;return [];}
  const result=[];
  for(const e of sample.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||![e.up,e.down].every(x=>Number.isFinite(x)&&x>=0))continue;
   const choices=['down','up'].filter(d=>e[d]>=p.expressive_minimum&&p[d+'_gain']>0).map(direction=>({
    ...e,direction,bytes:e[direction],strength:clamp(e[direction]/p[direction==='down'?'expressive_reference':'expressive_up_reference'])**p.expressive_curve
   })).sort((a,b)=>b.strength-a.strength);
   if(choices.length)result.push(choices[0]);
  }
  return result;
 }
}

export class BurstKickSource {
 constructor(now=0){this.input=new FreshBursts(now);this.lastBeat=-Infinity;this.pending=null;}
 update(sample,now,timing,params,enabled=true){
  this.enabled=enabled;
  const incoming=this.input.read(sample,now,timing,params);
  if(this.input.cleared||!enabled){this.pending=null;this.lastBeat=-Infinity;this.lastLift=null;}
  if(!enabled)return;
  if(this.pending&&now>this.pending.until)this.pending=null;
  for(const e of incoming)this.pending={at:e.at,until:e.at+1.25*60/timing.bpm,strength:Math.max(e.strength,this.pending?.strength??0)};
 }
 take(event,timing){
  if(event.note!==36||!this.pending)return 0;
  const beat=(event.at-timing.origin)*timing.bpm/60;
  if(event.at<this.pending.at||event.at>this.pending.until)return 0;
  // Accent a real main-beat kick only, at most once every two beats.
  if(Math.abs(beat-Math.round(beat))>.08||beat-this.lastBeat<2-1e-8)return 0;
  const amount=.6+.4*this.pending.strength;this.pending=null;this.lastBeat=beat;this.lastLift={at:event.at,amount};return amount;
 }
 status(now,params){
  const amount=this.lastLift&&now>=this.lastLift.at&&now-this.lastLift.at<.35?this.lastLift.amount:0;
  const quiet=params.close_kick_quiet_db??-36;
  return {enabled:!!this.enabled,active:amount>0,db:quiet+((params.close_kick_accent_db??12)-quiet)*amount};
 }
}

export class FocusedToms {
 constructor(now=0){this.input=new FreshBursts(now);this.queue=[];this.history=[];this.recent=[];this.freeAt=-Infinity;this.latest={up:0,down:0};}
 take(sample,now,timing,params={},music={}){
  const p=kitSettings(params),incoming=this.input.read(sample,now,timing,params),musicKey=JSON.stringify([music.root,music.scale]);
  if(this.input.cleared||this.musicKey!==undefined&&musicKey!==this.musicKey){this.queue=[];this.recent=[];this.freeAt=-Infinity;this.answer=null;}
  const boundary={at:this.freeAt};retimeEvents([boundary,...this.queue.map(q=>q.hit)],this.timing,timing);this.freeAt=boundary.at;this.timing={at:now,beat:timing.beat,bpm:timing.bpm};
  this.musicKey=musicKey;this.simulation=!!sample?.simulation;
  const seconds=60/timing.bpm;
  for(const e of incoming){
   this.latest={up:e.up,down:e.down};this.recent=this.recent.filter(at=>at>e.at-1.5);this.recent.push(e.at);
   const record={...e,voice:'tom',notes:[],outcome:'space kept · builds groove'};this.history.push(record);
   const density=clamp((this.recent.length-3)/9),intensity=Math.max(e.strength,.7*density);
   const count=Math.min(4,1+Math.floor(intensity*4));
   // A small request can be followed immediately by a larger download.
   // Let it expand that same answer, never start a second overlapping phrase.
   if(e.at<this.freeAt-1e-8){
    const a=this.answer;
    if(a&&e.at<=a.upgradeUntil&&count>a.hits.length){
     const first=a.hits[0],previous=a.hits.length;
     const sounded=new Set(a.hits.filter(h=>h.at<=now+.09).map(h=>h.note));
     const remaining=a.scale.slice(0,count).map(n=>a.base+n).filter(n=>!sounded.has(n));if(a.direction==='down')remaining.reverse();
     for(let i=0;i<count;i++){
      if(i<previous&&a.hits[i].at<=now+.09)continue;
      const note=remaining.shift();
      if(i<previous){a.hits[i].note=note;continue;}
      const at=timing.timeFor(a.start+i*a.step);if(at<now+.09)continue;
      const hit={...first,note,at,velocity:Math.round(clamp((56+16*p.expressive_presence+24*e.strength)*p.expressive_tom_gain*p.expressive_accent_gain*p[a.direction+'_gain']*(1-.16*density)*(i===count-1?.9:.78),1,98))};
      a.hits.push(hit);this.queue.push({hit,record:a.record});
     }
     this.freeAt=timing.timeFor(a.start+(a.hits.length-1)*a.step+1+density);record.outcome='joins the same tom answer';
    }
    continue;
   }
   if(p.expressive_tom_gain*p.expressive_accent_gain<=0){record.outcome='muted';continue;}
   const spacing=p.expressive_spacing_ms+(Math.max(p.expressive_spacing_ms,p.expressive_dense_spacing_ms)-p.expressive_spacing_ms)*density;
   const step=Math.ceil(Math.max(.5,spacing/1000/seconds)*2-1e-8)/2;
   const start=Math.ceil((timing.beat+.12/seconds)*2-1e-8)/2;
   const scale=/major/.test(music.scale||'')?[0,4,7,12]:[0,3,7,12],root=Number.isInteger(music.root)?clamp(music.root,0,11):0;
   const top=Math.min(3,count-1),pitches=Array.from({length:count},(_,i)=>e.direction==='down'?top-i:i);
   this.answer={record,start,step,scale,base:p.tom_base+root,direction:e.direction,upgradeUntil:e.at+.36,hits:[]};
   for(let i=0;i<count;i++){
    const hit={type:'tone',kitVoice:'tom',note:clamp(p.tom_base+root+scale[pitches[i]],48,95),at:timing.timeFor(start+i*step),
     velocity:Math.round(clamp((56+16*p.expressive_presence+24*e.strength)*p.expressive_tom_gain*p.expressive_accent_gain*p[e.direction+'_gain']*(1-.16*density)*(i===0?1:i===count-1?.9:.78),1,98)),
     length:Math.min(p.expressive_tom_tail,seconds*step*.65),cue:true,traffic:true,sourceId:e.id,capturedAt:e.capturedAt??e.at,direction:e.direction};
    this.queue.push({hit,record});this.answer.hits.push(hit);
   }
   record.scheduledAt=timing.timeFor(start);record.outcome=`queued · ${count} tom${count===1?'':'s'}`;
   this.freeAt=timing.timeFor(start+(count-1)*step+1+density); // A full beat of rest, longer when busy.
  }
  this.history=this.history.slice(-256);
  const ready=this.queue.filter(x=>x.hit.at<=now+.09);this.queue=this.queue.filter(x=>x.hit.at>now+.09);
  return ready.flatMap(({hit,record})=>{
   if(hit.at<now-.025){record.outcome='late';return [];}
   record.outcome='scheduled';record.notes.push({voice:'tom',note:hit.note,velocity:hit.velocity,at:hit.at});return [hit];
  });
 }
 status(now){return {simulation:this.simulation,latest:this.latest,history:this.history.filter(e=>now-e.at<10),now};}
}
