// Sample only the live display. The observer, burst window, audio and archive
// keep their complete inputs. Return original objects in original paint order.
function representatives(items,limit,priority,bucket,weight){
 if(items.length<=limit)return items;
 const chosen=new Set([items[0],items.at(-1)]);
 const bins=new Map();
 for(const item of items){
  if(priority.has(item)){chosen.add(item);continue;}
  if(chosen.has(item))continue;
  const key=bucket(item),old=bins.get(key);
  if(!old||weight(item)>weight(old))bins.set(key,item);
 }
 const leaders=[...bins.values()],slots=Math.min(leaders.length,Math.max(0,limit-chosen.size));
 for(let i=0;i<slots;i++)chosen.add(leaders[Math.floor((i+.5)*leaders.length/slots)]);
 for(let i=items.length-1;i>=0&&chosen.size<limit;i--)chosen.add(items[i]);
 return items.filter(item=>chosen.has(item));
}

export function liveTrafficMarks(bursts,links,{phones=1,period,detail,emphasis,selected}){
 const share=Math.sqrt(Math.max(1,phones)),burstLimit=Math.ceil(224/share),linkLimit=Math.ceil(80/share);
 if(bursts.length<=burstLimit&&links.length<=linkLimit)return {bursts,links};
 const visibleBursts=bursts.filter(b=>(detail?.burst(b)??1)>.001);
 const visibleLinks=links.filter(l=>(detail?.link(l)??1)>.001);
 const priority=new Set(visibleBursts.filter(b=>detail?.important(b)||(selected&&b.packets?.[0]===selected)));
 const sourceLinks=new Map(),cueLinks=new Map();
 const weight=l=>l.from.payload+l.to.payload;
 function remember(map,key,link){const old=map.get(key);if(!old||weight(link)>weight(old))map.set(key,link);}
 for(const link of visibleLinks){
  if(priority.has(link.from))remember(sourceLinks,link.from,link);
  if(priority.has(link.to))remember(sourceLinks,link.to,link);
  const cue=emphasis.get(link);
  if(cue?.action?.key)remember(cueLinks,cue.action.key,link);
 }
 const section=t=>Math.floor(t/(period/24));
 const keptLinks=representatives(visibleLinks,linkLimit,new Set([...sourceLinks.values(),...cueLinks.values()]),
  l=>section(l.entry[0])+'/'+l.to.service+'/'+l.from.direction,weight);
 for(const link of keptLinks){priority.add(link.from);priority.add(link.to);}
 const keptBursts=representatives(visibleBursts,burstLimit,priority,
  b=>section(b.start)+'/'+b.service+'/'+b.direction,b=>b.payload);
 return {bursts:keptBursts,links:keptLinks};
}

const linkId=l=>l.from.id+'/'+l.to.id;
// A turn owns its ink. Budgets admit NEW marks; they never re-elect winners
// over marks already painted. Reserve capacity across time so a busy opening
// cannot consume the rest of the circle. Reserve both endpoints atomically
// before admitting a link, keeping exchanges intact within the same GPU budget.
export class TurnTrafficMarks {
 constructor(){this.reset();}
 reset(){this.bursts=new Map();this.links=new Map();this.usedBursts=new Map();this.usedLinks=new Map();this.key=null;}
 update(bursts,links,{time,period,phones=1,detail,emphasis=new Map(),selected}={}){
  const turn=Math.floor(time/period)*period,key=turn+'/'+period;
  if(this.key!==key){this.reset();this.key=key;}
  const share=Math.sqrt(Math.max(1,phones)),burstLimit=Math.ceil(224/share),linkLimit=Math.ceil(80/share);
  const section=t=>Math.floor((t-turn)*32/period);
  const available=(used,t,limit,extra=0)=>{
   const cell=section(t);if(cell<0||cell>=32)return false;
   const cap=Math.floor((cell+1)*limit/32)-Math.floor(cell*limit/32),count=used.get(cell)||0;
   return count+extra<cap;
  };
  const consume=(used,t)=>{const cell=section(t);used.set(cell,(used.get(cell)||0)+1);};
  const rememberBurst=(b,alpha)=>{
   const prior=this.bursts.get(b.id);
   if(!prior)consume(this.usedBursts,b.start);
   this.bursts.set(b.id,{value:b,alpha:Math.max(prior?.alpha??0,alpha),important:prior?.important||!!detail?.important(b)});
  };
  // Rebuilt packet windows may supply new objects for the same observed IDs.
  // Missing raw rows (feed gaps/count guards) do not erase already drawn ink.
  for(const b of bursts)if(this.bursts.has(b.id))rememberBurst(b,detail?.burst(b)??1);
  for(const l of links){const prior=this.links.get(linkId(l));if(prior){prior.value=l;prior.alpha=Math.max(prior.alpha,detail?.link(l)??1);}}
  const candidates=links.filter(l=>!this.links.has(linkId(l))&&(detail?.link(l)??1)>.001);
  candidates.sort((a,b)=>Number(emphasis.has(b))-Number(emphasis.has(a))||a.entry[0]-b.entry[0]);
  for(const l of candidates){
   const needed=[l.from,l.to].filter((b,i,a)=>!this.bursts.has(b.id)&&a.findIndex(x=>x.id===b.id)===i);
   if(!available(this.usedLinks,l.entry[0],linkLimit)||needed.some((b,i)=>!available(this.usedBursts,b.start,burstLimit,needed.slice(0,i).filter(a=>section(a.start)===section(b.start)).length)))continue;
   consume(this.usedLinks,l.entry[0]);
   const alpha=detail?.link(l)??1;
   this.links.set(linkId(l),{value:l,alpha});
   rememberBurst(l.from,Math.max(.35,detail?.burst(l.from)??1));
   rememberBurst(l.to,Math.max(.35,detail?.burst(l.to)??1));
  }
  const fresh=bursts.filter(b=>!this.bursts.has(b.id)&&(detail?.burst(b)??1)>.001);
  fresh.sort((a,b)=>Number(detail?.important(b)||b.packets?.[0]===selected)-Number(detail?.important(a)||a.packets?.[0]===selected)||a.start-b.start);
  for(const b of fresh)if(available(this.usedBursts,b.start,burstLimit))rememberBurst(b,detail?.burst(b)??1);
  // References to endpoints must agree after reconstruction, including a link
  // whose current quiet/cue filter no longer nominates it.
  const keptLinks=[...this.links.values()].map(({value:l})=>{
   const from=this.bursts.get(l.from.id).value,to=this.bursts.get(l.to.id).value;
   return from===l.from&&to===l.to?l:{...l,from,to};
  });
  return {bursts:[...this.bursts.values()].map(b=>b.value).sort((a,b)=>a.start-b.start),links:keptLinks.sort((a,b)=>a.entry[0]-b.entry[0])};
 }
 burstAlpha(b){return this.bursts.get(b.id)?.alpha??0;}
 linkAlpha(l){return this.links.get(linkId(l))?.alpha??0;}
 important(b){return !!this.bursts.get(b.id)?.important;}
}
