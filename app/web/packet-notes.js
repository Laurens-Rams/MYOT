import {SCALE_NOTES} from './piano-scales.js';
import {clean,packetMonitor} from './packet-note-settings.js';
const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
export function sizeStrength(bytes,reference,p){const x=p.scaling==='linear'?bytes/reference:Math.log1p(bytes/64)/Math.log1p(reference/64);return clamp(x)**p.curve;}
export function noteFor(bytes,direction,p,position=.5,anchor=null){
 const scale=SCALE_NOTES[p.scale],pool=Array.from({length:p.voice_max-p.voice_min+1},(_,i)=>p.voice_min+i).filter(n=>scale.includes(((n-p.root)%12+12)%12));
 const map=p[direction+'_map'],s=sizeStrength(bytes,p['reference_'+direction],p);
 const target=anchor??(p.base+(p.anchor==='fixed'?0:clamp(position)*p.distance_span));
 // Reserve space for the complete editable interval palette, including negative offsets.
 const lo=Math.max(0,-Math.min(...p.up_map,...p.down_map)),hi=pool.length-1-Math.max(0,...p.up_map,...p.down_map);
 let index=pool.reduce((best,n,i)=>Math.abs(n-target)<Math.abs(pool[best]-target)?i:best,0);index=hi>=lo?clamp(index,lo,hi):index;
 const band=Math.min(map.length-1,Math.floor(s*map.length));
 return {note:pool[clamp(index+map[band],0,pool.length-1)],anchor:pool[index],band,strength:s,offset:map[band]};
}
// Shared deterministic musical view. It does not detect an app/action or create a melody clock.
export class PacketNotes {
 constructor(id,track=1,now=0){this.id=id;this.track=track;this.reset(now);}
 reset(now=0){this.started=now;this.cursor=0;this.groups=new Map();this.queue=[];this.last=-Infinity;this.repeats=new Map();this.lastSource=-Infinity;this.anchor=null;this.history=[];this.count={packets:0,groups:0,notes:0,limited:0,late:0,repeated:0};this.identity=null;}
 take(sample,now,settings,position=.5,resolvePitch=noteFor){
  const p=clean(this.id,settings),key=JSON.stringify(p);
  if(this.key!==undefined&&key!==this.key){this.reset(now);}this.key=key;
  if(!p.enabled||!sample?.identity||sample.fresh===false||sample.signalHeld||sample.signalExpired){this.reset(now);this.publish('Waiting for fresh traffic');return [];}
  if(this.identity!==null&&this.identity!==sample.identity)this.reset(now);
  this.identity=sample.identity;
  const raw=sample.rawEvents??(sample.events||[]).flatMap(e=>['up','down'].filter(d=>e[d]>0).map((d,i)=>({id:e.id*2+i,at:e.capturedAt??e.at,direction:d,bytes:e[d],sourceId:e.id,clock:'grouped simulation'})));
  const width=p.group_ms/1000,buffer=Math.max(p.buffer_ms/1000,width+.15),through=sample.through??now;
  let first=0,last=raw.length;while(first<last){const mid=(first+last)>>1;if(raw[mid].id<=this.cursor)first=mid+1;else last=mid;}
  for(let index=first;index<raw.length;index++){const e=raw[index];
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.8||!['up','down'].includes(e.direction)||!Number.isFinite(e.bytes)||e.bytes<=0)continue;
   this.count.packets++;if(p.direction!=='both'&&p.direction!==e.direction)continue;
   // Group on the source clock; host batching cannot split a bucket.
   const source=Number.isFinite(e.sourceTime)?e.sourceTime:e.at;
   const bucket=width?Math.floor((source+1e-9)/width):e.id;
   const groupKey=`${e.direction}|${e.flow??'phone'}|${bucket}`;
   let g=this.groups.get(groupKey);
   if(!g){g={id:e.id,sourceIds:[],at:e.at,end:width?e.at+((bucket+1)*width-source):e.at,direction:e.direction,bytes:0,largest:0,count:0,clock:e.clock||'decoder availability',flow:e.flow??null};this.groups.set(groupKey,g);}
   g.sourceIds.push(e.sourceId??e.id);g.bytes+=e.bytes;g.largest=Math.max(g.largest,e.bytes);g.count++;
  }
  // Keep source buckets open through the playback buffer so a later delivery
  // can still contribute to the same musical group.
  const closed=[...this.groups.entries()].filter(([,g])=>g.end<=through+1e-8&&g.at+buffer<=now+.005).sort((a,b)=>a[1].at-b[1].at||a[1].id-b[1].id);
  for(const [k,g] of closed){this.groups.delete(k);this.count.groups++;
   const bytes=p.size_metric==='mean'?g.bytes/g.count:p.size_metric==='largest'?g.largest:g.bytes;
   if(bytes<p.minimum)continue;
   if(p.anchor==='phrase'&&(this.anchor===null||g.at-this.lastSource>p.phrase_gap))this.anchor=noteFor(bytes,g.direction,p,position).anchor;
   this.lastSource=g.at;
   const pitch=resolvePitch(bytes,g.direction,p,position,p.anchor==='phrase'?this.anchor:null);
   const h={...g,...pitch,mappedBytes:bytes,at:g.at+buffer,sourceAt:g.at,velocity:clamp(p.velocity*(1-p.dynamics+p.dynamics*pitch.strength)*p[g.direction+'_gain'],0,1),duration:clamp(p.gate*p[g.direction+'_length']*(1+p.length_size*pitch.strength),.04,.6),release:p.release};
   this.queue.push(h);
  }
  const ready=[];this.queue.sort((a,b)=>a.at-b.at||a.id-b.id);
  this.queue=this.queue.filter(h=>{
   if(h.at>now+.005)return true;
   let outcome='note';
   if(now-h.at>.12){outcome='late';this.count.late++;}
   else if(h.at-this.last<1/p.max_hz-1e-8){outcome='rate limited';this.count.limited++;}
   else if(p.repeat_ms>0&&h.at-(this.repeats.get(`${h.direction}:${h.note}`)??-Infinity)<p.repeat_ms/1000-1e-8){outcome='repeat spaced';this.count.repeated++;}
   else if(h.velocity===0)outcome='muted direction';
   else {this.last=h.at;this.repeats.set(`${h.direction}:${h.note}`,h.at);this.count.notes++;ready.push(h);}
   this.history.push({...h,outcome});return false;
  });
  this.history=this.history.slice(-48);this.publish(sample.simulation?'Simulated packet groups':'Phone-wide unique payload');return ready;
 }
 publish(state){packetMonitor.set(`${this.id}:${this.track}`,{state,count:{...this.count},history:this.history.slice(-12)});}
}
