import {retimeEvents} from './drum-distance-tempo.js';
// Musical form from traffic evidence. No claim to read the phone's screen.
// No audio, MIDI, network or settings side effects: the caller schedules returned hits.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,Number.isFinite(v)?v:a));
export const MAPS_DEFAULTS={maps_family:'evolve',maps_intensity:.65,maps_accents:.65,maps_variation:.6,maps_cues:true};
export const MAPS_FAMILIES={evolve:'Evolving · pulse / broken / half-time',pulse:'Dark pulse',broken:'Broken machinery',half:'Heavy half-time'};
// Four-bar phrases, not a one-bar loop plus random fills. Hats and backbeats
// differ between families; variations retain an identifiable anchor.
export const MAPS_PHRASES={
 pulse:{kick:[[0,4,8,12],[0,4,8,12],[0,4,8,12],[0,4,8,14]],snare:[[4,12],[4,12],[4,12],[4,12]],hat:[[2,6,10,14],[2,6,10,15],[2,6,10,14],[2,6,11]],extra:[[7],[15],[3,11],[10]]},
 broken:{kick:[[0,6,10],[0,7,10],[0,6,11],[0,3,10]],snare:[[4,12],[4,12],[4,12],[4,14]],hat:[[2,7,11,14],[2,5,10,15],[2,7,10,14],[2,6,11]],extra:[[13],[13],[15],[7]]},
 half:{kick:[[0,7],[0,6],[0,3,11],[0,7]],snare:[[8],[8],[8],[8]],hat:[[2,6,11,14],[3,6,10,14],[2,7,11,14],[2,6,13]],extra:[[12],[14],[14],[3,12]]}
};
const names=['pulse','broken','half','broken'];
export class MapsDrums{
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.cursor=-Infinity;this.queue=[];this.history=[];this.recent=[];this.energy=0;this.nextStep=null;this.lastAccent=-Infinity;this.lastSpecial=-Infinity;this.lastDrop=-Infinity;this.lastTyping=-Infinity;this.lastBuild=-Infinity;this.lastPayload=-Infinity;this.build=null;this.drop=null;this.pendingDrop=null;this.phase='groove';this.family='pulse';this.episode=0;this.lastPhrase=null;this.budget=new Map();this.latest={up:0,down:0};this.cue='waiting';this.buffer=.28;this.cueStream=null;this.seenSearch=-Infinity;this.typingOn=false;this.earnedAt=-Infinity;this.variationIndex=0;}
 take(sample,now,timing,params={},music={},connection={}){
  const p={...MAPS_DEFAULTS,...params},identity=connection.identity??sample?.identity;
  const fresh=!!sample?.identity&&sample.fresh!==false&&!sample.signalHeld&&!sample.signalExpired;
  const connected=connection.connected??fresh;
  const key=JSON.stringify([p.maps_family,p.maps_intensity,p.maps_accents,p.maps_variation,p.maps_cues]);
  const discontinuity=this.now!==undefined&&(now<this.now||Math.abs(timing.beat-(this.beat+(now-this.now)*this.bpm/60))>.12);
  if(identity!==this.identity||key!==this.key||discontinuity){this.reset();this.started=now;}
  retimeEvents(this.queue,{at:this.now,beat:this.beat,bpm:this.bpm},timing);
  const dt=Math.max(0,now-(this.now??now));
  Object.assign(this,{identity,key,now,beat:timing.beat,bpm:timing.bpm,simulation:!!sample?.simulation});
  if(!identity||!connected||!Number.isFinite(timing.bpm)||timing.bpm<60||timing.bpm>180){this.reset();return [];}
  const beat=timing.beat,sec=60/timing.bpm,toBeat=t=>beat+(t-now)/sec;
  this.energy*=Math.exp(-dt/2.6);this.recent=this.recent.filter(e=>now-e.at<3.5);this.history=this.history.filter(e=>now-e.at<10).slice(-128);
  if(!fresh){this.queue=[];this.recent=[];this.build=null;this.pendingDrop=null;this.drop=null;this.energy=0;this.cue='input unavailable · foundation only';}
  for(const e of fresh?sample.events||[]:[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   const captured=Number.isFinite(e.capturedAt)?e.capturedAt:e.at;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||!Number.isFinite(captured)||captured>e.at+.02||now-captured>.65||![e.up,e.down].every(v=>Number.isFinite(v)&&v>=0)||e.up+e.down<=0)continue;
   this.buffer=clamp(Math.max(this.buffer-dt*.025,e.at-captured+.045),.28,.65);
   this.lastPayload=captured;this.latest={up:e.up,down:e.down};
   const direction=e.up>e.down?'up':'down',bytes=Math.max(e.up,e.down),reference=direction==='up'?(p.packet_up_reference??1600):(p.packet_reference??12000);
   const strength=clamp(Math.log1p(bytes/64)/Math.log1p(reference/64));
   const record={id:e.id,at:captured,capturedAt:captured,direction,bytes,strength,voice:direction==='up'?'wood':'tick',notes:[],outcome:'below accent threshold'};this.history.push(record);
   this.recent.push({at:captured,up:e.up,down:e.down,id:e.id});
   const active=this.recent.filter(x=>now-x.at<2&&x.down>0),incoming=active.reduce((sum,x)=>sum+x.down,0);
   this.energy=Math.max(this.energy,Math.min(.45,strength*.45),Math.min(1,incoming/Math.max(18000,(p.packet_reference??12000)*3)));
   if(this.energy>.55)this.earnedAt=now;
   if(active.length>=3&&incoming>=12000&&this.build===null)this.cue='repeated incoming bursts · exploration inference';
   if(bytes<Math.max(96,p.packet_minimum??128)||p.maps_accents<=0)continue;
   const at=timing.timeFor(Math.ceil((toBeat(captured+this.buffer))*4-1e-8)/4),bar=Math.floor(toBeat(at)/4);
   const count=this.budget.get(bar)||0;
   if(at<now-.025||at-this.lastAccent<sec*.5||count>=Math.ceil(4*clamp(p.maps_accents))){record.outcome='space kept';continue;}
   const special=strength>.8&&active.length>=3&&incoming>=12000&&beat-this.lastSpecial>=8&&p.packet_palette!=='low';
   let note=direction==='up'?41:strength>.7?39:38,type='note',voice=direction==='up'?'wood':'tick';
   if(special){type='reference';note=direction==='up'?124:126;voice=direction==='up'?'metal':'hollow';this.lastSpecial=beat;}
   if(p.packet_palette==='low'){record.outcome='upper accents muted';continue;}
   const hit={type,note,kitVoice:voice,at,velocity:Math.round(48+35*strength*clamp(p.maps_accents)),length:special?.12:.09,traffic:true,cue:true,sourceId:e.id,sourceIds:[e.id],capturedAt:captured,direction,origin:'packet',record};
   this.queue.push(hit);record.outcome='queued accent';this.lastAccent=at;this.budget.set(bar,count+1);
  }
  const maps=connection.maps;
  if(maps?.stream!==this.cueStream){this.cueStream=maps?.stream;this.seenSearch=-Infinity;this.typingOn=false;this.build=null;this.pendingDrop=null;}
  const typing=!!(fresh&&p.maps_cues&&maps?.available&&maps.typing);
  if(typing){
   this.lastTyping=beat;
   if(!this.typingOn&&this.build===null&&this.pendingDrop===null&&beat-this.lastDrop>=16&&beat-this.lastBuild>=12){this.build=Math.ceil(beat+.1);this.lastBuild=this.build;this.cue='Maps typing-like cue · short build';}
  }
  this.typingOn=typing;
  if(fresh&&p.maps_cues&&maps?.available&&maps.search&&Number.isFinite(maps.searchStamp)&&maps.searchStamp>this.seenSearch){
   this.seenSearch=maps.searchStamp;
   if(beat-this.lastDrop>=16&&this.pendingDrop===null){this.pendingDrop=Math.ceil(beat+.3);this.lastDrop=this.pendingDrop;this.cue='Maps search-like cue · drop';}
  }
  for(const b of this.budget.keys())if(b<Math.floor(beat/4)-2)this.budget.delete(b);
  if(this.pendingDrop!==null&&beat+.09/sec>=this.pendingDrop){this.drop=this.pendingDrop;this.build=null;this.pendingDrop=null;this.episode++;}
  // Abandoned typing never manufactures a drop. Let the tension resolve quietly.
  if(this.build!==null&&(beat-this.build>=8||beat-this.lastTyping>4)){this.build=null;this.cue='build released · no confirmed response';}
  this.phase=this.drop!==null&&beat-this.drop<8?'drop':this.build!==null&&beat>=this.build?'build':'groove';
  const horizon=now+.09;
  if(this.nextStep===null)this.nextStep=Math.ceil(beat*4-1e-8);
  // Never catch up a suspended tab by spraying missed notes.
  this.nextStep=Math.max(this.nextStep,Math.ceil((beat-.025/sec)*4-1e-8));
  const out=[];
  while(timing.timeFor(this.nextStep/4)<=horizon){
   const step=this.nextStep++,b=step/4,at=timing.timeFor(b),pos=((step%16)+16)%16,bar=Math.floor(step/16),phrase=Math.floor(bar/4),v=((bar%4)+4)%4;
   if(phrase!==this.lastPhrase){
    if(p.maps_family!=='evolve')this.family=Object.hasOwn(MAPS_PHRASES,p.maps_family)?p.maps_family:'pulse';
    else if(now-this.earnedAt<=8&&p.maps_variation>0&&phrase%(p.maps_variation>=.5?1:p.maps_variation>=.25?2:4)===0){this.family=names[++this.variationIndex%names.length];this.earnedAt=-Infinity;}
    else if(this.energy<.2)this.family='pulse';
    this.lastPhrase=phrase;
   }
   const phase=this.drop!==null&&b>=this.drop&&b-this.drop<8?'drop':this.build!==null&&b>=this.build?'build':'groove';
   const intensity=clamp(Math.max(phase==='drop'?.7:0,this.energy)*clamp(p.maps_intensity));
   const hits=[],add=(note,velocity,origin='phrase')=>hits.push({type:'note',note,velocity:Math.round(velocity),length:note===36?.16:.10,at,phase,family:this.family,origin,foundation:origin==='phrase'});
   const enabled=p.packet_foundation!=='off'&&(p.packet_foundation!=='packets'||now-this.lastPayload<Math.max(1.4,p.packet_pulse_hold_s??1.4));
   const beforeDrop=this.pendingDrop!==null&&b>=this.pendingDrop-.5&&b<this.pendingDrop;
   if(enabled&&!beforeDrop){
    if(phase==='build'){
     // A two-bar call/answer with low-end removal, not an accelerating roll.
     const buildBar=Math.floor((b-this.build)/4);
     if(buildBar===0&&pos===0)add(36,91,'build anchor');
     const motif=buildBar%2?[0,7,10,14]:[0,6,11];
     if(motif.includes(pos))add(pos===0?40:41,pos===0?78:59+4*(pos%3),'build motif');
     if([2,10].includes(pos))add(38,43,'build texture');
    }else{
     const pat=MAPS_PHRASES[this.family];
     if(phase==='drop'&&b===this.drop||pat.kick[v].includes(pos)||intensity>.5&&pat.extra[v].includes(pos))add(36,pos===0?105:pos%4===0?96:85);
     if(pat.snare[v].includes(pos))add(37,pos===12||pos===8?94:88);
     if(pat.hat[v].includes(pos))add(intensity>.4&&pos===14&&v%2===0?39:38,pos%4===2?57:44);
     if(intensity>.42&&[0,8].includes(pos)&&v!==3)add(38,35,'ghost');
     if(intensity>.5&&v===2&&pos===15)add(41,48,'ghost');
     // One short phrase-ending answer, earned by activity, leaving the next downbeat clear.
     if(intensity>.55&&v===3&&[13,15].includes(pos))add(pos===13?40:41,pos===13?65:58,'phrase answer');
    }
   }
   const accents=this.queue.filter(e=>Math.abs(e.at-at)<.015);this.queue=this.queue.filter(e=>Math.abs(e.at-at)>=.015);
   if(!beforeDrop){
    // Packet attacks take the upper slot; do not stack on top of a hat cloud.
    if(accents.length){
     if(hits.filter(e=>e.note===36||e.note===37).length>=2){accents[0].at+=sec/4;accents[0].record.outcome='next gap · backbeat kept';this.queue.push(accents[0]);}
     else{for(let i=hits.length-1;i>=0;i--)if([38,39,40,41].includes(hits[i].note))hits.splice(i,1);hits.push(accents[0]);}
    }
    const dedup=new Set();let kept=0;
    for(const e of hits.sort((a,b)=>(a.origin==='packet'?-1:0)-(b.origin==='packet'?-1:0))){
     if(dedup.has(e.note)||kept>=2||p.packet_palette==='low'&&e.note!==36||p.packet_palette==='percussion'&&e.note===36)continue;
     dedup.add(e.note);kept++;const gain=clamp(p.packet_gain??.9,0,1.2)*(e.note===36?clamp(p.packet_pulse_gain??.95,0,1.2):1);if(gain<=0)continue;
     const hit={...e,velocity:Math.round(clamp(e.velocity*gain,1,112))};delete hit.record;out.push(hit);
     if(e.record){e.record.outcome='scheduled';e.record.notes.push({at,note:e.note,voice:e.kitVoice,velocity:hit.velocity});}
    }
   }else for(const e of accents)e.record.outcome='pre-drop space';
  }
  for(const e of this.queue)if(e.at<now-.025)e.record.outcome='late · skipped';
  this.queue=this.queue.filter(e=>e.at>=now-.025&&e.at<=now+.8);
  this.lastHit=out.length?out.at(-1).at:this.lastHit;
  return out.sort((a,b)=>a.at-b.at||a.note-b.note);
 }
 status(now){return {mode:'maps',arrangement:'groove',phase:this.phase,family:this.family,cue:this.cue,energy:this.energy,simulation:this.simulation,latest:this.latest,history:this.history,now,level:Math.round(this.energy*8),foundation:'phrase',label:`${this.family} · ${this.phase}`};}
}
