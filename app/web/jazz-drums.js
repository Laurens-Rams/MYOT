import {gainCC} from './drum-expression.js';
import {searchSoloHits,voiceBreakHits,jazzRhythmStage,activeRhythm,SOLO_PHRASES,JAZZ_RHYTHM_NAMES,FUNK_RHYTHM_NAMES} from './jazz-drum-phrases.js';
import {drumGridBeat,nextDrumGridStep} from './jazz-drum-grid.js';
import {jazzJourney} from './jazz-drum-sections.js';
const unit=x=>Math.max(0,Math.min(1,Number(x)||0));
const hash=n=>{const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x);};
export const JAZZ_DEFAULTS=Object.freeze({style:'jazz',swing:.85,variation:.7,packet_amount:.75,kick_response:.8,release_s:.25,build_s:20,reset_s:2,volume:.85,kick_level:1,snare_level:.9,cymbal_level:.72,tom_level:.85,length:.4,distance_filter:.35});
// The native mixer reaches its ceiling at 130%. Beyond that, add playing
// force as well: this is audible gain/attack, not a dead stretch of the dial.
export const jazzHitBoost=volume=>1+Math.max(0,Math.min(2,volume)-1.2)*1.25;
const partLevel=(p,n)=>n===36?p.kick_level:[37,41].includes(n)?p.snare_level:[40,42].includes(n)?p.tom_level:p.cymbal_level;

// Native rack pad map: kick 36, sidestick 37, hat 38, ride 39,
// low tom 40, snare 41, high tom 42, crash 43. Rhythm and timbre both
// belong to the selected genre at every distance; no recorded Techno layers.
export function jazzDrumStep({step,genre='jazz',phase='regular',energy=0,progress=0,phraseStep=step,rhythmStage=null,section=0,sectionBar=null,options={}}){
 const p={...JAZZ_DEFAULTS,...options},pos=((step%16)+16)%16,bar=Math.floor(step/16),v=p.variation,notes=[];
 const emit=(note,velocity,role='groove')=>notes.push({type:'note',note,velocity,role,genre,length:.055+.13*p.length});
 const busy=energy>.08,build=phase==='build',drop=phase==='drop',voice=phase==='voice';
 const stage=phase==='regular'?(rhythmStage??jazzRhythmStage(energy,progress,v)):0,pattern=stage?activeRhythm(genre,stage,bar,section,sectionBar??bar):null;
 if(drop){
  for(const h of searchSoloHits(phraseStep,genre))emit(h.note,h.velocity,h.role);
 }else if(voice){
  for(const h of voiceBreakHits(phraseStep))emit(h.note,h.velocity,h.role);
 }else if(genre==='jazz'){
  // Swung ride skips on beats two and four. Snare comping
  // changes over four bars while feet preserve the pulse on two and four.
  const rideLevel=([0,8].includes(pos)?66:[4,12].includes(pos)?73:40)+(bar%4===3&&pos===12?4:0);
  if((pattern?.cymbals||[0,4,6,8,12,14]).includes(pos))emit(pattern?.cymbalNote||39,rideLevel*(pattern?.cymbalLevel??1),'ride');
  if([4,12].includes(pos))emit(38,pos===12?53:49,'foot-hat');
  if([0,8].includes(pos))emit(36,pos===0?50:46,'feather-kick');
  const comps=pattern?.snare||[[6],[10],[2,14],[6,12]][bar%4];
  if(!build&&comps.includes(pos))emit(pattern?.lead||(bar%4===1?37:41),((pos===comps.at(-1)?busy?57:45:31)+stage*2)*(pattern?.handLevel??1),'comp');
 }else{
  const kicks=[[0,6,8],[0,3,10],[0,7,8],[0,6,11]][bar%4];
  if(kicks.includes(pos))emit(36,pos===0?104:84,'syncopated-kick');
  if((pattern?.snare||[4,12]).includes(pos))emit(pattern?.lead||41,94*(pattern?.handLevel??1),'backbeat');
  if((pattern?.cymbals||[0,2,4,6,8,10,12,14]).includes(pos))emit(pattern?.cymbalNote||38,(pos%4===0?64:48+stage*3)*(pattern?.cymbalLevel??1),'hat');
  if(pattern?.ghosts.includes(pos)||!pattern&&[3,11,15].includes(pos)&&hash(bar*17+pos)<v*(busy?.85:.35))emit(pattern?.lead||41,30+18*energy,'ghost');
 }
 for(const h of pattern?.hits||[])if(h.at===pos)emit(h.note,h.velocity,[40,42].includes(h.note)?'tom-reply':'section-phrase');
 // Typing retains the chosen kit; search and voice own separate arrangements.
 if(build){
  if([3,11].includes(pos)||progress>.35&&[7,15].includes(pos)||progress>.72&&[6,14].includes(pos))emit(pos===15&&progress>.6?42:41,40+42*progress,'typing-fill');
 }
 const levels={36:p.kick_level,37:p.snare_level,38:p.cymbal_level,39:p.cymbal_level,40:p.tom_level,41:p.snare_level,42:p.tom_level,43:p.cymbal_level};
 const byNote=new Map();
 for(const n of notes){
  const kick=n.note===36&&!voice?unit(energy)*p.kick_response:0;
  const accent=[38,39,41].includes(n.note)?unit(energy)*(genre==='jazz'?(pos%4===0?7:4):(pos%4===0?9:14)):0;
  const kickTop=genre==='jazz'?86:110,kickDepth=genre==='jazz'?.3:.4;
  const velocity=Math.round(Math.min(127,(n.velocity+(kickTop-n.velocity)*kick*kickDepth+accent)*levels[n.note]));if(velocity<=0)continue;
  const h={...n,velocity,traffic:false,offsetBeats:drumGridBeat(step,genre,p.swing)-step/4};
  if(!byNote.has(h.note)||byNote.get(h.note).velocity<h.velocity)byNote.set(h.note,h);
 }
 return [...byNote.values()];
}

export function jazzDrumControls(params={},near=.5,genre=params.style){
 const p={...JAZZ_DEFAULTS,...params};
 return [[7,gainCC(.56*p.volume,'track')],...[[80,0],[81,genre==='funk'?127:0],[82,0],[83,0],[77,0],[78,genre==='jazz'?127:0],[89,0],[90,0],[91,0],[79,0]],
  [74,Math.round(112-45*p.distance_filter*(1-unit(near)))],[71,14],[75,0],[76,Math.round(40+70*p.length)],
  [87,0],[88,0],[94,0],[116,0],[117,0]];
}

export class JazzDrums {
 constructor(){this.reset();}
 reset(){this.step=null;this.entryPending=true;this.queue=[];this.sent=new Map();this.cursor=0;this.identity=null;this.lastActive=-Infinity;this.charge=0;this.energy=0;this.peak=0;this.phase='regular';this.until=-Infinity;this.typingAt=null;this.voiceAt=null;this.seen={};this.lastReply=-Infinity;this.reply=0;this.genre=null;this.now=null;this.clock=null;this.rhythmStage=0;this.rhythmBar=null;this.rhythmActive=false;this.activeSeconds=0;this.section=0;this.sectionStart=null;this.phraseActive=false;this.lastCueAccent=-Infinity;this.accentPeak=0;}
 take(sample,now,timing,options={},cue=null,{held=false}={}){
  const p={...JAZZ_DEFAULTS,...options},sec=60/timing.bpm,dt=Math.max(0,Math.min(.1,now-(this.now??now)));
  if(sample?.identity&&this.identity&&sample.identity!==this.identity)this.reset();
  if(sample?.identity)this.identity=sample.identity;
  if(this.clock&&Math.abs(timing.beat-(this.clock.beat+(now-this.clock.at)*this.clock.bpm/60))>.15){this.step=null;this.queue=[];this.sent.clear();}
  for(const [key,beat] of this.sent)if(beat<timing.beat-.5)this.sent.delete(key);
  this.now=now;this.clock={at:now,beat:timing.beat,bpm:timing.bpm};this.variation=p.variation;
  this.genre??=p.style;
  if(this.step===null)this.step=Math.ceil((timing.beat+Math.max(0,now+.025-timing.timeFor(timing.beat))/sec)*4-1e-8);
  const fresh=!held&&sample?.identity&&sample.fresh!==false,packets=[];
  if(fresh)for(const e of sample.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   const at=e.capturedAt??e.at;if(!Number.isFinite(at)||now-at>.6||at>now+.02)continue;
   const bytes=(e.up||0)+(e.down||0),strength=unit(Math.log1p(bytes/64)/Math.log1p(24000/64));
   if(strength>.12)packets.push({...e,strength});
  }
  const strongest=packets.reduce((best,e)=>!best||e.strength>best.strength?e:best,null);
  // A retained activity estimate is not a new packet. Only fresh packets
  // drive these accents, so stopping really returns to the resting drummer.
  const strength=held?0:strongest?.strength||0;
  const beganBurst=strength>.16&&now-this.lastActive>.45;
  const risingBurst=strength>.16&&strength>this.accentPeak+.18&&now-this.lastCueAccent>.3;
  if(strength>.16){this.lastActive=now;this.peak=strength;}
  const energyAt=at=>held?0:this.peak*unit((this.lastActive+p.release_s-at)/Math.max(.04,p.release_s-.06));
  this.energy=energyAt(now);
  this.phraseActive=this.energy>0;
  const memoryActive=!held&&this.peak>.16&&now-this.lastActive<Math.max(p.release_s,Math.min(2.5,p.reset_s));
  // Nearby packets form one short activity window. Count that time rather
  // than only the single animation frame in which each packet arrived.
  if(!held&&now-this.lastActive<.6&&this.peak>.16){
   const earned=dt*(.5+.5*this.peak);this.charge=Math.min(p.build_s,this.charge+earned);
  }
  // The full journey has a time budget. Strength shapes each answer; it
  // must not secretly multiply the displayed twenty seconds into a minute.
  if(this.phase==='regular'&&memoryActive)this.activeSeconds+=dt;
  if(now-this.lastActive>p.reset_s){
   this.charge=Math.max(0,this.charge-dt*3);
   if(this.charge===0){this.activeSeconds=0;this.section=0;this.sectionStart=null;this.phraseActive=false;}
  }
  const journey=jazzJourney(this.activeSeconds,p.build_s,timing.bpm);
  const progress=unit(this.activeSeconds/journey.total);this.progress=progress;
  const newCue=name=>{const stamp=cue?.[name+'Stamp'];if(held||!cue?.inputAvailable||!Number.isFinite(stamp)||stamp===this.seen[name]||!(cue[name]||cue[name+'Event']))return false;this.seen[name]=stamp;return true;};
  const typingEvent=newCue('typing'),searchEvent=newCue('search');
  if(typingEvent&&!(cue?.app==='spotify'&&['search','drop'].includes(this.phase))){if(this.phase!=='build')this.typingAt=timing.beat;this.phase='build';}
  const panEvent=newCue('pan');
  if(newCue('voice')){
   if(this.phase!=='voice'){this.voiceAt=Math.ceil(timing.beat+.12/sec);this.queue=this.queue.filter(e=>e.beat<this.voiceAt);}
   this.phase='voice';this.until=Math.max(this.voiceAt,timing.beat)+16;
  }
  // One search starts one complete feature. Repeated network cues from its
  // loading traffic must not keep restarting the opening bar.
  if(searchEvent&&!['search','drop'].includes(this.phase)){this.phase='search';this.dropBeat=Math.ceil(timing.beat+.12/sec);this.until=this.dropBeat+16;this.queue=this.queue.filter(e=>e.beat<this.dropBeat);}
  if(this.phase==='search'&&timing.beat>=this.dropBeat)this.phase='drop';
  if(['drop','voice'].includes(this.phase)&&timing.beat>=this.until)this.phase='regular';
  if(this.phase==='build'&&(cue?.app==='spotify'?panEvent:!cue?.typing&&strength>.3&&timing.beat-(this.typingAt??0)>4)){this.phase='regular';this.typingAt=null;}
  // Distinct arrivals sit on the shared grid. Cue IDs are consumed above;
  // another poll cannot replay an accent or restart the four-bar feature.
  const activityAccent=!held&&this.phase==='regular'&&(panEvent||beganBurst||risingBurst)&&now-this.lastCueAccent>.16;
  const browseAccent=typingEvent&&this.phase==='build';
  const controlAccent=searchEvent&&cue?.app==='spotify';
  if(activityAccent||browseAccent||controlAccent){
   const force=activityAccent&&strongest?strength:unit((cue?.strength||0)/100);
   const role=controlAccent?'control-accent':browseAccent?'browse-accent':'activity-accent';
   const hits=controlAccent?[[43,(100+24*force)*p.cymbal_level]]:browseAccent?[[41,(86+30*force)*p.snare_level*p.packet_amount]]:
    [[36,(90+32*force)*p.kick_level*p.kick_response],[37,(60+24*force)*p.snare_level*p.packet_amount]];
   let step=nextDrumGridStep(timing.beat+.035/sec,this.genre,p.swing);
   // A groove hit already dispatched during lookahead cannot be replaced.
   while(hits.some(([note])=>this.sent.has(note+':'+drumGridBeat(step,this.genre,p.swing).toFixed(4))))step++;
   const beat=drumGridBeat(step,this.genre,p.swing);
   for(const [note,velocity]of hits)if(velocity>0)this.queue.push({type:'note',note,velocity:Math.min(127,Math.round(velocity)),length:controlAccent?.3:.12,beat,genre:this.genre,role,cueAccent:true,traffic:activityAccent&&!panEvent,
    ...(activityAccent&&strongest?{sourceId:strongest.id,capturedAt:strongest.capturedAt??strongest.at,direction:strongest.up>strongest.down?'up':'down'}:{})});
   if(activityAccent){this.lastCueAccent=now;this.accentPeak=force;}
  }
  if(this.energy===0)this.accentPeak=0;
  if(held){this.queue=[];this.energy=0;}
  if(this.energy===0){this.queue=this.queue.filter(e=>!e.traffic);this.lastReply=-Infinity;}
  // Short call-and-response motifs, quantised to the same drummer. Packet
  // direction chooses the lead; size controls force and one/two-hit replies.
  const currentBar=Math.floor(timing.beat/4),scene=activeRhythm(this.genre,this.rhythmActive?this.rhythmStage:0,currentBar,this.section,Math.max(0,currentBar-(this.sectionStart??currentBar)));
  if(strongest&&p.packet_amount>0&&timing.beat>=this.lastReply&&!['search','drop','voice'].includes(this.phase)&&scene.details!==false){
   const firstStep=nextDrumGridStep(timing.beat+.035/sec,this.genre,p.swing);
   const first=drumGridBeat(firstStep,this.genre,p.swing),count=beganBurst?(strongest.strength>.75?3:strongest.strength>.35?2:1):strongest.strength>.85&&progress>.25&&this.reply%4===3?2:1;
   const up=strongest.up>strongest.down,turn=(this.reply+Math.floor(progress*3))%4;
   const motif=scene.packetNotes?(up?[...scene.packetNotes].reverse():scene.packetNotes):beganBurst?(up?[41,42,38]:[42,37,41]):(up?[[37,38],[39,37],[38,41],[37,42]]:[[41,38],[39,37],[38,41],[42,37]])[hash(this.reply+17)<unit(p.variation)?turn:0];
   for(let i=0;i<count;i++){
    let note=motif[i%motif.length];
    if(scene.packetNotes&&!scene.packetNotes.includes(note))note=scene.packetNotes[i%scene.packetNotes.length];
    const level=partLevel(p,note),step=firstStep+i*2;
    if(level>0)this.queue.push({beat:drumGridBeat(step,this.genre,p.swing),type:'note',note,velocity:Math.round((beganBurst?64+28*strongest.strength:52+24*strongest.strength)*p.packet_amount*level*(i===2?.72:i?.88:1)),length:.09,genre:this.genre,role:'packet-answer',traffic:true,sourceId:strongest.id,capturedAt:strongest.capturedAt??strongest.at,direction:up?'up':'down'});
   }
   this.lastReply=first+1;this.reply++;
  }
  const horizon=timing.beat+.09/sec;
  while(this.step/4<horizon){
   const step=this.step++,beat=step/4;
   if(beat<timing.beat-.03/sec)continue;
   // Keep the old groove until the next downbeat on a Jazz/Funk switch.
   if(step%16===0&&this.genre!==p.style){this.genre=p.style;this.queue=[];this.sectionStart=step/16;}
   const phase=['search','drop','voice'].includes(this.phase)&&beat>=this.until?'regular':this.phase==='voice'&&beat<this.voiceAt?'regular':this.phase==='search'&&beat>=this.dropBeat?'drop':this.phase;
   // The resting Jazz kick occurs on beats one/three. On entering the app,
   // acknowledge the very next beat rather than waiting for that next pair.
   if(this.entryPending&&step%4===0){
    this.entryPending=false;
    if(phase==='regular'&&p.kick_level>0)this.queue.push({type:'note',note:36,velocity:Math.min(127,Math.round(68*p.kick_level)),length:.12,beat,genre:this.genre,role:'kit-entry',traffic:false});
   }
   const energy=unit(energyAt(timing.timeFor(drumGridBeat(step,this.genre,p.swing))));
   const bar=Math.floor(step/16);
   // Memory preserves development across tile-fetch gaps; it must not hold
   // the audible additions. Use the actual swung hit time for their release.
   const phraseActive=energy>0;
   // A future swung slot may already be outside the release. Play that slot
   // as base, but do not unlatch the current live phrase ahead of its time.
   if(!this.phraseActive)this.rhythmActive=false;
   else if(bar!==this.rhythmBar||!this.rhythmActive&&step%4===0){this.rhythmStage=p.variation>.01?3:0;this.rhythmActive=true;}
   this.rhythmBar=bar;
   const rhythmStage=this.rhythmActive&&phraseActive?this.rhythmStage:0;
   if(phase==='regular'&&rhythmStage>0)this.sectionStart??=bar;
   if(phase==='regular'&&memoryActive&&p.variation>.01&&step%journey.boundarySteps===0){
    this.sectionStart??=bar;
    if(journey.section>this.section){this.section=journey.section;this.sectionStart=bar;}
   }
   const sectionBar=Math.max(0,bar-(this.sectionStart??bar));
   const arrangement=activeRhythm(this.genre,rhythmStage,bar,this.section,sectionBar);
   this.queue=this.queue.filter(e=>!e.traffic||e.beat<beat||phase==='regular'&&(e.cueAccent||arrangement.details!==false&&(!arrangement.packetNotes||arrangement.packetNotes.includes(e.note))));
   const phraseStep=Math.round((beat-(phase==='voice'?this.voiceAt:this.dropBeat))*4);
   for(const h of jazzDrumStep({step,genre:this.genre,phase,energy,phraseStep,rhythmStage,section:this.section,sectionBar,progress:phase==='build'?unit((beat-this.typingAt)/16):progress,options:p}))this.queue.push({...h,beat:beat+h.offsetBeats});
  }
  const ready=this.queue.filter(e=>e.beat<=horizon&&e.beat>=timing.beat-.025/sec&&(!e.traffic||energyAt(timing.timeFor(e.beat))>0));this.queue=this.queue.filter(e=>e.beat>horizon);
  const unique=new Map();for(const e of ready){if(e.velocity<=0||p.volume<=0)continue;const velocity=Math.min(127,Math.round(e.velocity*jazzHitBoost(p.volume))),key=e.note+':'+e.beat.toFixed(4),old=unique.get(key);if(!old||old.velocity<velocity)unique.set(key,{...e,velocity,at:timing.timeFor(e.beat)});}
  // A later packet can target a groove hit already sent during lookahead.
  // Merge across scheduling calls too, otherwise that same pad fires twice.
  const output=[];
  for(const [key,hit] of unique)if(!this.sent.has(key)){this.sent.set(key,hit.beat);output.push(hit);}
  return output.sort((a,b)=>a.at-b.at);
 }
 status(){const stage=this.phraseActive&&this.rhythmActive?this.rhythmStage:0,bar=Math.floor((this.clock?.beat||0)/4),soloBar=Math.min(3,Math.max(0,Math.floor(((this.clock?.beat||0)-(this.dropBeat||0))/4)));return {genre:this.genre,phase:this.phase,progress:this.progress||0,energy:this.energy,phraseActive:this.phraseActive,reply:this.reply,section:this.section,activeSeconds:this.activeSeconds,stage:this.phase==='build'?'Snare conversation':this.phase==='drop'?`Search solo · ${SOLO_PHRASES[soloBar]}`:this.phase==='voice'?'Microphone · rim + brush break':stage===3?activeRhythm(this.genre,stage,bar,this.section,Math.max(0,bar-(this.sectionStart??bar))).label:(this.genre==='funk'?FUNK_RHYTHM_NAMES:JAZZ_RHYTHM_NAMES)[stage]};}
}
