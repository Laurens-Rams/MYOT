// Display recorded decisions, never run a second detector in the renderer.
export const evidenceBytes=n=>Number.isFinite(n)?(n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KiB`:`${(n/1048576).toFixed(2)} MiB`):null;
const arrow=(n,d)=>Number.isFinite(n)?`${d} ${evidenceBytes(n)}`:'';
export function eventEvidence(event){
 const e=event.evidence;
 if(e)return structuredClone(e);
 // Older receivers still expose these measurements. No missing replies,
 // domains or rule results are fabricated from a cue's title.
 const sizes=Number.isFinite(event.bytes)?[event.bytes]:null;
 return {unit:sizes?'encrypted record':'exchange total',sizes,
  outgoing_bytes:event.exchange_bytes??event.outgoing_bytes??event.upload_bytes,
  incoming_bytes:event.incoming_bytes,rule:event.rule_revision??null};
}
export function stateEvidence(service,kind,data,light){
 if(light.event?.evidence)return structuredClone(light.event.evidence);
 if(kind==='feed'&&data.instagram_feed?.evidence)return structuredClone(data.instagram_feed.evidence);
 if(data.maps_activity?.evidence?.[kind])return structuredClone(data.maps_activity.evidence[kind]);
 if(kind==='maps_voice')return {rule:data.maps_activity.voice_revision,unit:'upload total',
  domain:'vs.google.com',outgoing_bytes:data.maps_activity.voice_up_bytes_1s,relationship:'Maps activity followed by voice-service upload'};
 if(kind==='maps_loading'||kind==='spotify_loading'){
  const v=kind==='maps_loading'?data.maps_activity:data.spotify_actions;
  return {rule:v?.policy??v?.revision,unit:'received in 1 s',incoming_bytes:v?.down_bytes_1s};
 }
 if(kind==='downloads'){
  const bins=(data.bins||[]).slice(-4),i=1;
  if(bins.length===4&&bins.every(b=>Number.isFinite(b.bytes?.[service]?.[i])))
   return {unit:'received in 1 s',incoming_bytes:bins.reduce((s,b)=>s+b.bytes[service][i],0)};
 }
 const meta=data.meta_call_evidence;
 if(['call','audio','video'].includes(kind)&&service==='instagram'&&meta?.call)
  return {unit:'media rate',relationship:meta.setup?'Call setup + associated media':meta.media_link==='concurrent_ice'?'Call-associated media · app inferred':'Associated call connection',
   up_kbps:meta[kind+'_mbps']*1000,down_kbps:meta[kind+'_in_mbps']*1000};
 if(['call','audio','video'].includes(kind)&&service==='whatsapp'){
  const bin=data.bins?.at(-1),m=bin?.[kind];
  const protocols=(data.protocol_evidence?.recent||[]).filter(e=>e.hint==='call_related'&&String(e.protocol).endsWith('WhatsAppCall'));
  return {unit:'media rate',relationship:protocols.length?'WhatsAppCall protocol evidence':m?.valid?'Call-associated traffic':null,
    up_kbps:m?.valid?m.mbps*1000:null};
 }
 return light.event?eventEvidence(light.event):null;
}
const cleanHost=s=>typeof s==='string'&&s.length<=254&&/^[a-z0-9._-]+$/i.test(s)?s:null;
export function evidenceDescription(action,packets=[]){
 const a=(action.members||[action]).at(-1),e=a.evidence||{},sizes=e.sizes||[];
 const facts=[],compact=[];
 if(sizes.length){
  const voice=a.kind?.startsWith('voice_note');
  facts.push(sizes.map((n,i)=>arrow(n,voice||i===0?'↑':'↓')).filter(Boolean).join(' → ')+` · ${e.unit||'bytes'}`);
  compact.push(sizes.map((n,i)=>arrow(n,voice||i===0?'↑':'↓')).filter(Boolean).join(' → ')+` · ${e.unit==='encrypted record'?'encrypted record':e.unit==='packet payload'?'payload':'group'}`);
 }
 if(e.pairs?.length){
  facts.push(e.pairs.map(([u,d])=>`${arrow(u,'↑')} / ${arrow(d,'↓')}`).join(' · '));
  const range=i=>{const ns=e.pairs.map(p=>p[i]),lo=Math.min(...ns),hi=Math.max(...ns);return lo===hi?evidenceBytes(lo):hi<1024?`${lo}–${hi} B`:`${evidenceBytes(lo)}–${evidenceBytes(hi)}`;};
  compact.push(`${e.pairs.length}× ↑ ${range(0)} / ↓ ${range(1)}`);
 }
 if(Number.isFinite(e.outgoing_bytes)||Number.isFinite(e.incoming_bytes)){
  const row=[arrow(e.outgoing_bytes,'↑'),arrow(e.incoming_bytes,'↓')].filter(Boolean).join('  ');
  facts.push(row+` · ${e.unit||'exchange total'}`);compact.push(row+` · ${e.unit==='received in 1 s'?'per second':'total'}`);
 }
 if(Number.isFinite(e.up_kbps)&&e.up_kbps>0||Number.isFinite(e.down_kbps)&&e.down_kbps>0)
  facts.push([e.up_kbps>0?`↑ ${Math.round(e.up_kbps)} kb/s`:'',e.down_kbps>0?`↓ ${Math.round(e.down_kbps)} kb/s`:''].filter(Boolean).join('  '));
 for(const c of e.connections||[]){
  facts.push([cleanHost(c.domain),arrow(c.outgoing_bytes,'↑'),arrow(c.incoming_bytes,'↓')].filter(Boolean).join(' · '));
  compact.push([c.incoming_bytes>c.outgoing_bytes||!Number.isFinite(c.outgoing_bytes)?arrow(c.incoming_bytes,'↓'):arrow(c.outgoing_bytes,'↑'),cleanHost(c.domain)].filter(Boolean).join(' · '));
 }
 let relationship=e.relationship;
 if(a.kind==='typing_pulse'&&e.rule&&sizes.length)relationship='No 47 B background reply';
 if(['text_send','send_candidate'].includes(a.kind)&&sizes.length===3)relationship='Same connection · two smaller replies';
 if(a.kind==='photo_like_send')relationship='Media upload + larger chat send pattern';
 if(a.kind==='photo_like_send'&&Number.isFinite(a.rawEvidence?.upload_bytes)){
  const upload=`${arrow(a.rawEvidence.upload_bytes,'↑')} · media upload`;
  facts.push(upload);compact.push(upload);
  if(cleanHost(a.rawEvidence.upload_domain))facts.push(a.rawEvidence.upload_domain);
 }
 const hosts=[...new Set([e.domain,...packets.flatMap(p=>{
  const proof=p[17],identity=p[18]||proof;
  return (!a.packetIds?.length||a.packetIds.includes(p[1]))&&(!identity?.ambiguous)&&identity?.basis!=='Conflicting service evidence'&&
    proof&&!proof.ambiguous&&proof.service===a.service?[proof.name]:[];
 })].map(cleanHost).filter(Boolean))];
 if(hosts.length){facts.push(hosts.join(' + '));if(!e.connections?.length)compact.push(hosts.join(' + '));}
 else if(e.association==='observed_wa_introduction')compact.push('Recognised WhatsApp connection');
 if(!compact.length)compact.push(...facts);
 const short={
  'Request followed by characteristic replies':'Same connection · characteristic replies',
  'Content download + separate Instagram exchange':'Download + separate Instagram exchange',
  'Exchange repeats the established typing pattern':'Repeats the established typing pattern',
  'Maps activity followed by voice-service upload':'Maps traffic → voice-service upload',
  'Request followed by image/content download':'Request → image/content download',
  'Small outgoing record · no 47 B background reply':'No 47 B background reply'
 };
 if(a.interruptionReason)relationship=`Voice cue ended · ${a.interruptionReason}`;
 const stop={'Another app became current':'Ended · another app selected','Another outgoing app action':'Ended · outgoing action in another app','Another WhatsApp action':'Ended · another WhatsApp action','Call activity':'Ended · call traffic'};
 const caption=[...compact.slice(0,2),stop[a.interruptionReason]||short[relationship]||relationship].filter(Boolean);
 const lines=[...facts,relationship].filter(Boolean);
 return {facts,relationship,lines,caption,rule:e.rule||null,unit:e.unit||null,
  exact:!!a.packetIds?.length,raw:e,repeat:action.members?.length??1};
}
export function explainActions(actions,groups,enabled,presentation=null){
 // Cue plates contain their title only. Keep full evidence on the source
 // object for inspection; size annotations are placed on traffic marks.
 return actions.filter(a=>!a.evidenceOnly).map(action=>({...action,evidenceLines:[],evidenceOffset:0}));
}
// Shift only the caption along the lane's tangent. Packet/time positions and
// the detector evidence stay fixed; leaders still terminate at those packets.
export function evidenceLabelPoint(action,p){
 const offset=action.evidenceLines?.length?action.evidenceOffset||0:0,r=Math.max(1,Math.hypot(p.x-450,p.y-450));
 return {x:p.x-(p.y-450)/r*offset,y:p.y+(p.x-450)/r*offset};
}
export function cueMetrics(ctx,text,action,padding=4){
 return baseMetrics(ctx,text,padding);
}
import {labelMetrics as baseMetrics} from './label-plate.js';
