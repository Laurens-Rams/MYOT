import {kitSettings} from './traffic-kit.js';
import {tomPitch} from './drum-probability.js';

// Like Router bursts / Toned pulses: threshold each direction independently,
// then map its byte amount to one attack. A fixed buffer preserves arrival
// intervals; there is no beat quantisation, generated phrase or queued roll.
export class TrafficArrivalToms {
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.cursor=0;this.queue=[];this.history=[];this.latest={up:0,down:0};this.last={up:-Infinity,down:-Infinity};this.lastHit=-Infinity;}
 take(sample,now,timing,params={},music={}){
  const p=kitSettings(params),key=JSON.stringify([p,music.root,music.scale]);
  if(!sample?.identity||sample.fresh===false||sample.signalHeld||sample.signalExpired)sample=null;
  if(key!==this.key||sample&&sample.identity!==this.identity){
   if(this.key!==undefined&&key!==this.key||sample&&this.identity!==undefined&&sample.identity!==this.identity)this.started=now;
   this.reset();this.key=key;this.identity=sample?.identity;
  }
  this.simulation=!!sample?.simulation;
  if(!sample){this.queue=[];return [];}
  for(const e of sample.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||!Number.isFinite(e.up)||!Number.isFinite(e.down)||e.up<0||e.down<0)continue;
   for(const direction of ['down','up']){
    const bytes=e[direction];if(!bytes)continue;this.latest[direction]=bytes;
    const strength=Math.min(1,bytes/(direction==='up'?p.up_reference:p.reference))**p.curve;
    const entry={id:e.id,at:e.at,direction,bytes,strength,voice:'tom',notes:[],outcome:'below threshold'};
    this.history.push(entry);if(bytes<p.minimum)continue;
    const gain=p.probability_accent_gain*p.tom_gain*p[direction+'_gain'];
    if(gain<=0){entry.outcome='muted';continue;}
    const at=(Number.isFinite(e.capturedAt)?e.capturedAt:e.at)+.22;
    if(at<now-.025){entry.outcome='late · skipped';continue;}
    // Overload is dropped, never deferred into an invented later rhythm.
    if(at-this.last[direction]<p.retrigger_ms/1000-1e-9){entry.outcome='too close · skipped';continue;}
    this.last[direction]=at;entry.outcome='arrival hit · queued';
    this.queue.push({entry,hit:{type:'tone',kitVoice:'tom',note:tomPitch(strength,p,music),
     velocity:Math.round(Math.max(1,Math.min(120,(64+48*strength)*gain))),
     length:p.tom_tail,at,cue:true,traffic:true,arrival:true,sourceId:e.id,direction}});
   }
  }
  this.history=this.history.filter(e=>now-e.at<10).slice(-160);
  const ready=this.queue.filter(q=>q.hit.at<=now+.09);this.queue=this.queue.filter(q=>q.hit.at>now+.09);
  return ready.flatMap(({entry,hit})=>{
   if(hit.at<now-.025){entry.outcome='late · skipped';return [];}
   entry.outcome='arrival hit · played';entry.notes.push({voice:'tom',note:hit.note,velocity:hit.velocity,at:hit.at});this.lastHit=hit.at;return [hit];
  });
 }
 status(now){return {simulation:this.simulation,latest:this.latest,history:this.history.filter(e=>now-e.at<10),now};}
}
