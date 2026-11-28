import {retimeEvents} from './drum-distance-tempo.js';
import {whatsappSettings} from './whatsapp-live-settings.js';
import {synthActivitySettings} from './synth-activity-settings.js';
import {PAD_MAP} from './drum-patterns.js';
import {PACKET_VOICES,packetSettings} from './packet-note-settings.js';
import {appOpeningActive} from './app-opening-policy.js';
// Shared Activity Lab acceptance: fresh transport payload, with TCP repeats
// removed. All services contribute; an app guess never invents a burst.
// Motion and simulations never enter this ledger. Browser times are seconds.
export const trafficPlaying=state=>state?.graph?.graph?.studio?.traffic_playing===true;
// The global traffic feed also serves drums and other explicitly burst-led
// voices. It must not replace the timing of an original Piano playing style.
export const trafficPianoPlaying=state=>trafficPlaying(state)&&state?.graph?.graph?.studio?.piano_style==='harmonic';
export const trafficDrumLevels=state=>trafficPlaying(state)&&state?.graph?.graph?.studio?.traffic_drum_levels===true;
export const trafficDrumBurst=state=>trafficDrumLevels(state)&&state?.graph?.graph?.studio?.traffic_drum_response==='burst';
export const trafficDrumSustain=state=>trafficDrumLevels(state)&&state?.graph?.graph?.studio?.traffic_drum_response==='sustain';
export const trafficDrumDirect=state=>trafficDrumLevels(state)&&state?.graph?.graph?.studio?.traffic_drum_response==='direct';
export const drumBurstLabel=level=>['Base pulse','Light burst','Light burst','Medium burst','Busy burst','Strong burst','Peak burst'][level]||'Base pulse';
// Keep the explicit audition source separate from actual phone traffic.
export const trafficForInput=(sample,simulated)=>!!sample?.simulation===!!simulated?sample:null;
export const trafficStrength=bytes=>bytes>0?Math.min(1,Math.log1p(bytes/64)/Math.log1p(24000/64)):0;
export function trafficLights(bytes){return bytes>0?Math.max(1,Math.ceil(trafficStrength(bytes)*6)):0;}
// Both real and simulated traffic use the same six-light strength and decay.
export function trafficLight(bytes,at,now){
 const age=now-at;return age>=0&&age<.24?{count:trafficLights(bytes),fade:1-age/.24}:{count:0,fade:0};
}
export function trafficInputs(state,neutralAudio=false){
 const graph=state?.graph?.graph;
 const neutral=neutralAudio&&graph?.studio?.interaction_mode==='distance-led'&&graph.studio.assignments?.includes('neutral');
 if((!neutral&&!trafficPlaying(state)&&!graph?.studio?.assignments?.includes('jazzdrums')&&!whatsappSettings().enabled&&!synthActivitySettings().enabled&&!PACKET_VOICES.some(id=>packetSettings(id).enabled))||!state.running||state.connection_lost||state.output?.panic||state.source?.mode!=='wifi'||state.source?.state==='error')return [];
 return (state.devices||[]).filter(d=>!d.simulation&&!(state.simulations||(state.simulation?[state.simulation]:[])).some(s=>s.track===d.track+1)&&d.admitted&&Number.isInteger(d.track)&&d.track>=0&&d.track<5&&!d.muted).flatMap(d=>{
  const track=d.track+1,row=state.graph.tracks.find(t=>t.track===track),phone=state.wifi?.phones?.find(p=>p.id===d.id);
  if(!phone?.associated||graph.nodes.find(n=>n.id===`track-${track}`)?.params.muted)return [];
  return [{track,id:d.id,neutral:neutral&&graph.studio.assignments[track-1]==='neutral',opening:appOpeningActive(phone.phone_activity),identity:`${track}|${d.id}|${phone.association_epoch??''}|${d.wifi?.reception_resets??0}|${row?.generation??''}|${state.graph.session}|${graph.studio.assignments[d.track]}|${phone.phone_activity?.stream_id??''}|${phone.phone_activity?.chat_clues?.resets??0}`}];
 });
}
export class TrafficLedger{
 constructor(){this.reset();}
 reset(){this.session=null;this.cursor=0;this.rows=new Map();this.received=-Infinity;this.live=false;}
 clear(){this.rows.clear();this.live=false;}
 sync(inputs){
  for(const [track,row] of this.rows)if(!inputs.some(i=>i.track===track&&i.identity===row.identity))this.rows.delete(track);
  for(const input of inputs){
   if(!this.rows.has(input.track))this.rows.set(input.track,{...input,events:[],rawEvents:[],deliveredEvents:[],up:0,down:0,upAt:-Infinity,downAt:-Infinity});
   const row=this.rows.get(input.track);row.opening=!!input.opening;row.neutral=!!input.neutral;
   if(!row.neutral){row.neutralBurst=null;row.neutralPrimed=false;}
   if(row.opening){Object.assign(row,{events:[],rawEvents:[],deliveredEvents:[],up:0,down:0,upAt:-Infinity,downAt:-Infinity,needsBaseline:true,neutralPrimed:false,neutralBurst:null});}
  }
 }
 accept(data,inputs,now,{neutralFresh=true}={}){
  if(!data||!Number.isFinite(data.sequence)||!Number.isFinite(data.now_ms)||!Array.isArray(data.events)){this.clear();return;}
  const changed=this.session!==data.session,previous=this.cursor;
  if(changed||!Number.isFinite(this.clockOffset))this.clockOffset=now-data.now_ms/1000;
  this.session=data.session;this.cursor=Math.max(changed?0:this.cursor,data.sequence);this.received=now;
  if(changed||data.skipped||data.state!=='live'){this.clear();this.sync(inputs);return;}
  this.live=true;this.sync(inputs);
  for(const row of this.rows.values()){
   if(row.opening)continue;
   // Decoder and burst streams have different clock origins. On release, use
   // the burst stream's own watermark, never compare their numeric clocks.
   // Consume the first post-window batch so no buffered opening packets replay.
   if(row.needsBaseline){row.acceptAfter=data.now_ms;row.needsBaseline=false;continue;}
   // A slow transport never turns an old download into new notes or lights.
   const groups=new Map();
   let swell=null;
   for(const r of data.events){
    if(Number.isFinite(row.acceptAfter)&&(!Number.isFinite(r?.[1])||r[1]<=row.acceptAfter||
      Number.isFinite(r[5])&&r[5]<=row.acceptAfter))continue;
    // Receipt-clock channel for uncertain-traffic notes. Column 1 is capture
    // time, column 5 receiver availability. Existing graph timing stays below.
    if(Array.isArray(r)&&Number.isFinite(r[0])&&r[0]>previous&&r[0]<=data.sequence&&r[2]===row.id&&
       ['up','down'].includes(r[3])&&Number.isFinite(r[4])&&r[4]>0&&Number.isFinite(r[5])&&
       data.now_ms-r[5]>=-20&&data.now_ms-r[5]<=250){
     row.deliveredEvents.push({id:r[0],at:now-(data.now_ms-r[5])/1000,direction:r[3],bytes:r[4],clock:'receiver availability'});
     // One envelope per phone and poll, even if thousands of packets arrive together.
     if(neutralFresh&&row.neutral&&row.neutralPrimed&&Number.isFinite(r[1])){
      swell??={phone:row.id,id:r[0],bytes:0,at:-Infinity,sources:{}};
      swell.id=r[0];swell.bytes+=r[4];swell.at=Math.max(swell.at,now-(data.now_ms-r[5])/1000);
      const capture=this.clockOffset+r[1]/1000,span=swell.sources[r[3]];
      if(span){span.first=Math.min(span.first,capture);span.last=Math.max(span.last,capture);}
      else swell.sources[r[3]]={first:capture,last:capture};
     }
    }
    if(!Array.isArray(r)||!Number.isFinite(r[0])||r[0]<=previous||r[2]!==row.id||!['up','down'].includes(r[3])||!Number.isFinite(r[4])||r[4]<=0||!Number.isFinite(r[1])||data.now_ms-r[1]>600||r[1]>data.now_ms+20)continue;
    row.rawEvents.push({id:r[0],sourceId:r[0],sourceTime:r[1]/1000,at:this.clockOffset+r[1]/1000,direction:r[3],bytes:r[4],clock:'decoder availability'});
    const key=Math.floor(r[1]/60),g=groups.get(key)||{id:0,up:0,down:0,at:now,capturedAt:Infinity};
    // Keep packet timing for direct sonification without changing the existing
    // receipt-time input used by levels, piano and the light envelope.
    g.capturedAt=Math.min(g.capturedAt,now+(r[1]-data.now_ms)/1000);
    g.id=Math.max(g.id,r[0]);g[r[3]]+=r[4];groups.set(key,g);
   }
   row.neutralPrimed=row.neutral;
   if(swell)row.neutralBurst=swell;
   for(const g of groups.values()){
    row.events.push(g);
    for(const d of ['up','down'])if(g[d]>0){row[d]=g[d];row[d+'At']=now;}
   }
   row.through=this.clockOffset+data.now_ms/1000;
   row.rawEvents=row.rawEvents.filter(e=>now-e.at<1.5).slice(-24000);
   row.deliveredEvents=row.deliveredEvents.filter(e=>now-e.at<.35).slice(-12000);
   row.events=row.events.filter(e=>now-e.at<.8).slice(-24);
  }
 }
 read(track,now){
  const row=this.rows.get(track);
  if(!this.live||now-this.received>.6||!row||row.opening||row.needsBaseline)return null;
  const light=d=>trafficLight(row[d],row[d+'At'],now);
  return {...row,events:row.events.filter(e=>now-e.at<.65),incoming:light('down'),outgoing:light('up')};
 }
}
export class TrafficSession{
 constructor({api,now=()=>performance.now()/1000}){this.api=api;this.now=now;this.ledger=new TrafficLedger();this.epoch=0;this.lastPoll=-Infinity;}
 update(state,neutralAudio=false){
  this.state=state;this.neutralAudio=neutralAudio;this.stateAt=this.now();const inputs=trafficInputs(state,neutralAudio),key=inputs.map(i=>i.identity).join(';');
  if(key!==this.key){this.key=key;this.epoch++;}
  this.ledger.sync(inputs);
  if(!inputs.length){this.ledger.clear();clearInterval(this.timer);this.timer=null;return;}
  this.timer??=setInterval(()=>this.tick(),70);this.tick();
 }
 read(track,now=this.now()){
  if(now-this.stateAt>.75||!trafficInputs(this.state,this.neutralAudio).some(i=>i.track===track))return null;
  return this.ledger.read(track,now);
 }
 readNeutral(track,now){
  const row=this.ledger.rows.get(track),burst=row?.neutralBurst;
  if(!this.ledger.live||row?.opening||now-this.stateAt>.75||!burst||now-burst.at>.25)return null;
  return burst;
 }
 async tick(){
  const now=this.now();if(this.busy||now-this.lastPoll<.075||now-this.stateAt>.75)return;
  const inputs=trafficInputs(this.state,this.neutralAudio);if(!inputs.length)return;
  this.busy=true;this.lastPoll=now;const epoch=this.epoch;
  try{const data=await this.api.request('/api/bursts?after='+this.ledger.cursor,undefined,{timeoutMs:1200});
   const received=this.now();
   if(epoch===this.epoch)this.ledger.accept(data,trafficInputs(this.state,this.neutralAudio),received,{neutralFresh:received-now<=.25});
  }catch{if(epoch===this.epoch)this.ledger.clear();}
  finally{this.busy=false;}
 }
 destroy(){this.epoch++;clearInterval(this.timer);this.ledger.reset();}
}

// A short, capped allowance turns burst groups into phrases. Silence cannot
// accumulate credit, and a paused/stalled tab never catches up missed attacks.
export class TrafficPhrase{
 constructor(now=0){this.started=now;this.cursor=0;this.credit=0;this.until=-Infinity;this.next=-Infinity;this.last=-Infinity;}
 take(sample,now,bpm=120,chords=false){
  if(!sample){this.credit=0;this.until=-Infinity;return null;}
  if(this.identity!==sample.identity){this.identity=sample.identity;this.credit=0;this.cursor=0;}
  for(const e of sample.events){
   if(e.id<=this.cursor)continue;this.cursor=e.id;
   if(e.at<this.started||now-e.at>.35)continue;
   this.strength=trafficStrength(e.up+e.down);
   this.credit=Math.min(4,this.credit+1+Math.floor(this.strength*2));this.until=e.at+.55;
  }
  if(now>this.until){this.credit=0;return null;}
  if(!this.credit||now<this.next)return null;
  const interval=Math.max(chords?.18:.09,60/Math.max(30,bpm)/(this.strength>.6?4:2));
  this.credit--;this.next=now+interval;this.last=now;
  return {strength:this.strength,interval,until:this.until};
 }
}

// Activity accumulates musical density, never proximity or body movement.
// A meaningful 60 ms group (256 bytes) raises at most one level per second.
// After one second quiet, six 1.5 s steps return a peak to zero in 10 s.
export class TrafficDrumLevel {
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.level=0;this.active=true;this.cursor=0;this.lastRise=-Infinity;this.lastBurst=-Infinity;this.nextFall=Infinity;this.lastTrigger=-Infinity;this.progress=0;this.required=0;this.window=10;this.sustained=0;}
 get musicalLevel(){return this.level;}
 update(sample,now){
  if(sample&&this.identity!==sample.identity){this.reset();this.identity=sample.identity;}
  while(this.level>0&&now>=this.nextFall){this.level--;this.nextFall+=1.5;}
  let burst=false;
  for(const e of sample?.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||!Number.isFinite(e.up)||!Number.isFinite(e.down)||e.up<0||e.down<0||e.up+e.down<256)continue;
   burst=true;this.lastBurst=Math.max(this.lastBurst,e.at);
  }
  if(burst){
   if(now-this.lastRise>=1-1e-9){this.level=Math.min(6,this.level+1);this.lastRise=now;}
   this.nextFall=this.lastBurst+2.5;
  }
  this.progress=this.level;return false;
 }
}

// Direct burst audition: reuse the seven existing groove intensities without
// a staircase or a ten-second memory. Each fresh 60 ms group owns its expiry;
// a later weak request cannot prolong an earlier peak. Units are bytes/group.
export function drumBurstLevel(bytes){
 if(!Number.isFinite(bytes)||bytes<256)return 0;
 return [256,1000,2400,5000,9000,16000].filter(n=>bytes>=n).length;
}
export class TrafficDrumBurst {
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.level=0;this.active=true;this.cursor=0;this.pulses=[];this.lastTrigger=-Infinity;this.progress=0;this.required=0;this.window=0;this.sustained=0;}
 get musicalLevel(){return this.level;}
 pulseLevel(e){return drumBurstLevel(e.up+e.down);}
 update(sample,now,timing,beats=1){
  const beat=timing.beat,bpm=timing.bpm,span=beats===2?2:1;
  if(sample&&this.identity!==sample.identity){this.reset();this.identity=sample.identity;}
  if(this.lastBeat!=null&&beat<this.lastBeat-.1)this.pulses=[];
  this.lastBeat=beat;
  for(const e of sample?.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||!Number.isFinite(e.up)||!Number.isFinite(e.down)||e.up<0||e.down<0)continue;
   const level=this.pulseLevel(e);if(!level)continue;
   // The 100 ms scheduling margin avoids retriggering a hit already queued.
   const eventBeat=beat+(e.at-now)*bpm/60;
   const start=Math.ceil((eventBeat+.1*bpm/60)*4-1e-9)/4;
   this.pulses.push({level,until:start+span});
  }
  this.pulses=this.pulses.filter(p=>p.until>beat+1e-9).slice(-64);
  this.level=Math.max(0,...this.pulses.map(p=>p.level));this.progress=this.level/6;this.window=span;
  return false;
 }
}

// A short burst stays light (1) or strong (2). Only a continuing exchange earns
// more density: one extra level per three seconds, with a 600 ms gap tolerance.
// Reuse the independent musical expiry so stopping still removes the extras.
export class TrafficDrumSustain extends TrafficDrumBurst {
 reset(){super.reset();this.runStart=null;this.lastBurst=-Infinity;}
 pulseLevel(e){
  const bytes=e.up+e.down;if(bytes<256)return 0;
  if(e.at<this.lastBurst)return 0;
  if(e.at-this.lastBurst>.6+1e-9)this.runStart=e.at;
  this.lastBurst=e.at;
  this.sustained=Math.max(0,e.at-this.runStart);
  return Math.min(6,(bytes>=5000?2:1)+Math.floor((this.sustained+1e-9)/3));
 }
 update(sample,now,timing,beats=1){
  if(now-this.lastBurst>.6)this.sustained=0;
  const result=super.update(sample,now,timing,beats);
  this.progress=this.sustained;this.required=12;return result;
 }
}

// A separate event instrument: no generated groove or automatic base kick.
// Incoming occupies even sixteenths, outgoing odd sixteenths. Multiple packets
// in one slot merge into its strongest group, never become a catch-up roll.
export function trafficDrumVoice(direction,bytes){
 if(!Number.isFinite(bytes)||bytes<128)return null;
 const voice=direction==='down'?(bytes>=5000?0:bytes>=1000?4:5)
  :direction==='up'?(bytes>=9000?3:bytes>=2400?6:2):null;
 if(voice===null)return null;
 const strength=trafficStrength(bytes);
 return {voice,note:PAD_MAP[voice],velocity:Math.round((voice===0?82:voice===2||voice===3?46:56)+strength*32)};
}
export class TrafficDrumDirect {
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.cursor=0;this.slots=new Map();this.sentStep={up:-Infinity,down:-Infinity};this.lastHit=-Infinity;}
 take(sample,now,timing){
  if(!sample){this.slots.clear();return [];}
  if(this.identity!==sample.identity){this.reset();this.identity=sample.identity;}
  if(this.timing&&(Math.abs(timing.beat-(this.timing.beat+(now-this.timing.at)*this.timing.bpm/60))>.1)){this.slots.clear();this.sentStep={up:-Infinity,down:-Infinity};}
  retimeEvents(this.slots.values(),this.timing,timing);
  this.timing={beat:timing.beat,bpm:timing.bpm,at:now};
  for(const e of sample.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||!Number.isFinite(e.up)||!Number.isFinite(e.down)||e.up<0||e.down<0)continue;
   for(const direction of ['down','up']){
    const bytes=e[direction],hit=trafficDrumVoice(direction,bytes);if(!hit)continue;
    const parity=direction==='up'?1:0;
    const eventBeat=timing.beat+(e.at-now)*timing.bpm/60;
    const step=Math.ceil(((eventBeat+.1*timing.bpm/60)*4-parity)/2-1e-9)*2+parity;
    const at=timing.timeFor(step/4),key=`${direction}:${step}`;
    if(step<=this.sentStep[direction]||at<now-.025||at>now+.125+30/timing.bpm)continue;
    const previous=this.slots.get(key);
    if(!previous||bytes>previous.bytes)this.slots.set(key,{...hit,at,step,direction,bytes,cue:true,traffic:true});
   }
  }
  const hits=[];
  for(const [key,event] of this.slots){
   if(event.at>now+.09)continue;
   this.slots.delete(key);this.sentStep[event.direction]=Math.max(this.sentStep[event.direction],event.step);
   if(event.at>=now-.025){hits.push(event);this.lastHit=event.at;}
  }
  return hits.sort((a,b)=>a.at-b.at);
 }
}

export class TrafficDrumAccents{
 constructor(now=0){this.started=now;this.cursor=0;this.lastDown=-Infinity;this.lastUp=-Infinity;}
 take(sample,now,timing){
  if(!sample)return [];
  if(this.identity!==sample.identity){this.identity=sample.identity;this.cursor=0;}
  let up=0,down=0;
  for(const e of sample.events){if(e.id<=this.cursor)continue;this.cursor=e.id;if(e.at<this.started||now-e.at>.3)continue;up+=e.up;down+=e.down;}
  const beat=Math.ceil((timing.beat+.02)*4)/4,at=timing.timeFor(beat),events=[];
  if(at<now-.025||at>now+.3)return events;
  if(down&&now-this.lastDown>=Math.max(.23,60/timing.bpm/2)){
   this.lastDown=now;const strength=trafficStrength(down);
   events.push({note:PAD_MAP[0],voice:0,at,velocity:80+Math.round(35*strength),cue:true,traffic:true});
   if(strength>.82&&now-(this.lastDouble??-Infinity)>1.2){events.push({note:PAD_MAP[0],voice:0,at:at+60/timing.bpm/4,velocity:80,cue:true,traffic:true});this.lastDouble=now;}
  }
  if(up&&now-this.lastUp>=Math.max(.12,60/timing.bpm/4)){this.lastUp=now;events.push({note:PAD_MAP[2],voice:2,at,velocity:54+Math.round(35*trafficStrength(up)),cue:true,traffic:true});}
  return events;
 }
}

export function queueTrafficAccents(track,response){
 // Preserve accents of the other direction, replacing coincident pad hits.
 track.events=track.events.filter(e=>!response.some(c=>e.note===c.note&&Math.abs(e.at-c.at)<.1));
 track.events.push(...response);
}
