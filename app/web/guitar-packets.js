import {SCALE_NOTES} from './piano-scales.js';
const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
// Receiver-availability time, in seconds. No action label, scroll credit or
// proximity threshold is required. Closely spaced packets share one pluck.
export class GuitarPacketGate {
 constructor(){this.reset();}
 reset(){this.identity=null;this.cursor=0;this.pending=null;this.last=-Infinity;this.tick=-Infinity;}
 update(sample,active,identity,now){
  const key=active&&sample&&!sample.simulation?`${identity}|${sample.identity}`:null;
  const reset=key!==this.identity||now<this.tick||now-this.tick>.6;this.tick=now;
  if(reset){this.identity=key;this.cursor=0;this.pending=null;this.last=-Infinity;}
  if(!key)return {reset,cue:null};
  if(this.pending&&now-this.pending.at>.25)this.pending=null;
  for(const e of sample.deliveredEvents||[]){
   if(!Number.isInteger(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   // Baseline on entry/reconnect: buffered traffic never becomes a new strike.
   if(reset||!Number.isFinite(e.at)||now-e.at>.25||e.at>now+.02||!Number.isFinite(e.bytes)||e.bytes<=0||!['up','down'].includes(e.direction))continue;
   this.pending??={bytes:0,up:0,down:0,count:0,at:e.at,id:e.id,packetIds:[],sourceMs:null,sourceEndMs:null,flow:e.flow??null};
   this.pending.bytes+=e.bytes;this.pending[e.direction]+=e.bytes;this.pending.count++;this.pending.id=e.id;this.pending.at=Math.max(this.pending.at,e.at);
   if(Number.isSafeInteger(e.packetId)){if(this.pending.packetIds.length===8)this.pending.packetIds.pop();this.pending.packetIds.push(e.packetId);}
   if(Number.isFinite(e.sourceMs)){this.pending.sourceMs=this.pending.sourceMs===null?e.sourceMs:Math.min(this.pending.sourceMs,e.sourceMs);this.pending.sourceEndMs=Math.max(this.pending.sourceEndMs??0,e.sourceMs);}
   if(e.flow!==this.pending.flow)this.pending.flow=null;
  }
  if(!this.pending||now-this.last<.18)return {reset,cue:null};
  const cue=this.pending;this.pending=null;this.last=now;return {reset,cue};
 }
}
export function guitarPacketNote(cue,music={},harmony=null,distance=.5){
 if(!cue||!Number.isFinite(cue.bytes)||cue.bytes<=0)return null;
 const strength=clamp(Math.log1p(cue.bytes/48)/Math.log1p(12000/48));
 const root=((Number(music.root)||0)%12+12)%12,scale=SCALE_NOTES[music.scale]||SCALE_NOTES.minor;
 const pcs=harmony?.tones?.length?harmony.tones.map(n=>(n%12+12)%12):[0,2,4].map(i=>(root+scale[Math.min(i,scale.length-1)])%12);
 const anchor=36+root,pool=Array.from({length:25},(_,i)=>anchor-12+i).filter(n=>pcs.includes(n%12));
 const centre=pool.reduce((a,n,i)=>Math.abs(n-anchor)<Math.abs(pool[a]-anchor)?i:a,0);
 const step=(distance<.25?-1:distance>.75?1:0)+(strength>.68?1:0);
 return {note:pool[clamp(centre+step,0,pool.length-1)],strength,gain:.32+.38*strength,duration:.85+.45*strength,
  pan:cue.down>cue.up?-.12:.12,brightness:1400+1900*strength,bytes:cue.bytes,count:cue.count};
}
export function guitarPacketVisual(cue){return {part:'packet-bass',service:'unknown',trigger:'packet',phrase:`packet-bass/${cue.id}`,packetIds:cue.packetIds||[],sourceMs:cue.sourceMs??null,sourceEndMs:cue.sourceEndMs??null,flow:cue.flow??null};}
