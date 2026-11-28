import {CIRCLE_HISTORY_MS} from './circle-time.js';
// Separate cursor history; never infer a connection from an aggregate byte bin.
import {FlowNames} from './flow-lines.js';
import {ConnectionProofs} from './connection-proofs.js';
// A busy one-minute video/feed turn can exceed the former 30,000-packet cap.
// Time remains the primary retention bound, with a separate explicit safety cap.
export const PACKET_HISTORY_LIMIT=300000;
export class PacketHistory {
  constructor(){this.reset();}
  reset(){this.epoch='';this.cursor=0;this.clearRows();this.missed=0;this.trimmed=0;this.capacityCoverage=0;this.coverage=0;this.state='not_loaded';this.health={};this.names=new FlowNames();this.proofs=new ConnectionProofs();}
  clearRows(){
    this.events=new Map();this.byPacket=new Map();this.lateRows=new Map();this.firstLate=Infinity;this.tail=null;this.snapshot=null;
  }
  append(cursor,row){
    const prev=this.tail;
    if(prev&&(row[0]<prev[0]||row[0]===prev[0]&&row[1]<prev[1])){
      this.lateRows.set(cursor,row[0]);this.firstLate=Math.min(this.firstLate,row[0]);
    }else this.tail=row;
    this.snapshot=null;this.events.set(cursor,row);
    const old=this.byPacket.get(row[1]);
    if(old===undefined)this.byPacket.set(row[1],cursor);
    else if(old instanceof Set)old.add(cursor);
    else this.byPacket.set(row[1],new Set([old,cursor]));
  }
  remove(cursor,row){
    this.events.delete(cursor);this.lateRows.delete(cursor);this.snapshot=null;
    const keys=this.byPacket.get(row[1]);
    if(keys instanceof Set){keys.delete(cursor);if(keys.size)return;}
    this.byPacket.delete(row[1]);
  }
  orderedRows(){
    if(!this.snapshot){
      this.snapshot=Array.from(this.events.values());
      if(this.lateRows.size)this.snapshot.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    }
    return this.snapshot;
  }
  get evidenceCursor(){return this.proofs.cursor;}
  update(result){
    this.state=result.state;
    if(!result.epoch || !['observing','stalled'].includes(result.state))return {available:false,reset:false,behind:false};
    const reset=result.reset || result.epoch!==this.epoch;
    if(reset){this.reset();this.epoch=result.epoch;this.state=result.state;this.coverage=result.updates[0]?.[1][0]??result.now_ms;}
    if(result.cursor<this.cursor)return {available:false,reset:false,behind:false};
    if(result.dropped){this.clearRows();this.names.clear();this.proofs.clear();this.missed+=result.dropped;this.coverage=result.updates[0]?.[1][0]??result.now_ms;}
    const changed=this.proofs.update(result.connection_evidence,result.now_ms);
    const priorCursor=this.cursor;
    for(const [cursor,e] of result.updates)if(cursor>priorCursor){
      this.append(cursor,this.proofs.apply(this.names.observe(e)));
    }
    this.names.prune(result.now_ms);
    this.cursor=result.cursor;this.health=result.health||{};
    const cutoff=result.now_ms-CIRCLE_HISTORY_MS;
    for(const [cursor,e] of this.events){
      if(e[0]<cutoff)this.remove(cursor,e);
      else break;
    }
    // The insertion-order prefix covers every in-order row. A late packet
    // beyond that prefix used to force a scan of the entire minute on every poll.
    if(this.firstLate<cutoff){
      this.firstLate=Infinity;
      for(const [cursor,time] of this.lateRows){
        if(time<cutoff)this.remove(cursor,this.events.get(cursor));
        else this.firstLate=Math.min(this.firstLate,time);
      }
    }
    if(!this.events.size)this.tail=null;
    let revised=false;
    const revisit=cursor=>{
      if(cursor>priorCursor)return;
      const original=this.events.get(cursor),row=this.proofs.apply(original);
      if(row!==original){this.events.set(cursor,row);this.snapshot=null;revised=true;}
    };
    for(const id of changed||[]){
      const keys=this.byPacket.get(id);
      if(keys instanceof Set)keys.forEach(revisit);
      else if(keys!==undefined)revisit(keys);
    }
    let excess=this.events.size-PACKET_HISTORY_LIMIT;
    if(excess>0){
      this.trimmed+=excess;
      for(const [cursor,row] of this.events){this.remove(cursor,row);if(--excess===0)break;}
      this.capacityCoverage=this.coverage=this.events.values().next().value?.[0]??result.now_ms;
    }
    return {available:result.state==='observing',reset,revised,gap:!!result.dropped,behind:result.latest_cursor>this.cursor};
  }
}
