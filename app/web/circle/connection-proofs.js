import {namedService} from './flow-lines.js';
import {CIRCLE_HISTORY_MS} from './circle-time.js';

const bases={tcp:'tcp_new_sequence_bytes',udp:'quic_matched_datagram_payload'};
const checks={tcp:'tcp_sequence',udp:'quic_v1_connection_id'};
const finite=n=>Number.isFinite(n)&&n>=0;
const bounded=(map,limit)=>{while(map.size>limit)map.delete(map.keys().next().value);};

// Connection metadata supplies a name; only an exact validated payload proof
// can attach it to a packet. A tuple, selected app or byte total is insufficient.
// This is display provenance, never a new action or a paired-recipient claim.
export class ConnectionProofs {
  constructor(){this.clear();}
  clear(){this.cursor=0;this.contacts=new Map();this.payloads=new Map();this.ends=new Map();this.behind=false;}
  contact(c){
    if(!c||typeof c.connection_id!=='string'||!c.connection_id||typeof c.flow!=='string'||
       c.verification!==checks[c.protocol]||!checks[c.protocol]||c.name_source!=='SNI'||c.outer!==false||
       c.valid!==true||typeof c.hostname!=='string'||!c.hostname||c.hostname.length>253||
       !Number.isSafeInteger(c.handshake_packet)||!finite(c.handshake_ms))return;
    const old=this.contacts.get(c.connection_id);
    if(old===null)return;
    if(old&&['flow','protocol','hostname','handshake_packet','handshake_ms'].some(k=>old[k]!==c[k])){
      this.contacts.set(c.connection_id,null);return;
    }
    this.contacts.set(c.connection_id,{...c});
    return old===undefined;
  }
  update(data,now){
    this.behind=false;
    if(data?.schema!=='connection-evidence-v1'||!finite(data.checked_ms)||data.checked_ms>now+.001||
       !Number.isSafeInteger(data.latest_cursor)||data.latest_cursor<this.cursor)return;
    // A missed evidence page must not lend pending proofs to a new name table.
    if(data.dropped){this.contacts.clear();this.payloads.clear();this.ends.clear();}
    const addedContacts=new Set(),changedPackets=new Set();
    const addContact=c=>{if(this.contact(c))addedContacts.add(c.connection_id);};
    for(const c of data.active||[])addContact(c);
    for(const [cursor,p] of data.updates||[]){
      if(!Number.isSafeInteger(cursor)||cursor<=this.cursor||cursor>data.latest_cursor)continue;
      this.cursor=cursor;
      if(p.kind==='connection')addContact(p);
      else if(p.kind==='invalidated'&&finite(p.time_ms))
        this.ends.set(p.connection_id,Math.min(this.ends.get(p.connection_id)??Infinity,p.time_ms));
      else if(p.kind==='payload'&&Number.isSafeInteger(p.packet)&&finite(p.time_ms)&&finite(p.validated_ms)&&
              p.validated_ms>=p.time_ms&&p.validated_ms<=data.checked_ms+.001&&
              Number.isSafeInteger(p.accepted_bytes)&&p.accepted_bytes>0&&['up','down'].includes(p.direction)){
        changedPackets.add(p.packet);
        const old=this.payloads.get(p.packet);
        // Conflicting records are withheld instead of choosing a service.
        this.payloads.set(p.packet,old===null||old&&['connection_id','time_ms','direction','basis','accepted_bytes'].some(k=>old[k]!==p[k])?null:{...p});
      }
    }
    // An empty page may still advance past already expired server history.
    if(!data.updates?.length)this.cursor=data.latest_cursor;
    this.behind=this.cursor<data.latest_cursor;
    for(const [id,p] of this.payloads){
      if(p&&p.time_ms<now-CIRCLE_HISTORY_MS)this.payloads.delete(id);
      else if(p&&addedContacts.has(p.connection_id))changedPackets.add(id);
    }
    bounded(this.payloads,30000);bounded(this.contacts,4096);bounded(this.ends,4096);
    return changedPackets;
  }
  apply(e){
    if(e[17]?.validated)return e;
    const p=this.payloads.get(e[1]),c=p&&this.contacts.get(p.connection_id);
    if(!c||e[15]!=='packet'||e[2]!==c.flow||e[4]!==c.protocol||e[3]!==p.direction||
       Math.abs(e[0]-p.time_ms)>.001||p.time_ms<c.handshake_ms||e[1]<c.handshake_packet||
       p.time_ms>(this.ends.get(p.connection_id)??Infinity)||p.basis!==bases[c.protocol]||
       !Number.isFinite(e[6])||p.accepted_bytes>e[6]||e[17]?.ambiguous)return e;
    const service=namedService(c.hostname),prior=e[17];
    if(!service||prior?.service&&prior.service!==service)return e;
    const row=[...e];
    row[17]=Object.freeze({service,ambiguous:false,name:c.hostname,packet:c.handshake_packet,
      at:c.handshake_ms,transport:c.protocol,connectionId:c.connection_id,validated:true,
      basis:c.protocol==='udp'?'Validated QUIC connection payload':'Validated TCP connection payload',
      acceptedBytes:p.accepted_bytes,validatedAt:p.validated_ms});
    return row;
  }
}
