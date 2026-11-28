// Raw names persist for one revolution in the single-phone exhibition view.
import {serviceId,SERVICE_STYLES} from './flow-lines.js';
import {labelsOverlap} from './label-spacing.js';
import {mainLabel} from './turn-layout.js';
import {endpoint,relation,validHost,contactService} from './contact-relations.js';
import {contactSettings,domainLabelRadius} from './contact-settings.js';
import {angle} from './model.js';
import {httpPreviewDetails} from './http-preview.js';
export {contactService};
export const OTHER_CONTACT_RED='#ff6577';
const clean=s=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,253):'';
const httpText=s=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')):'';
const dnsHost=s=>typeof s==='string'&&s.length<=253&&s.split('.').every(p=>/^[a-z0-9_-]{1,63}$/i.test(p))?s.toLowerCase():'';
// Keep machine identifiers in evidence, not in the exhibition's readable layer.
export function opaqueContactName(s){
 if(typeof s!=='string')return false;
 return (s.match(/[a-f0-9]{16,}/ig)||[]).some(v=>/[a-f]/i.test(v)&&/\d/.test(v))||/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.test(s);
}
export function readableContact(row){
 const text=row?.label;
 if(typeof text!=='string'||!text||opaqueContactName(text))return false;
 if(/^[tqd][0-9a-z]{9}_[0-9a-f]{12}_[0-9a-f]{12}$/i.test(text))return false;
 if(/^\s*(?:0x[0-9a-f]+|\d+)(?:\s*[,;|]\s*(?:0x[0-9a-f]+|\d+)){2,}\s*$/i.test(text))return false;
 return row.category!=='technical'||/^(?:TLS [123]\.\d|h2|h3|http\/1\.1)$/.test(text);
}
export function currentContactService(samples,time){const s=(samples||[]).findLast(s=>s.time<=time);return s&&time-s.time<=1500?serviceId(s.view?.primary):null;}

const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
export const CONTACT_FADE_OUT_MS=650,CONTACT_FADE_IN_MS=220,HTTP_LABEL_MS=7000;
export const contactVisibleAt=(row,time)=>row.category!=='http'||!Number.isFinite(time)||(time-row.httpAt>=0&&time-row.httpAt<HTTP_LABEL_MS);
export function contactExpiryDue(time,memory){
 return [...(memory?.records?.values()||[])].some(r=>r.category==='http'&&!contactVisibleAt(r,time)&&memory.boxes?.has('privacy/'+r.key));
}
export function httpLabelOpacity(time,requestAt,born=0,reduceMotion=false){
 const age=time-requestAt;if(age<0||age>=HTTP_LABEL_MS)return 0;
 return reduceMotion?1:smooth((time-born)/CONTACT_FADE_IN_MS)*(1-smooth((age-(HTTP_LABEL_MS-CONTACT_FADE_OUT_MS))/CONTACT_FADE_OUT_MS));
}
export function contactLabelOpacity(time,period,born=0,reduceMotion=false){
 if(reduceMotion)return 1;
 const phase=((time%period)+period)%period;
 return smooth((time-born)/CONTACT_FADE_IN_MS)*(1-smooth((phase-(period-CONTACT_FADE_OUT_MS))/CONTACT_FADE_OUT_MS));
}
export function contactAnimationActive(time,period,memory){
 return time%period>=period-CONTACT_FADE_OUT_MS||time-(memory?.lastPlaced??-Infinity)<=CONTACT_FADE_IN_MS||[...(memory?.records?.values()||[])].some(r=>r.category==='http'&&time-r.httpAt>=0&&(time-r.httpAt<1400||(time-r.httpAt>=HTTP_LABEL_MS-CONTACT_FADE_OUT_MS&&time-r.httpAt<HTTP_LABEL_MS)))||contactExpiryDue(time,memory);
}
// Admit only fresh observations in this revolution; never replay old DNS on reset.
export function contactLabels(groups,samples,evidence,time,period){
 const rows=new Map(),start=Math.max(0,time-10000,Math.floor(time/period)*period);
 const add=r=>{if(!readableContact(r)||!Number.isFinite(r.time)||r.time<start||r.time>time)return;const old=rows.get(r.key);const keep=old&&(old.priority>r.priority||(old.category==='http'&&r.category==='http'&&old.httpAt>r.httpAt));rows.set(r.key,{...(keep?old:r),time:Math.min(old?.time??Infinity,r.time)});};
 const hostRow=(host,t,category='contact',extra={})=>{const h=validHost(host),info=endpoint(h);return info?{...info,key:'host/'+h,label:h,host:h,time:t,category,priority:info.service?70:40,...extra}:null;};
 for(const b of groups?.bursts||[]){
  const h=validHost(b.server);if(!h)continue;
  const p=(b.packets||[]).find(p=>p[0]>=start&&p[0]<=time&&((p[10]||[]).some(n=>n[0]==='SNI'&&String(n[1]).toLowerCase()===h&&n[2]===false)||(p[17]?.name?.toLowerCase()===h&&!p[17].ambiguous)));
  if(p)add(hostRow(h,p[0]));
 }
 if(evidence?.state==='available')for(const e of evidence.events||[]){
  const label=clean(e.label),detail=clean(e.detail);
  if(e.kind==='Listed domain contacted')add(hostRow(e.host||e.label,e.t,'tracker',{priority:90}));
  else if(e.kind==='HTTP disclosure'){
   if(time-e.t>=HTTP_LABEL_MS)continue;
   const h=validHost(e.host||label);if(!h)continue;
   const details=(e.details||[]).filter(v=>typeof v==='string').map(httpText).filter(Boolean).slice(0,12);
   add({key:'host/'+h,label:h,details,preview:httpPreviewDetails(e),time:e.t,httpAt:e.t,category:'http',sensitive:e.sensitive===true,priority:120});
  }
  else if(e.kind==='Asked for'||e.kind==='DNS reply'){
   const h=dnsHost(e.host||label);
   const listedChain=e.kind==='DNS reply'&&(e.aliases||[]).some(a=>typeof a.tracker?.company==='string'&&typeof a.tracker?.role==='string');
   if(h)add(hostRow(h,e.t,listedChain?'tracker':'dns',listedChain?{aliasOnly:true,priority:90}:{})||{key:'host/'+h,label:h,time:e.t,category:'dns',priority:40});
   if(e.kind==='DNS reply')for(const alias of e.aliases||[]){
    const target=dnsHost(alias.target);if(!target)continue;
    // An alias is an answer, not proof of a separate product running behind the app.
    const listed=typeof alias.tracker?.company==='string'&&typeof alias.tracker?.role==='string';
    add({key:'host/'+target,label:target,time:e.t,category:listed?'tracker':'alias',aliasOnly:true,infrastructure:!listed,priority:listed?90:45});
   }
  }
  else if(label&&(e.kind==='Spotify device lookup'||e.kind==='Spotify device advertised to phone')){
   add({key:'spotify-device/'+label.toLowerCase(),label,time:e.t,category:'spotify-device',local:true,priority:100});
  }
  else if(e.kind==='Connection detail'&&label&&/^(TLS (offered|selected)|ALPN (offered|selected))$/.test(e.field||''))add({key:'technical/'+clean(e.field)+'/'+label,label,time:e.t,category:'technical',priority:20});
  else if(e.kind==='Device detail'&&label){
   const technical=/option pattern/i.test(e.field||detail);
   if(technical)continue;
   add({key:'local/'+label,label,time:e.t,category:technical?'technical':'local',local:true,priority:technical?25:85});
  }
 }
 return [...rows.values()];
}
export function contactInk(f,current,settings){
 const s=contactSettings(settings),r=relation(f,current);
 if(f.category==='http')return s.contactHttp;
 if(f.category==='spotify-device')return SERVICE_STYLES.spotify.gradient[0];
 if(f.category==='tracker'&&f.aliasOnly)return s.contactAnalytics;
 if(['app','related','shared'].includes(r.kind))return s.contactGrey;
 if(f.local||['local','discovery'].includes(f.category))return s.contactLocal;
 // An embedded analytics request is not necessarily another background app.
 if(f.category==='tracker')return s.contactAnalytics;
 return f.service&&current&&f.service!==current?s.contactRed:s.contactGrey;
}
export class ContactMemory{
 constructor(){this.reset();}
 reset(epoch=null){this.epoch=epoch;this.records=new Map();this.pins=[];this.boxes=new Map();this.time=-Infinity;this.limited=false;this.geometry=null;this.turn=null;this.period=null;this.lastPlaced=-Infinity;}
 update(groups,samples,evidence,time,period,{epoch='preview',analytics=true,local=true,...settings}={}){
  const turn=Math.floor(time/period);
  if(this.epoch!==epoch||time<this.time||this.turn!==turn||this.period!==period)this.reset(epoch);
  this.turn=turn;this.period=period;this.time=time;this.current=currentContactService(samples,time);const s=contactSettings(settings);
  // Discard old pinned identifiers as well as rejecting new incoming ones.
  for(const [key,row]of this.records)if(!readableContact(row)){this.records.delete(key);this.boxes.delete('privacy/'+key);}
  this.pins=this.pins.filter(key=>this.records.has(key));
  for(const row of contactLabels(groups,samples,evidence,time,period)){
   const old=this.records.get(row.key);
   if(old){old.last=Math.max(old.last,row.time);if(!this.boxes.has('privacy/'+row.key))old.phase=angle(row.time,period);if(row.priority>old.priority)Object.assign(old,{category:row.category,priority:row.priority,service:row.service,family:row.family,infrastructure:row.infrastructure,local:row.local,aliasOnly:row.aliasOnly,details:row.details,preview:row.preview,sensitive:row.sensitive});if(row.category==='http'&&row.httpAt>=(old.httpAt??-Infinity)){old.httpAt=row.httpAt;old.details=row.details;old.preview=row.preview;old.sensitive=row.sensitive;}}
   else if(this.records.size<1024)this.records.set(row.key,{...row,first:row.time,last:row.time,phase:angle(row.time,period)});
   else this.limited=true;
  }
  for(const [key,row]of this.records)if(!contactVisibleAt(row,time))this.boxes.delete('privacy/'+key);
  const enabled=f=>contactVisibleAt(f,time)&&(s.showHttpDisclosures||f.category!=='http')&&(analytics||f.category!=='tracker')&&(local||!f.local&&!['local','discovery'].includes(f.category))&&(s.showConnectionDetails&&s.contactTechnicalLimit>0||f.category!=='technical');
  // No replacement once admitted. Controls can deliberately hide or reveal names.
  const admitted=new Set(this.pins),candidates=[...this.records.values()].filter(f=>enabled(f)&&!admitted.has(f.key)).sort((a,b)=>b.priority-a.priority||a.first-b.first||a.key.localeCompare(b.key));
  let technical=0;
  const retained=this.pins.map(k=>this.records.get(k)).filter(f=>enabled(f)&&(f.category!=='technical'||++technical<=s.contactTechnicalLimit)).slice(0,s.contactLimit);
  // Only successfully placed names consume the ceiling. A collision must not
  // prevent later observations elsewhere on the sweep from being displayed.
  const pending=retained.length<s.contactLimit?candidates:candidates.filter(f=>f.category==='http'&&time-f.httpAt>=0&&time-f.httpAt<1400);
  return (s.contactLimit?[...retained,...pending]:[]).map(f=>({...f,key:'privacy/'+f.key,ink:contactInk(f,this.current,s),persistent:true}));
 }
}

// Fit long names without removing their prefix/suffix or adding prose.
function linesFor(ctx,text,maxWidth,maxLines=Infinity){
 const lines=[];let line='';
 for(const char of text){if(line&&ctx.measureText(line+char).width>maxWidth){lines.push(line);line='';if(lines.length>=maxLines)return [...lines,'… Full values in HTTP details'];}line+=char;}
 if(line)lines.push(line);return lines;
}
export function placeContactLabels(ctx,rows,layout,range,memory,settings={}){
 const s=contactSettings(settings),store=memory||(layout.rawContactMemory??={boxes:new Map()}),radius=domainLabelRadius(range),stamp=[s.contactFontSize,s.contactGap,radius,s.httpDetailLimit].join('/');
 for(const row of rows)if(!readableContact(row))store.boxes.delete(row.key);
 rows=rows.filter(row=>{if(!contactVisibleAt(row,settings.time??memory?.time)){store.boxes.delete(row.key);return false;}return readableContact(row);});
 if(store.geometry!==stamp){store.boxes.clear();store.geometry=stamp;for(const [k,b]of layout.labels)if(b.group==='privacy')layout.labels.delete(k);}
 const wanted=new Set(rows.map(r=>r.key));for(const [k,b]of layout.labels)if(b.group==='privacy'&&!wanted.has(k))layout.labels.delete(k);
 ctx.font=`400 ${s.contactFontSize}px system-ui, sans-serif`;let shown=0,technical=0;
 for(const [k,b]of layout.labels)if(b.group==='privacy')layout.labels.delete(k);
 for(const row of rows){
  if(shown>=s.contactLimit)break;
  if(row.category==='technical'&&(!s.showConnectionDetails||technical>=s.contactTechnicalLimit))continue;
  let box=store.boxes.get(row.key);
  const previous=box;
  const signature=row.category==='http'?JSON.stringify([row.preview||row.details,row.sensitive]):null;
  if(row.category==='http'&&box&&box.httpSignature!==signature)box=null;
  if(!box){
   let lines=[];
   if(row.category==='http'){
    lines=[...linesFor(ctx,row.label,330),'HTTP · unencrypted'];
    const selected=(row.preview||row.details||[]).slice(0,s.httpDetailLimit);
    // Reserve room for each selected field: one long URL/token cannot consume
    // the label and push every other captured value into the detailed view.
    const perField=Math.max(1,Math.min(2,Math.floor((18-lines.length)/Math.max(1,selected.length))));
    let continued=false;
    for(const text of selected){
     const wrapped=linesFor(ctx,text,330,perField);
     if(wrapped.length>perField){continued=true;wrapped.length=perField;wrapped[perField-1]+='…';}
     lines.push(...wrapped);
    }
    if(continued)lines.push('… Full values in HTTP details');
   }else lines=linesFor(ctx,row.label,330);
   const width=Math.max(...lines.map(t=>ctx.measureText(t).width))+6,height=lines.length*(s.contactFontSize+3)+2;
   // The first observed decoder time determines the same angle as the sweep.
   // Do not move a name to an empty sector or a different radius to fit it.
   const phase=Number.isFinite(row.phase)?row.phase:angle(row.first??row.time,settings.period||60000);
   const anchor={x:450+Math.cos(phase)*radius,y:450+Math.sin(phase)*radius};
   const candidate={x:Math.max(4,Math.min(896-width,anchor.x-width/2)),y:row.category==='http'?Math.max(4,Math.min(896-height,anchor.y-height/2)):anchor.y-height/2,width,height,lines,phase,anchor,owner:row.key,group:'privacy',persistent:true,httpSignature:signature,born:previous?.born??(Number.isFinite(store.time)?store.time:(settings.time??row.time))};
   const fits=candidate.y>=4&&candidate.y+height<=896&&![...store.boxes.values()].some(b=>b!==previous&&labelsOverlap(candidate,b,s.contactGap));
   if(!fits&&previous&&row.category==='http'){store.boxes.delete(row.key);continue;}
   if(!fits&&!previous)continue;
   box=fits?candidate:previous;store.boxes.set(row.key,box);store.lastPlaced=box.born;
   if(store.pins&&store.records?.has(row.key.slice(8))&&!store.pins.includes(row.key.slice(8)))store.pins.push(row.key.slice(8));
  }
  if([...layout.labels.values()].some(b=>mainLabel(b.group)&&labelsOverlap(box,b,3)))continue;
  for(const [k,b]of layout.labels)if(b.group!=='privacy'&&!mainLabel(b.group)&&labelsOverlap(box,b,3))layout.labels.delete(k);
  layout.labels.set(row.key,box);shown++;if(row.category==='technical')technical++;
 }
}
export function drawContactLabels(ctx,rows,layout,radians,range,{memory,...settings}={}){
 const s=contactSettings(settings),now=settings.time??memory?.time;placeContactLabels(ctx,rows,layout,range,memory,{...s,time:now});
 rows=rows.filter(row=>readableContact(row)&&contactVisibleAt(row,now));
 // Capture-time angle at the moving sweep's outer tip; never imply another app.
 // A bounded pulse needs no new animation loop and is suppressed in saved stills.
 if(!settings.reduceMotion)for(const row of rows.filter(r=>r.category==='http')){
  const now=settings.time??memory?.time??row.time,age=now-(row.httpAt??row.time);
  if(age<0||age>=1400)continue;
  const phase=angle(row.httpAt??row.time,settings.period??60000),radius=domainLabelRadius(range)-37;
  ctx.save();ctx.globalAlpha=(1-age/1400)*.95;ctx.strokeStyle=s.contactHttp;ctx.fillStyle=s.contactHttp;
  const x=450+Math.cos(phase)*radius,y=450+Math.sin(phase)*radius;
  ctx.beginPath();ctx.arc(x,y,3+(row.sensitive?2:0),0,Math.PI*2);ctx.fill();
  ctx.lineWidth=row.sensitive?2.5:1.5;ctx.beginPath();ctx.arc(x,y,5+age/100,0,Math.PI*2);ctx.stroke();ctx.restore();
 }
 for(const row of rows){
  const b=layout.labels.get(row.key);if(!b)continue;
  ctx.save();ctx.globalAlpha=s.contactOpacity*(row.category==='http'?httpLabelOpacity(now??row.time,row.httpAt,b.born,settings.reduceMotion):contactLabelOpacity(now??row.time,settings.period??memory?.period??60000,b.born,settings.reduceMotion));ctx.beginSceneLabel?.(b);ctx.fillStyle='#06090f';ctx.fillRect(b.x,b.y,b.width,b.height);
  ctx.fillStyle=row.ink||s.contactGrey;ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`400 ${s.contactFontSize}px system-ui, sans-serif`;
  (b.lines||[row.label]).forEach((line,i)=>ctx.fillText(line,b.x+b.width/2,b.y+1+(i+.5)*(s.contactFontSize+3)));
  ctx.endSceneLabel?.();ctx.restore();
 }
 return []; // Text is part of the artwork; no click target or inspect panel.
}
