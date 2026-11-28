import {retimeEvents} from './drum-distance-tempo.js';
import {kitSettings} from './traffic-kit.js';
import {pocketAnswer} from './drum-pocket.js';
import {probabilityAnswer,responsiveAnswer} from './drum-probability.js';

const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export const answerStrength=(bytes,direction,p)=>bytes<p.minimum?0:clamp((bytes-p.minimum)/((direction==='up'?p.up_reference:p.reference)-p.minimum))**p.curve;

// A packet group earns one bounded gesture. Strength and direction choose the
// same gesture every time; the clock only places it. No free-running fills.
export function burstAnswer(direction,strength,params={},music={}){
 const p=kitSettings(params),root=Number.isInteger(music.root)?music.root:0;
 const scale=/major/.test(music.scale||'')?[0,2,4,7,9]:[0,3,5,7,10];
 const pitches=Array.from({length:p.tom_span+1},(_,i)=>i).filter(i=>scale.includes(i%12));
 const pitch=f=>Math.min(95,p.tom_base+root+pitches[Math.round(f*(pitches.length-1))]);
 const strong=strength>=p.answer_fill_threshold,medium=!strong&&strength>=.3;
 if(p.combined_response==='fills'){
  // A short, accented drummer's phrase over the continuing groove. Hats link
  // the hand changes; only the strongest groups earn two quick tom doubles.
  const pattern=strong?[[0,'snare',0,1],[.25,'hat',0,.84],[.5,'tom',1,1],[.75,'hat',0,.76],
   [1,'snare',0,.88],[1.25,'tom',.4,1],[1.5,'kick',0,.85],[1.75,'hat',0,.9]]:
   medium?[[0,'tom',.8,1],[.25,'hat',0,.8],[.5,'tom',.2,.9],[.75,'hat',0,.7]]:
   [[0,'tom',.5,1],[.25,'hat',0,.8]];
  if(strong&&strength>=.9)pattern.push([.625,'tom',.7,.8],[1.375,'tom',0,.85]);
  const hits=pattern.sort((a,b)=>a[0]-b[0]).flatMap(([beat,voice,degree,accent])=>{
   const volume=p.combined_accent_gain*p[direction+'_gain']*p[voice+'_gain'];if(volume<=0)return [];
   return [{type:voice==='tom'?'tone':'note',note:voice==='tom'?pitch(direction==='up'?1-degree:degree):{snare:37,hat:38,kick:36}[voice],
    velocity:Math.round(clamp((voice==='hat'?90+24*strength:82+30*strength)*accent*volume,1,120)),
    length:voice==='tom'?Math.min(p.tom_tail*(.65+.35*strength),.22):.1,
    kitVoice:voice,offset:beat,cue:true,traffic:true,answer:true,layered:true}];
  });
  return {hits,beats:strong?2:medium?1:.5,label:strong?'Quick kit fill':medium?'Tom + hat phrase':'Tom + hat',strong};
 }
 const pattern=strong?[[0,'tom',1],[.25,'tom',.6],[.5,'snare',0],[1,'tom',.6],[1.25,'tom',.25],[1.5,'snare',0]]:
  medium?[[0,'tom',.7],[.5,'tom',.15]]:[[0,'tom',.4]];
 const gain=p.combined_accent_gain*p[direction+'_gain'];
 const hits=pattern.flatMap(([beat,voice,degree],i)=>{
  const volume=gain*p[voice+'_gain'];if(volume<=0)return [];
  return [{type:voice==='tom'?'tone':'note',note:voice==='tom'?pitch(direction==='up'?1-degree:degree):37,
   velocity:Math.round(clamp((76+30*strength)*(i%2?.88:1)*volume,1,120)),
   length:p.tom_tail*(.65+.35*strength),kitVoice:voice,offset:beat,cue:true,traffic:true,answer:true}];
 });
 return {hits,beats:strong?2:medium?1:.5,label:strong?'Short fill':medium?'Tom pair':'Tom hit',strong};
}

export class TrafficDrumAnswers {
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.cursor=0;this.queue=[];this.windows=[];this.history=[];this.latest={up:0,down:0};this.nextBeat=-Infinity;this.currentStrong=false;this.lastHit=-Infinity;this.lastAcknowledgment=-Infinity;this.lastTomAt=-Infinity;this.lastHatAt=-Infinity;}
 take(sample,now,timing,params={},music={}){
  if(typeof sample?.identity!=='string'||!sample.identity.trim())sample=null;
  const p=kitSettings(params),key=JSON.stringify([p,music.root,music.scale]);
  this.pocket=p.combined_response==='pocket';this.probability=p.combined_response==='probability';this.responsive=p.combined_response==='responsive';
  this.clocked=this.pocket||this.probability||this.responsive;this.layered=this.clocked||p.combined_response==='fills';
  if(this.key!==key||sample&&this.identity!==sample.identity){if(this.key!=null&&this.key!==key)this.started=now;this.reset();this.key=key;this.identity=sample?.identity;}
  if(this.timing&&(Math.abs(timing.beat-(this.timing.beat+(now-this.timing.at)*this.timing.bpm/60))>.1)){this.queue=[];this.windows=[];this.nextBeat=-Infinity;this.lastTomAt=-Infinity;}
  retimeEvents(this.queue.map(q=>q.hit),this.timing,timing);
  for(const w of this.windows){const ends=[{at:w.from},{at:w.to}];retimeEvents(ends,this.timing,timing);[w.from,w.to]=ends.map(e=>e.at);}
  this.timing={beat:timing.beat,bpm:timing.bpm,at:now};this.simulation=!!sample?.simulation;
  if(!sample){this.queue=[];this.windows=[];this.nextBeat=-Infinity;return [];}
  for(const e of sample.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||!Number.isFinite(e.up)||!Number.isFinite(e.down)||e.up<0||e.down<0)continue;
   const strengths={down:answerStrength(e.down,'down',p),up:answerStrength(e.up,'up',p)};
   const direction=strengths.down===strengths.up?(e.down>=e.up?'down':'up'):strengths.down>strengths.up?'down':'up',strength=strengths[direction];
   for(const d of ['down','up'])if(e[d])this.latest[d]=e[d];
   const entry={id:e.id,at:e.at,direction,bytes:e[direction],strength,voice:this.probability||this.responsive?'hat':this.pocket?(direction==='up'?'hat':'kick'):'tom',notes:[],outcome:'below threshold / muted'};
   this.history.push(entry);if(!strength)continue;
   const eventBeat=timing.beat+(e.at-now)*timing.bpm/60;
   const upgrade=eventBeat<this.nextBeat&&!this.currentStrong&&strength>=p.answer_fill_threshold;
   if(eventBeat<this.nextBeat-1e-9&&!upgrade){
    entry.outcome='continuing traffic · groove builds';
    if(this.responsive){
     // A running tom phrase is bounded, but a newer burst can still sound a
     // quick hat. At most one acknowledgment occupies each eighth-note slot.
     const start=Math.ceil((timing.beat+.06*timing.bpm/60)*2-1e-9)/2;
     const at=timing.timeFor(start),hat=responsiveAnswer(direction,strength,p,start,music).hits.find(h=>h.kitVoice==='hat');
     const occupied=this.queue.some(q=>q.hit.kitVoice==='hat'&&Math.abs(q.hit.at-at)<.02);
     if(hat&&!occupied&&at-this.lastAcknowledgment>=.12-1e-9){
      this.lastAcknowledgment=at;entry.outcome='Continuing burst · hat queued';
      this.queue.push({hit:{...hat,at},entry,label:'Continuing burst · hat'});
     }
    }
    continue;
   }
   // A small request packet must not hide the larger download that follows.
   // Replace unsent light hits once; an active strong fill cannot stack again.
   const div=this.clocked||p.timing==='eighth'?2:4;
   // New fills start at the next safe slot, rather than losing the opening
   // stroke when a valid traffic sample arrives slightly behind its timestamp.
   const earliest=this.layered?timing.beat+.06*timing.bpm/60:eventBeat+.1*timing.bpm/60;
   const start=!this.clocked&&p.timing==='arrival'?earliest:Math.ceil(earliest*div-1e-9)/div;
   const earliestTom=timing.beat+(this.lastTomAt-now)*timing.bpm/60+.5;
   const answer=this.responsive?responsiveAnswer(direction,strength,p,start,music,earliestTom):this.probability?probabilityAnswer(direction,strength,p,start,music):this.pocket?pocketAnswer(direction,strength,p,start):burstAnswer(direction,strength,p,music);if(!answer.hits.length)continue;
   if(upgrade)this.queue=[];
   this.currentStrong=answer.strong;entry.voice=answer.hits[0].kitVoice;
   entry.outcome=answer.label+' · queued';
   // A stronger response leaves at least this much ordinary groove afterwards.
   this.nextBeat=start+answer.beats+(answer.strong?p.answer_gap_beats:Math.min(1,p.answer_gap_beats));
   this.windows.push({from:timing.timeFor(start)-.04,to:timing.timeFor(start+answer.beats)});
   if(this.responsive&&answer.hits.some(h=>h.kitVoice==='hat'))this.lastAcknowledgment=timing.timeFor(start);
   for(const hit of answer.hits){
    const at=timing.timeFor(start+hit.offset);
    if(this.responsive&&hit.kitVoice==='hat'){
     if(at-this.lastHatAt<.12-1e-9)continue;
     const prior=this.queue.find(q=>q.hit.kitVoice==='hat'&&Math.abs(q.hit.at-at)<.02);
     if(prior){prior.hit.velocity=Math.max(prior.hit.velocity,hit.velocity);continue;}
    }
    this.queue.push({hit:{...hit,at},entry,label:answer.label});
   }
  }
  this.history=this.history.filter(e=>now-e.at<10).slice(-96);this.windows=this.windows.filter(w=>w.to>now-.1);
  const ready=this.queue.filter(q=>q.hit.at<=now+.09);this.queue=this.queue.filter(q=>q.hit.at>now+.09);
  const result=[];
  for(const {hit,entry,label} of ready){
   if(hit.at<now-.025){entry.outcome='late · skipped';continue;}
   entry.outcome=label+' · played';entry.notes.push({voice:hit.kitVoice,note:hit.note,velocity:hit.velocity,at:hit.at});
   if(this.responsive&&hit.kitVoice==='tom')this.lastTomAt=hit.at;
   if(this.responsive&&hit.kitVoice==='hat')this.lastHatAt=hit.at;
   result.push(hit);this.lastHit=hit.at;
  }
  return result;
 }
 makeSpace(events){return this.layered?events:events.filter(e=>!e.foundation||e.note===36||!this.windows.some(w=>e.at>=w.from&&e.at<w.to));}
 status(now){return {simulation:this.simulation,latest:this.latest,history:this.history.filter(e=>now-e.at<10),now};}
}
