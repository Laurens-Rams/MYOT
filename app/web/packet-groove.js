import {retimeEvents} from './drum-distance-tempo.js';
import {grooveBar} from './drum-expressive.js';
import {PACKET_DRUM_NOTES} from './packet-drum-settings.js';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const referenceVoices=Object.fromEntries(Object.entries(PACKET_DRUM_NOTES).map(([voice,note])=>[note,voice]));
const role=e=>e.type==='reference'?'percussion':e.note===36?'body':[37,41].includes(e.note)?'backbeat':'hat';
const fresh=s=>s?.identity&&s.fresh!==false&&!s.signalHeld&&!s.signalExpired;

// The accepted old grooves supply possible positions, not a looping backing
// arrangement. Every non-foundation strike spends expiring packet credit.
export class PacketGroove {
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.cursor=0;this.energy=0;this.level=0;this.history=[];this.queue=[];this.pulses=[];this.tokens={hat:[],backbeat:[],body:[],percussion:[]};this.nextStep=null;this.lastDirect=-Infinity;this.lastTraffic=-Infinity;this.recent=[];this.latest={up:0,down:0};this.playoutDelay=.22;this.inputIdentity=undefined;}
 take(sample,now,timing,p,connection={}){
  const inputFresh=fresh(sample),identity=connection.identity??sample?.identity;
  const connectedPulse=p.packet_foundation==='steady'&&connection.connected&&identity;
  const sourceChanged=inputFresh&&this.inputIdentity!==undefined&&sample.identity!==this.inputIdentity;
  const key=JSON.stringify(Object.entries(p).filter(([k])=>k.startsWith('packet_')));
  if(this.key!==undefined&&(key!==this.key||identity!==this.identity||sourceChanged||Math.abs(timing.beat-(this.beat+(now-this.now)*this.bpm/60))>.1)){this.reset();this.started=now;}
  if(inputFresh)this.inputIdentity=sample.identity;
  const dt=Math.max(0,now-(this.now??now));
  retimeEvents(this.queue,{at:this.now,beat:this.beat,bpm:this.bpm},timing);
  Object.assign(this,{key,identity,bpm:timing.bpm,beat:timing.beat,now,mode:p.packet_mode,simulation:!!sample?.simulation,foundation:p.packet_foundation});
  if(!inputFresh){
   if(!connectedPulse){this.reset();this.started=now;return [];}
   // The explicit steady option follows a connected phone, independently of
   // packet-feed availability. Lost packets must not leave any old accents.
   this.queue=this.queue.filter(e=>e.foundation);this.tokens={hat:[],backbeat:[],body:[],percussion:[]};this.pulses=[];this.energy=0;
   sample={identity,events:[]};
  }
  // The live reader closes 250 ms bins before delivery. A fixed 220 ms delay
  // discarded valid accents. One bounded buffer preserves intervals inside a
  // received batch; shrink it slowly instead of jumping the rhythm backwards.
  const delays=(sample.events||[]).filter(e=>e.id>this.cursor&&Number.isFinite(e.capturedAt)&&e.at>=this.started&&e.at<=now+.02&&now-e.at<=.35&&now-e.capturedAt<=.6&&e.capturedAt<=e.at)
   .map(e=>e.at-e.capturedAt+.045);
  this.playoutDelay=Math.min(.65,Math.max(.22,(this.playoutDelay??.22)-dt*.025,...delays));
  this.energy*=Math.exp(-dt/.85);
  const seconds=60/timing.bpm;
  for(const e of sample.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||![e.up,e.down].every(v=>Number.isFinite(v)&&v>=0))continue;
   const captured=Number.isFinite(e.capturedAt)?e.capturedAt:e.at;
   if(captured>now+.02||now-captured>.6)continue;
   // Any positive accepted payload can sustain the quiet foundation, even
   // below the threshold for accents. Use the same capture-time buffer.
   if(e.up+e.down>0)this.pulses.push({id:e.id,capturedAt:captured,available:captured+this.playoutDelay});
   const options=['up','down'].filter(d=>e[d]>=p.packet_minimum).map(direction=>({direction,bytes:e[direction],strength:clamp(Math.log1p(e[direction]/32)/Math.log1p(p[direction==='up'?'packet_up_reference':'packet_reference']/32))**p.packet_curve}));
   if(!options.length)continue;
   const strongest=options.sort((a,b)=>b.strength-a.strength)[0],s=strongest.strength;
   for(const d of ['up','down'])if(e[d])this.latest[d]=e[d];
   this.recent=this.recent.filter(t=>captured-t<1.5);this.recent.push(captured);
   const density=clamp((this.recent.length-2)/10);
   this.energy=Math.max(this.energy,.88*s+.12*density);
   this.lastTraffic=captured;
   const record={id:e.id,at:captured,capturedAt:captured,...strongest,notes:[],outcome:'arms rhythmic slots'};this.history.push(record);
   const available=captured+this.playoutDelay,until=Math.min(captured+4*seconds,available+seconds*(1.5+2*s)),detail=p.packet_detail;
   const amounts={hat:.65+2*s,backbeat:.15+1.6*s,body:Math.max(0,s-.25)*2.2,percussion:Math.max(0,s-.43)*(3+3*detail)};
   for(const [lane,credit] of Object.entries(amounts)){
    if(!credit)continue;
    const tokens=this.tokens[lane]=this.tokens[lane].filter(t=>t.until>=now&&t.credit>1e-8);tokens.push({credit,available,until,record});
    // A long download cannot bank a later unattended drum solo.
    // Retain the oldest still-valid credits until they reach the playback
    // buffer. Evicting them for newer traffic starved dense live streams.
    while(tokens.length>12||tokens.reduce((n,t)=>n+t.credit,0)>8)tokens.pop();
   }
   if(p.packet_mode==='direct'&&available>=now-.025&&available-this.lastDirect>=Math.max(.14,p.packet_space_ms/1000)){
    const upper=s>.62&&p.packet_max_level>=7&&p.packet_palette!=='low';
    if(p.packet_palette==='full'||p.packet_palette==='percussion'&&upper){
     const eventBeat=timing.beat+(available-now)/seconds,bar=Math.floor(eventBeat/4),position=((eventBeat%4)+4)%4;
     const reference=upper?grooveBar(bar,Math.min(8,p.packet_max_level),timing,{...p,combined_response:'expressive',expressive_progression:'reference',expressive_reference_gain:1}).filter(h=>h.type==='reference'&&(p.packet_palette==='full'||h.note!==120)):[];
     const closest=reference.reduce((best,h)=>!best||Math.abs(h.beat-position)<Math.abs(best.beat-position)?h:best,null);
     const voices=closest?reference.filter(h=>h.beat===closest.beat):[{type:'note',note:38,kitVoice:'hat',velocity:42+32*s,length:.065}];
     for(const h of voices)this.queue.push({...h,pan:undefined,foundation:false,
      at:available,velocity:Math.round(clamp(h.velocity*(upper?.72+.28*s:1)*p.packet_gain,1,120)),length:h.length??.12,
      traffic:true,sourceId:e.id,sourceIds:[e.id],capturedAt:captured,record,role:upper?'percussion':'hat'});
    }
    this.lastDirect=available;
   }
  }
  this.level=Math.min(p.packet_max_level,Math.floor(this.energy*9));
  this.pulses=this.pulses.filter(e=>now-e.capturedAt<=p.packet_pulse_hold_s).slice(-64);
  this.nextStep??=Math.ceil((timing.beat+.025/seconds)*4-1e-8);
  this.nextStep=Math.max(this.nextStep,Math.ceil((timing.beat-.025/seconds)*4-1e-8));
  while(timing.timeFor(this.nextStep/4)<=now+.09){
   const step=this.nextStep++,beat=step/4,bar=Math.floor(beat/4),position=((step%16)+16)%16;
   const at=timing.timeFor(beat),level=this.level;
   if(at<now-.025)continue;
   const full=p.packet_palette==='full',low=p.packet_palette==='low';
   const pulseSource=this.pulses.findLast(e=>e.available<=at&&at-e.capturedAt<=p.packet_pulse_hold_s);
   const pulse=p.packet_foundation==='steady'||p.packet_foundation==='packets'&&pulseSource;
   if(position%4===0&&(full||low)&&pulse&&p.packet_pulse_gain>0){
    const accent=[112,88,102,92][position/4];
    this.queue.push({type:'note',note:36,kitVoice:'kick',at,velocity:Math.round(clamp(accent*p.packet_pulse_gain*p.packet_gain,1,120)),length:.14,
      foundation:true,clocked:true,role:'foundation',...(p.packet_foundation==='packets'?{
       traffic:true,sourceId:pulseSource.id,sourceIds:[pulseSource.id],capturedAt:pulseSource.capturedAt}:{} )});
   }
   const templateLevel=p.packet_mode==='fragments'?Math.min(level,Number.isInteger(connection.rhythmCeiling)?Math.max(0,connection.rhythmCeiling):level):p.packet_mode==='grid'?Math.min(level,7):Math.min(level,6);
   const candidates=grooveBar(bar,templateLevel,timing,{...p,combined_response:'expressive',expressive_progression:'reference',
    expressive_groove_gain:1,expressive_reference_gain:1,expressive_reference_width:0,expressive_reference_backing:.28});
   const lanes=new Map();
   for(const e of candidates){
    if(Math.round(e.beat*4)!==position||e.note===36&&position%4===0||p.packet_palette==='percussion'&&e.note===120)continue;
    const lane=role(e);
    if(low&&lane!=='body'||!full&&!low&&lane!=='percussion')continue;
    if(p.packet_mode==='direct'&&['hat','percussion'].includes(lane))continue;
    if(!lanes.has(lane))lanes.set(lane,[]);lanes.get(lane).push(e);
   }
   // Keep the grid/direct backbeat in one place when strength crosses a level
   // between beats. The breaks choice retains the old half-time changes.
   if(p.packet_mode!=='fragments'){
    lanes.delete('backbeat');
    if(full&&level>0&&[4,12].includes(position))lanes.set('backbeat',[
     {type:'note',note:37,kitVoice:'snare',beat:position/4,velocity:position===4?100:108,length:.1}]);
   }
   // In the broken-grid choice, a peak also earns complete composite strikes
   // from the liked level-8 kit; preserve their layered timbre together.
   if(p.packet_mode==='grid'&&level===8&&p.packet_palette!=='low'){
    const reference=grooveBar(bar,8,timing,{...p,combined_response:'expressive',expressive_progression:'reference',expressive_reference_width:0,expressive_reference_gain:1});
    const composite=reference.filter(e=>e.type==='reference'&&Math.round(e.beat*4)===position&&(full||e.note!==120));
    if(composite.length)lanes.set('percussion',composite);
   }
   for(const [lane,events] of lanes){
    const swing=lane==='hat'&&position%2?p.packet_swing*seconds/4:0;
    const hitAt=at+swing;
    const tokens=this.tokens[lane]=this.tokens[lane].filter(t=>t.until>=hitAt&&t.credit>1e-8);
    const ready=tokens.filter(t=>t.available<=hitAt+1e-8);
    const cost=lane==='body'?1.2:1;
    if(ready.reduce((n,t)=>n+t.credit,0)<cost-1e-8)continue;
    let remaining=cost;const spent=[];
    for(const token of ready){const used=Math.min(remaining,token.credit);if(used>0)spent.push(token);token.credit-=used;remaining-=used;if(remaining<1e-8)break;}
    const source=spent.at(-1).record,strength=Math.max(...spent.map(t=>t.record.strength));
    for(const e of events){
     const velocity=Math.round(clamp(e.velocity*p.packet_gain*(.72+.28*strength)*(lane==='hat'?.78:1),1,120));
     if(p.packet_gain<=0)continue;
     this.queue.push({...e,at:hitAt,velocity,length:e.length??.1,pan:undefined,foundation:false,traffic:true,
      sourceId:source.id,sourceIds:spent.map(t=>t.record.id),capturedAt:source.capturedAt,record:source,role:lane});
    }
   }
  }
  this.history=this.history.filter(e=>now-e.at<10).slice(-192);
  const ready=this.queue.filter(e=>e.at<=now+.09);this.queue=this.queue.filter(e=>e.at>now+.09);
  return ready.filter(e=>e.at>=now-.025&&p.packet_gain>0&&e.velocity>0).map(({record,...hit})=>{
   if(record){record.outcome='scheduled in groove';record.notes.push({voice:hit.kitVoice??referenceVoices[hit.note],note:hit.note,velocity:hit.velocity,at:hit.at});}
   return hit;
  }).sort((a,b)=>a.at-b.at||a.note-b.note);
 }
 status(now){return {mode:this.mode,arrangement:'groove',foundation:this.foundation,level:this.level,simulation:this.simulation,latest:this.latest,history:this.history.filter(e=>now-e.at<10),now};}
}
