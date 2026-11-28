import {retimeEvents} from './drum-distance-tempo.js';
import {PACKET_DRUM_NOTES,packetDrumSettings} from './packet-drum-settings.js';
import {MapsDrums} from './maps-drum-engine.js';
import {MapsDrumJourney} from './maps-drum-journey.js';
import {MapsBurstGroove} from './maps-burst-engine.js';
import {PacketGroove} from './packet-groove.js';
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const BUFFER=.22,LOOKAHEAD=.09;
export function packetDrumStrength(bytes,reference,curve=1){return clamp(Math.log1p(bytes/64)/Math.log1p(reference/64))**curve;}
function voiceFor(direction,strength,p){
 let voice=p[direction==='down'?'packet_down_map':'packet_up_map'][Math.min(3,Math.floor(strength*4))];
 if(voice==='off')return voice;
 if(p.packet_palette==='low')return 'low';
 if(p.packet_palette==='percussion'&&voice==='low')voice='hollow';
 return voice;
}
function gridAt(time,timing,swing){
 const step=Math.ceil((timing.beat+(time-timing.now)*timing.bpm/60)*4-1e-8);
 return timing.timeFor(step/4)+(step%2?swing*60/timing.bpm/4:0);
}

// A packet owns every attack, including all children in a short fragment.
// No pattern counter, random draw, level ladder, or quiet backing clock.
export class PacketDrums {
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.cursor=0;this.queue=[];this.history=[];this.lastByVoice={};this.lastByDirection={};this.slots=new Map();this.density=new Map();this.latest={up:0,down:0};this.lastHit=-Infinity;}
 take(sample,now,timing,params={},music={},connection={}){
  if(params.maps_burst?.drumJourney&&(connection.journeyRoute||connection.soundTail&&this.journey)){
   this.mapsBurst=null;
   this.journey??=new MapsDrumJourney();
   return this.journey.take(now,timing,packetDrumSettings(params),{...connection,music});
  }
  this.journey=null;
  if(params.maps_burst?.enabled&&params.packet_arrangement==='groove'&&params.packet_mode==='fragments')return (this.mapsBurst??=new MapsBurstGroove(now)).take(sample,now,timing,packetDrumSettings(params),{...connection,music});
  if(this.mapsBurst){this.mapsBurst=null;this.groove=null;this.reset();this.started=now;}
  if(params.packet_mode==='maps')return (this.maps??=new MapsDrums(now)).take(sample,now,timing,params,music,connection);
  if(this.maps){this.maps=null;this.groove=null;this.reset();this.started=now;}
  if(params.packet_arrangement==='groove')return (this.groove??=new PacketGroove(now)).take(sample,now,timing,packetDrumSettings(params),connection);
  if(this.groove){this.groove=null;this.reset();this.started=now;}
  const p=packetDrumSettings(params),key=JSON.stringify(Object.entries(p).filter(([k])=>k.startsWith('packet_')));
  const changed=this.key!==undefined&&(key!==this.key||sample&&sample.identity!==this.identity||Math.abs(timing.beat-(this.beat+(now-this.now)*this.bpm/60))>.1);
  if(changed){this.reset();this.started=now;}
  retimeEvents(this.queue,{at:this.now,beat:this.beat,bpm:this.bpm},timing);
  Object.assign(this,{key,bpm:timing.bpm,beat:timing.beat,now,mode:p.packet_mode,simulation:!!sample?.simulation});
  if(!sample?.identity||sample.fresh===false||sample.signalHeld||sample.signalExpired){
   for(const {record} of this.queue)record.outcome='cancelled · input stopped';
   this.queue=[];this.started=now;return [];
  }
  this.identity=sample.identity;
  const clock={...timing,now};
  for(const e of sample.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||![e.up,e.down].every(v=>Number.isFinite(v)&&v>=0))continue;
   const capturedAt=Number.isFinite(e.capturedAt)?e.capturedAt:e.at;
   if(capturedAt>now+.02||now-capturedAt>.6)continue;
   for(const direction of ['down','up']){
    const bytes=e[direction];if(!bytes)continue;this.latest[direction]=bytes;
    const strength=packetDrumStrength(bytes,p[direction==='down'?'packet_reference':'packet_up_reference'],p.packet_curve);
    const voice=voiceFor(direction,strength,p),record={id:e.id,at:capturedAt,capturedAt,direction,bytes,strength,voice,notes:[],outcome:'below minimum'};
    this.history.push(record);
    if(bytes<p.packet_minimum)continue;
    if(voice==='off'||p.packet_gain<=0){record.outcome='muted';continue;}
    const first=p.packet_mode==='direct'?capturedAt+BUFFER:gridAt(capturedAt+BUFFER,clock,p.packet_swing);
    if(first<now-.025){record.outcome='late · skipped';continue;}
    if(first-(this.lastByDirection[direction]??-Infinity)<p.packet_space_ms/1000-1e-8){record.outcome='space kept';continue;}
    const count=p.packet_mode==='fragments'?1+Math.floor(strength*p.packet_detail*3.99):1;
    const step=60/timing.bpm/(strength>.8?8:4);
    // Size controls fragment length; direction controls its path through the kit.
    const colours=direction==='down'?['wood','skin','tick']:['metal','hollow','tick'];
    let queued=0;
    for(let i=0;i<count;i++){
     const at=first+i*step;if(at>capturedAt+.7)break;
     const colour=p.packet_palette==='low'?'low':i===0?voice:colours[i-1];
     const gap=colour==='low'?Math.max(.18,p.packet_space_ms/1000):p.packet_space_ms/1000;
     if(at-(this.lastByVoice[colour]??-Infinity)<gap-1e-8)continue;
     const slot=Math.round(at/.025);if((this.slots.get(slot)||0)>=2)continue;
     // Keep dense transfers articulate: at most eight strikes per half second.
     const window=Math.floor(at*2);if((this.density.get(window)||0)>=8)continue;
     const velocity=Math.round(clamp((45+55*strength)*p.packet_gain*(i===0?1:.68-.1*(i-1)),1,110));
     const pan=(direction==='down'?-1:1)*p.packet_width*(i%2?-.55:.65);
     const hit={type:'reference',note:PACKET_DRUM_NOTES[colour],kitVoice:colour,at,velocity,length:colour==='low'?.16:.07+strength*.07,
      ...(colour==='low'?{}:{pan}),cue:true,traffic:true,sourceId:e.id,capturedAt,direction,childIndex:i};
     this.queue.push({hit,record});this.lastByVoice[colour]=at;this.slots.set(slot,(this.slots.get(slot)||0)+1);this.density.set(window,(this.density.get(window)||0)+1);queued++;
    }
    record.outcome=queued?`queued · ${queued} hit${queued===1?'':'s'}`:'space kept';
    if(queued)this.lastByDirection[direction]=first;
   }
  }
  this.history=this.history.filter(r=>now-r.at<10).slice(-192);
  for(const slot of this.slots.keys())if(slot*.025<now-.1)this.slots.delete(slot);
  for(const window of this.density.keys())if((window+1)/2<now-.1)this.density.delete(window);
  const ready=this.queue.filter(x=>x.hit.at<=now+LOOKAHEAD).sort((a,b)=>a.hit.at-b.hit.at);
  this.queue=this.queue.filter(x=>x.hit.at>now+LOOKAHEAD);
  return ready.flatMap(({hit,record})=>{
   if(hit.at<now-.025){record.outcome='late · skipped';return [];}
   record.outcome='scheduled';record.notes.push({voice:hit.kitVoice,note:hit.note,velocity:hit.velocity,at:hit.at});this.lastHit=hit.at;return [hit];
  });
 }
 status(now){if(this.journey)return this.journey.status();if(this.mapsBurst)return this.mapsBurst.status(now);if(this.maps)return this.maps.status(now);return this.groove?this.groove.status(now):{mode:this.mode,simulation:this.simulation,latest:this.latest,history:this.history.filter(e=>now-e.at<10),now};}
}
