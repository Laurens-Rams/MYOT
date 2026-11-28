import {endpoint,validHost,within} from './contact-relations.js';
import {dialFont} from './turn-layout.js';
import {labelMetrics,drawLabelPlate} from './label-plate.js';
import {angle} from './model.js';

// Names verified in the scrolling trial. Other public website domains work too.
const titles=new Map([['uxdesign.cc','UX Collective'],['gomovello.com','Movello'],['cal.com','Cal.com']]);
const providers=['linkedin.com','licdn.com','digicert.com','akadns.net','akamaidns.net','lnkdns.net','lnkd.in','cloudflare.net','apple-dns.net','ns1p.net','singular.net','xlgmedia.com','framer.com','framerstatic.com','framerusercontent.com','jsdelivr.net','geojs.io','doubleclick.net','googletagmanager.com','google-analytics.com','branch.io'];
export function siteFromHost(value){
  const host=validHost(value?.replace?.(/\.$/,''));if(!host)return null;
  const domain=host.replace(/^www\./,'');
  const known=titles.get(domain);
  if(known)return {domain,title:known};
  const parts=domain.replace(/^(?:news|blog|stories|journal|press)\./,'').split('.');
  // A public-facing site or www alias is a better display candidate than an
  // arbitrary API, analytics or tenant subdomain. Keep its exact domain below.
  const countryDomain=parts.length===3&&/^(co|com|org|net|ac|gov)$/.test(parts[1])&&parts[2].length===2;
  if(parts.length!==2&&!countryDomain||!/^[a-z]{2,}$/.test(parts.at(-1))||
    /^(local|localhost|lan|arpa|internal|home|test|invalid|onion)$/.test(parts.at(-1))||
    /^xn--|[a-f0-9]{16}/.test(parts[0])||providers.some(d=>within(domain,d)))return null;
  const info=endpoint(parts.join('.'));
  if(info?.service||info?.infrastructure||info?.family)return null;
  return {domain,title:parts[0].split('-').map(w=>w.charAt(0).toUpperCase()+w.slice(1)).join(' ')};
}

// The feed can use an existing connection for an entire scrolling session.
function linkedInHost(host){
  return within(host,'linkedin.com')||within(host,'licdn.com');
}

function readableUrl(value){
  if(typeof value!=='string'||!/^https?:\/\//i.test(value))return null;
  try{
    const url=new URL(value);
    return validHost(url.hostname)&&!url.username&&!url.password?url:null;
  }catch{return null;}
}

function publicLink(url){
  if(!url)return null;
  const domain=url.hostname;
  const own=within(domain,'linkedin.com');
  const site=siteFromHost(domain);
  if(!own&&!site)return null;
  const path=url.pathname.replace(/\/$/,'');
  const match=/^\/(company|pulse|articles?|stories)\/([a-z][a-z0-9]*(?:-[a-z0-9]+){0,18})$/i.exec(path);
  if(match&&match[2].length<=110&&(own?['pulse','company'].includes(match[1]):match[1]!=='company'&&match[1]!=='pulse'&&match[2].includes('-'))){
    const words=match[2].replace(/-/g,' ');
    return {domain,title:words[0].toUpperCase()+words.slice(1),role:match[1]==='company'?'Company link':'Article link',key:domain.replace(/^www\./,'')+path};
  }
  return site;
}

export class LinkedInSites{
  constructor(){this.reset();}
  reset(){
    this.epoch=null;this.clock=null;this.inactiveAt=-Infinity;this.lastLinkedIn=-Infinity;
    this.handshakes=new Map();this.history=[];this.lastPulse=-Infinity;this.pulse=null;
    this.context='waiting';
  }
  turn(time,period){
    const start=Math.floor(time/period)*period;
    return this.history.filter(site=>site.time>=start&&site.time<=time);
  }
  update(activity,primary,packets,period=60000,packetRows){
    this.pulse=null;
    const epoch=activity?.stream_id;
    if(!epoch||!Number.isFinite(activity.now_ms)){this.context='waiting';return [];}
    // The packet cursor advances independently of the slower activity snapshot.
    const matchingPage=packets?.epoch===epoch&&packets.state==='observing';
    const now=matchingPage&&Number.isFinite(packets.now_ms)?Math.max(activity.now_ms,packets.now_ms):activity.now_ms;
    if(epoch!==this.epoch||now<this.clock)this.reset();
    const start=Math.max(this.inactiveAt,Math.min(this.clock??now,now-3000),now-6000);
    this.epoch=epoch;this.clock=now;
    this.history=this.history.filter(site=>site.time>=now-65000);
    const fresh=new Map(),links=[];let download=-Infinity;
    const add=(time,value)=>{
      if(!Number.isFinite(time)||time<=start||time>now)return;
      const host=validHost(value);if(!host)return;
      const old=fresh.get(host);
      if(!old)fresh.set(host,{host,time,last:time});
      else{old.time=Math.min(old.time,time);old.last=Math.max(old.last,time);}
    };
    const remember=(packet,name)=>{
      if(Number.isSafeInteger(packet)&&validHost(name))this.handshakes.set(packet,name);
    };
    const namesOn=(names,time,packet)=>{
      if(!Array.isArray(names))return;
      const sni=names.filter(n=>n[0]==='SNI');
      if(sni.length&&sni.every(n=>n[2]===false&&n[1]===sni[0][1])){
        remember(packet,sni[0][1]);add(time,sni[0][1]);
      }
      for(const n of names)if(n[0]==='DNS')add(time,n[1]);
    };
    const network=activity.router_evidence;
    const listed=new Set();
    if(network?.state==='available')for(const e of network.events||[]){
      if(e.kind==='Listed domain contacted'||e.aliases?.some(a=>a.tracker))listed.add(String(e.host).toLowerCase().replace(/^www\./,''));
      if(['Asked for','DNS reply','HTTP disclosure','Listed domain contacted'].includes(e.kind))add(e.t,e.host);
      if(e.kind==='HTTP disclosure'&&e.t>start&&e.t<=now){
        const relative=typeof e.request_target==='string'&&/^\/(?!\/)/.test(e.request_target);
        const target=readableUrl(relative?'http://'+e.host+e.request_target:e.request_target);
        const referrer=readableUrl(e.headers?.Referer);
        const urls=[target,referrer];
        if(target&&within(target.hostname,'linkedin.com')&&within(validHost(e.host),'linkedin.com')){
          for(const param of ['url','dest','destination','redirect_url'])urls.push(readableUrl(target.searchParams.get(param)));
        }
        for(const url of urls){
          if(!url)continue;
          if(linkedInHost(url.hostname))add(e.t,url.hostname);
          const link=publicLink(url);
          if(link)links.push({...link,time:e.t});
        }
      }
    }
    if(activity.traffic_annotations?.state==='available')for(const row of activity.traffic_annotations.rows||[]){
      const [,time,packet,dir,,,names,,,delay]=row;
      if(dir==='up'&&Number.isFinite(delay)&&delay>=0&&delay<=1000)namesOn(names,time,packet);
    }
    if(matchingPage){
      for(const [cursor,raw] of packets.updates||[]){
        const row=packetRows?.get(cursor)??raw;
        if(row[0]<=start||row[0]>now)continue;
        if(row[3]==='up')namesOn(row[10],row[0],row[1]);
        const hint=row[17];
        if(row[3]==='down'&&row[6]>=900&&hint?.service==='linkedin'&&!hint.ambiguous&&(hint.validated||row[4]==='tcp')){
          add(row[0],hint.name);download=Math.max(download,row[0]);
        }
      }
      const proof=packets.connection_evidence;
      if(proof?.schema==='connection-evidence-v1'&&proof.available){
        for(const c of proof.active||[])if(c.valid&&c.outer===false&&c.name_source==='SNI')remember(c.handshake_packet,c.hostname);
      }
    }
    for(const c of activity.named_connections||[]){
      const host=this.handshakes.get(c.packet);
      if(host){add(c.up_ms,host);add(c.down_ms,host);}
    }
    while(this.handshakes.size>4096)this.handshakes.delete(this.handshakes.keys().next().value);
    for(const row of fresh.values())if(linkedInHost(row.host))this.lastLinkedIn=Math.max(this.lastLinkedIn,row.last);
    const competing=primary&&primary!=='LinkedIn';
    this.context=primary==='LinkedIn'?'selected':now-this.lastLinkedIn<=5000&&!competing?'network':'waiting';
    if(this.context==='waiting'){
      if(competing){this.inactiveAt=now;this.lastLinkedIn=-Infinity;}
      return [];
    }
    const eligible=site=>!listed.has(site.domain.replace(/^www\./,''));
    const candidates=links.filter(eligible);
    const linkedDomains=new Set(candidates.map(site=>site.domain.replace(/^www\./,'')));
    for(const {host,time,last} of fresh.values()){
      if(this.context==='network'&&last<this.lastLinkedIn-3000)continue;
      const site=siteFromHost(host);
      if(site&&eligible(site)&&!linkedDomains.has(site.domain))candidates.push({...site,time,last});
    }
    const added=[];
    for(const site of candidates.sort((a,b)=>a.time-b.time)){
      // Repeated observations crossing the hand-over belong to their own turn.
      const startOfTurn=Math.floor(now/period)*period;
      if(site.time<startOfTurn&&site.last>=startOfTurn)site.time=site.last;
      const turn=Math.floor(site.time/period),key=site.key??site.domain;
      if(this.history.some(e=>Math.floor(e.time/period)===turn&&e.key===key))continue;
      if(this.history.length>=256)break;
      const event={...site,key};this.history.push(event);added.push(event);
    }
    if(download>this.lastPulse+2800&&now-download<1200){
      this.lastPulse=download;this.pulse=download;
    }
    return added;
  }
}

export function drawLinkedInSites(ctx,options){
  const {linkedInTimeline=[],layout,time,period,face}=options;
  if(!layout)return [];
  const compact=options.performance?.count>1;
  const visible=linkedInTimeline.filter(site=>site.time<=time&&Math.floor(site.time/period)===Math.floor(time/period));
  const placed=[];
  const keys=new Set(visible.map(site=>['linkedin',site.key,site.time,compact,face].join('/')));
  for(const [id,box] of layout.labels)if(box.group==='linkedin'&&!keys.has(id))layout.labels.delete(id);
  for(const site of visible){
    const key=['linkedin',site.key,site.time,compact,face].join('/');
    if(drawAtContact(ctx,options,site,key,compact))placed.push(site);
  }
  return placed;
}
function drawAtContact(ctx,options,site,key,compact){
  const {layout,period}=options;
  ctx.save();ctx.font=dialFont('clean',compact?10:12);
  let title=site.title;
  while(title.length>1&&ctx.measureText(title+'…').width>(compact?100:134))title=title.slice(0,-1);
  if(title!==site.title)title+='…';
  const metrics=labelMetrics(ctx,title,3);
  const theta=angle(site.time,period),r=((options.trafficRange?.inner??170)+(options.trafficRange?.outer??405))/2;
  const candidates=[];
  for(const offset of [0,.18,-.18,.38,-.38,.64,-.64])for(const radius of [r,r-48,r+40]){
    const x=Math.max(5,Math.min(895-metrics.width,450+Math.cos(theta+offset)*radius-metrics.width/2));
    const y=450+Math.sin(theta+offset)*radius-metrics.height/2;
    if(compact&&y<450&&Math.abs(x+metrics.width/2-450)<metrics.width/2+32)continue;
    candidates.push({x,y,width:metrics.width,height:metrics.height});
  }
  const box=layout.label(key,key,'linkedin',compact?12:28,candidates);
  if(box){
    const x=450+Math.cos(theta)*r,y=450+Math.sin(theta)*r;
    ctx.strokeStyle='#579deb';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);
    ctx.lineTo(Math.max(box.x,Math.min(x,box.x+box.width)),Math.max(box.y,Math.min(y,box.y+box.height)));ctx.stroke();
    drawLabelPlate(ctx,box,title,metrics,'#def2ff','#579deb',.7);
  }
  ctx.restore();return !!box;
}
