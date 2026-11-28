import {vpnObservation} from './vpn-state.js';
import {musicPermission} from './signal-bridge.js';
import {SCALE_NOTES} from './piano-scales.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

// No model, beat alignment, action window or delayed note queue. Up/down tunnel
// payload bursts play once; protocol keepalives are excluded by the receiver.
export class VpnPiano {
 constructor(){this.slots=new Map();}
 reset(){this.slots.clear();}
 take(state,now,receivedAt,enabled){
  const hits=[],present=new Set();
  for(const row of state?.graph?.tracks||[]){
   const track=row.track,p=musicPermission(state,track,'piano');
   const phone=state.wifi?.phones?.find(phone=>phone.id===p.device?.id);
   const data=phone?.phone_activity,vpn=vpnObservation(data);
   if(!enabled||p.hard||!row.fresh||!p.device?.admitted||p.device.simulation||state.connection_lost||
      state.source?.state==='error'||!phone?.associated||!vpn||data.state==='unavailable'||
      data.reader_recovery?.state==='recovering'||now<receivedAt||now-receivedAt>.75)continue;
   present.add(track);
   const identity=`${p.key}|${phone.id}|${phone.association_epoch}|${data.stream_id}|${vpn.epoch??''}`;
   let slot=this.slots.get(track);
   if(!slot||slot.identity!==identity){slot={identity,cursor:0,last:-Infinity};this.slots.set(track,slot);}
   let bytes=0,id=0;
   for(const event of vpn.events||[]){
    if(!Number.isSafeInteger(event.id)||event.id<=slot.cursor)continue;
    slot.cursor=event.id;
    if(!Number.isFinite(event.t)||data.now_ms-event.t<0||data.now_ms-event.t+(now-receivedAt)*1000>350||
       !Number.isFinite(event.bytes)||event.bytes<=0)continue;
    bytes+=event.bytes;id=event.id;
   }
   if(!bytes||now-slot.last<.08)continue; // consume overload; never replay it later
   slot.last=now;
   const shared=state.graph.graph.studio.shared||{},root=Number.isFinite(shared.root)?shared.root:60;
   const scale=SCALE_NOTES[shared.scale]||SCALE_NOTES.minor_pentatonic;
   const strength=clamp(Math.log1p(bytes/128)/Math.log1p(65536/128),0,1);
   const position=Number.isFinite(row.closeness)?clamp(row.closeness,0,1):.5;
   const target=48+position*18+strength*12;
   const pool=Array.from({length:37},(_,i)=>i+48).filter(n=>scale.includes(((n-root)%12+12)%12));
   const note=pool.reduce((a,b)=>Math.abs(b-target)<Math.abs(a-target)?b:a);
   // Keep the melody on top; stronger bursts add scale tones underneath it.
   const voices=bytes>=16384?3:bytes>=4096?2:1,index=pool.indexOf(note);
   const notes=[...new Set(Array.from({length:voices},(_,i)=>pool[Math.max(0,index-i*2)]))];
   hits.push({track,id,at:now,reason:'Traffic',vpn:true,fixedNote:note,structuredNotes:notes,keyList:notes,
    modelOnly:false,harmonyAmount:0,velocity:.44+.42*strength,duration:.16+.18*strength,release:.30,
    polyphony:8,group:'vpn-bursts',restrike:true});
  }
  for(const track of this.slots.keys())if(!present.has(track))this.slots.delete(track);
  return hits;
 }
}
