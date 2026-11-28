import {DEFAULT,PARTS,merge,noteAt,clamp} from './dsp.js';
import {KINETIC_DEFAULTS} from './defaults.js';
import {appOpeningActive,openingWindows} from '../app-opening-policy.js';
export {KINETIC_DEFAULTS};
export const MATERIAL_NAMES={switch:'Electrical contact',rubber:'Rubber strain',motor:'Motor chatter',actuator:'Deep actuator'};
export function engineParams(values={},distance=.5){
 const p={...KINETIC_DEFAULTS,...values},q=merge(DEFAULT,{master:p.volume,echo:p.echo,echoTime:p.echo_time,pitched:p.tuned,root:p.root,scale:p.scale,distance:clamp(.5+(distance-.5)*p.distance_amount,0,1),mode:'tap'});
 for(const part of PARTS)for(const key of ['level','hard','decay','colour','bend'])if(Number.isFinite(p[part+'_'+key]))q[part][key]=p[part+'_'+key];
 return q;
}
export function kineticInputs(state,now,receivedAt,instrument='kinetic'){
 const graph=state?.graph?.graph,p=graph?.nodes?.find(n=>n.id===instrument)?.params||{};
 return (graph?.studio?.assignments||[]).flatMap((a,i)=>{
  if(a!==instrument)return [];
  const track=i+1,device=state.devices?.find(d=>d.track===i&&d.admitted&&!d.simulation),phone=state.wifi?.phones?.find(x=>x.id===device?.id),row=state.graph.tracks?.find(r=>r.track===track);
  const simulated=(state.simulations||(state.simulation?[state.simulation]:[])).some(s=>s.track===track);
  let reason='';
  if(state.output?.panic||p.enabled===false)reason='Sound is off';
  else if(device?.muted||graph.nodes.find(n=>n.id===`track-${track}`)?.params.muted)reason='Phone muted';
  else if(p.input==='test_only')reason='Test only selected';
  else if(!state.running||state.source?.mode!=='wifi'||simulated)reason='Waiting for live Wi-Fi input';
  else if(state.connection_lost||state.source?.state==='error'||now-receivedAt>750)reason='Waiting for fresh input';
  else if(!device||!phone?.associated)reason='Waiting for a joined phone';
  else if(appOpeningActive(phone.phone_activity))reason='App opening';
  const windows=openingWindows(phone?.phone_activity);
  return [{track,id:device?.id,identity:`${state.graph.session}|${device?.id}|${phone?.association_epoch??device?.wifi?.association_epoch}|${device?.wifi?.reception_resets??0}|${row?.generation}|${phone?.phone_activity?.whatsapp_guard?.epoch??''}|${phone?.phone_activity?.whatsapp_guard?.openingSequence??''}`,ready:!reason,reason,openingHistory:windows.length>0,distance:row?.fresh&&Number.isFinite(row.closeness)?clamp(row.closeness,0,1):null}];
 });
}
// Pure input model: an empty poll can never emit a strike. Grouping is leading-edge;
// data arriving during the spacing interval contributes only to the next fresh arrival.
export class KineticFeed {
 constructor(){this.session=null;this.cursor=0;this.entries=new Map();this.stats={packets:0,groups:0,joined:0,quietDiscarded:0,stale:0,invalid:0,resets:0,below:0,skipped:0};}
 clear(){this.entries.clear();}
 sync(inputs){for(const [t,e] of this.entries)if(!inputs.some(i=>i.track===t&&i.ready&&i.identity===e.identity))this.entries.delete(t);}
 accept(data,inputs,params={},receivedAt=0,{late=false}={}){
  const p={...KINETIC_DEFAULTS,...params};this.sync(inputs);
  if(!data||!Number.isFinite(data.sequence)||!Number.isFinite(data.now_ms)||!Array.isArray(data.events)){this.clear();this.stats.invalid++;return [];}
  const changed=data.session!==this.session,previous=this.cursor;
  if(!changed&&data.sequence<previous){this.clear();this.stats.resets++;return [];}
  this.session=data.session;this.cursor=data.sequence;
  if(changed||data.skipped||data.state!=='live'||late){
   this.clear();this.stats.resets++;this.stats.skipped+=Number(data.skipped)||0;
   if(data.state==='live')for(const i of inputs.filter(i=>i.ready))this.entries.set(i.track,{identity:i.identity,after:i.openingHistory?data.now_ms:-Infinity,last:-Infinity,seen:-Infinity,bytes:0,packets:0,run:0,distance:i.distance??.5});
   if(late)this.stats.stale+=data.events.length;return [];
  }
  const out=[];
  for(const input of inputs.filter(i=>i.ready)){
   let e=this.entries.get(input.track);
   if(!e){this.entries.set(input.track,{identity:input.identity,after:input.openingHistory?data.now_ms:-Infinity,last:-Infinity,seen:-Infinity,bytes:0,packets:0,run:0,distance:input.distance??.5});continue;}
   if(input.distance!==null)e.distance=input.distance;
   const rows=[];
   for(const r of data.events){
    if(!Array.isArray(r)||r[2]!==input.id||r[0]<=previous)continue;
    if(r[1]<=(e.after??-Infinity))continue;
    if(!Number.isFinite(r[0])||r[0]>data.sequence||!Number.isFinite(r[1])||!Number.isFinite(r[5])||!['up','down'].includes(r[3])||!Number.isFinite(r[4])||r[4]<=0){this.stats.invalid++;continue;}
    // BurstBuffer column 1 is packet capture time; column 5 is host receipt.
    // Router delivery can take hundreds of ms. Respond to newly received data
    // without replaying packets that have been sitting in the browser queue.
    const age=data.now_ms-r[5];if(age>180||age< -20){this.stats.stale++;continue;}rows.push(r);
   }
   if(receivedAt-e.seen>p.reset_ms&&e.bytes){this.stats.quietDiscarded+=e.packets;e.bytes=e.packets=0;e.visualSources={};}
   if(!rows.length)continue;
   if(receivedAt-e.seen>p.reset_ms){e.run=0;e.previousStrength=0;}
   e.seen=receivedAt;this.stats.packets+=rows.length;e.bytes+=rows.reduce((n,r)=>n+r[4],0);e.packets+=rows.length;
   e.visualSources??={};for(const row of rows){const prior=e.visualSources[row[3]];e.visualSources[row[3]]={first:Math.min(prior?.first??row[1],row[1]),last:Math.max(prior?.last??row[1],row[1])};}
   if(e.bytes<p.min_bytes){this.stats.below+=rows.length;continue;}
   if(receivedAt-e.last<p.spacing_ms){this.stats.joined+=rows.length;continue;}
   const strength=clamp(Math.log1p(e.bytes/64)/Math.log1p(p.reference_bytes/64),0,1),age=Math.max(0,data.now_ms-Math.max(...rows.map(r=>r[5])));
   const burst={track:input.track,identity:input.identity,bytes:e.bytes,packets:e.packets,strength,distance:e.distance,run:e.run++,gapMs:Number.isFinite(e.last)?receivedAt-e.last:90,previousStrength:e.previousStrength||0,sourceAgeMs:age,receiverAgeMs:age,captureAgeMs:Math.max(0,data.now_ms-Math.max(...rows.map(r=>r[1]))),receivedAt,sourceId:Math.max(...rows.map(r=>r[0])),sourceTime:Math.max(...rows.map(r=>r[1]))};
   burst.sources=Object.entries(e.visualSources).map(([direction,v])=>({direction,firstAgeMs:Math.max(0,data.now_ms-v.first),lastAgeMs:Math.max(0,data.now_ms-v.last)}));e.visualSources={};
   e.last=receivedAt;e.bytes=e.packets=0;e.previousStrength=strength;this.stats.groups++;out.push(burst);
  }
  return out;
 }
}
export function planBurst(b,values={}){
 const p={...KINETIC_DEFAULTS,...values},s=clamp(b.strength,0,1),q=engineParams(p,b.distance),note=noteAt(q);
 const part=s<.28?'switch':s<.5?'rubber':s<.76?'actuator':'motor';
 const velocity=(1-p.dynamics)*.82+p.dynamics*(.38+.58*s),duration=part==='actuator'?.035+.035*s:.022+.078*s;
 const events=[{time:0,type:'on',part,note,velocity,duration,variant:b.run%4,cause:'kinetic-fresh',id:'k'+b.sourceId}];
 // Runs are finite and earned by strength/continuity. Source gaps set their
 // pace; alternate gestures leave a single contact rather than a fixed loop.
 if(p.detail>.05&&(part==='motor'||b.run>0&&s>.28&&(b.run%3!==1||s>b.previousStrength+.12))){
  const gap=clamp((b.gapMs??90)/1000*.55,.032,.075),count=part==='motor'?1+Math.round(p.detail*3):Math.round(p.detail*2);
  let time=0;for(let i=0;i<count;i++){
   time+=clamp(gap*([1,.72,1.32,.85][(i+b.run)%4]),.032,.085);
   const contact=i===count-1&&b.run%3===2;
   events.push({time:Math.min(time,.25),type:'on',part:contact?'switch':part,note,velocity:velocity*p.detail*(.8-i*.12),duration:part==='actuator'?.026:.022+.018*s,variant:(b.run+i+1)%4,cause:'kinetic-run',id:'kr'+b.sourceId+'-'+i});
  }
 }
 return {part,params:q,events,strength:s,bytes:b.bytes,note};
}

// Per-phone phrase memory. A renewed low body and a finite foreground run are
// independent: a hard strike neither chokes the body nor erases its release.
export class KineticPhrase {
 constructor(){this.body=null;this.runUntil=new Map();}
 plan(b,values={},at=0){
  const p={...KINETIC_DEFAULTS,...values},plan=planBurst(b,p),commands=[];
  const fresh=plan.events[0],runs=plan.events.slice(1),until=this.runUntil.get(plan.part)??-Infinity;
  commands.push({time:0,type:'cancel-near-runs',part:plan.part,until:at+.024});
  plan.events=[fresh];
  if(until<=at){plan.events.push(...runs);if(runs.length)this.runUntil.set(plan.part,at+runs.at(-1).time);}
  if(this.body?.until<=at)this.body=null;
  if(plan.part==='actuator'){
   if(this.body&&this.body.note!==plan.note){commands.push({time:0,type:'off',id:this.body.id});this.body=null;}
   if(!this.body){
    this.body={id:'kbody-'+b.sourceId,note:plan.note,until:at};
    commands.push({time:0,type:'on',part:'actuator',note:plan.note,velocity:fresh.velocity*.56,held:true,variant:b.run%4,cause:'kinetic-body',id:this.body.id});
   }
  }
  if(this.body&&b.strength>=.5){
   // Body length is the renewable quiet tail, with a small floor for release.
   this.body.until=at+clamp(p.actuator_decay,.08,1.2);
   commands.push({time:0,type:'cancel-body-release',id:this.body.id,renewal:b.sourceId});
   commands.push({time:this.body.until-at,type:'off',id:this.body.id,renewal:b.sourceId,cause:'kinetic-body-release'});
  }
  return {...plan,commands,bodyActive:!!this.body};
 }
}
