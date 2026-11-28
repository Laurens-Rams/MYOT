import {scaledPayload} from './burst-slots.js';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export const performanceDefaults=Object.freeze({layout:'overlay',count:3,phones:['','',''],follow:true,distanceReadable:false,detail:.45,laneInner:100,laneOuter:420,laneGap:18,laneTransition:1.4});
export function performanceSettings(value={}){
 return {layout:['overlay','beside','concentric'].includes(value.layout)?value.layout:'overlay',count:[0,1,2,3,4,5].includes(+value.count)?+value.count:3,
  phones:Array.from({length:5},(_,i)=>typeof value.phones?.[i]==='string'?value.phones[i].slice(0,128):''),
  follow:value.follow!==false,distanceReadable:value.distanceReadable===true,detail:Number.isFinite(value.detail)?clamp(value.detail):.45,
  ...Object.fromEntries([['laneInner',0,345,100],['laneOuter',100,445,420],['laneGap',0,60,18],['laneTransition',.5,3,1.4]].map(([k,a,b,f])=>[k,Number.isFinite(value[k])?clamp(value[k],a,b):f]))};
}
// Keep automatic slots stable through outages; never substitute another phone's
// traffic under an existing label. Explicit selections take priority.
export function choosePhones(settings,phones,previous=[]){
 const chosen=Array(Math.max(3,settings.count)).fill(''),used=new Set();
 for(let i=0;i<settings.count;i++)if(settings.phones[i]&&!used.has(settings.phones[i])){chosen[i]=settings.phones[i];used.add(chosen[i]);}
 for(let i=0;i<settings.count;i++)if(!chosen[i]&&previous[i]&&!used.has(previous[i])){chosen[i]=previous[i];used.add(chosen[i]);}
 const sorted=phones.slice().sort((a,b)=>(b.associated-a.associated)||((a.recognition?.track??99)-(b.recognition?.track??99)));
 for(let i=0;i<settings.count;i++)if(!chosen[i]){chosen[i]=sorted.find(p=>!used.has(p.id))?.id||'';if(chosen[i])used.add(chosen[i]);}
 return chosen;
}
export class PerformanceMotion{
 constructor(){this.key=null;this.x=.5;this.near=1;this.readability=0;this.at=null;this.valid=false;}
 update(identity,{balance,closeness,fresh=false}={},now,enabled=false,reduce=false){
  if(identity!==this.key){this.key=identity;this.tx=.5;this.tn=1;this.x=.5;this.near=1;this.readability=0;this.valid=false;this.at=now;}
  if(fresh){if(Number.isFinite(balance))this.tx=clamp(balance);if(Number.isFinite(closeness)){this.tn=clamp(closeness);this.valid=true;}}
  const dt=Math.min(.1,Math.max(0,(now-(this.at??now))/1000));this.at=now;
  const a=reduce?1:1-Math.exp(-dt/.9),b=reduce?1:1-Math.exp(-dt/1.8);
  this.x+=(this.tx-this.x)*a;this.near+=(this.tn-this.near)*a;
  const far=enabled&&this.valid?clamp((.72-this.near)/.6):0;
  this.readability+=(far-this.readability)*b;
  return {balance:this.x,near:this.near,readability:this.readability,valid:this.valid};
 }
}
export function performancePose({layout,count,follow,maximise},index,{balance=.5,near=1,readability=0}={},width=1400,height=900){
 if(layout==='concentric'){const size=Math.min(width*(maximise?.96:.84),height*(maximise?.96:.82))*(1+readability*.12);return{x:width/2,y:height*.48,size,z:0,labelX:width/2,labelY:height*.72+index*56};}
 const single=count===1,overlay=layout==='overlay'&&!single;
 const base=single?Math.min(width*.84,height*.84):overlay?Math.min(width*.78,height*.82):Math.min(width/count*(count===3?1.055:1.015),height*(count===3?.88:.82));
 const anchorX=overlay||single?width/2:width*(index+.5)/count,anchorY=height*.49;
 const lane=overlay?(index-(count-1)/2):0;
 const shift=follow?(balance-.5)*base*.13:0,depth=follow?(near-.5)*base*.065:0;
 const size=base*(overlay?1-index*.12:1)*(1+readability*.16);
 const x=clamp(anchorX+lane*base*.10+shift,size/2+8,width-size/2-8),y=clamp(anchorY+lane*base*.025-depth,size/2+8,height-size/2-8);
 return {x,y,size,anchorX,anchorY:Math.min(height-26,anchorY+base*.49),z:follow?(near-.5)*28:0,
  labelX:overlay?width/2:x,labelY:overlay?height*.72+index*56:y+size*.40};
}
// The native host supplies its smoothly eased phone count. Musical footprints
// contract from the second phone; labels/readouts keep their own readability.
export function musicCrowdScale(ensemble=1){
 const extra=clamp(Number.isFinite(ensemble)?ensemble:1,1,5)-1;
 return {musicScale:1/(1+extra*.55),musicGrainScale:1/(1+extra*.25)};
}
export function performanceReadability(settings,pose,width,height,ensemble=settings.count){
 const single=performancePose({...settings,count:1,layout:'beside'},0,{},width,height).size;
 const compensation=clamp(single/Math.max(1,pose.size),1,2.45),crowd=clamp((ensemble-1)/4);
 return {centreScale:clamp(compensation*.96,1,2.35),labelScale:1-crowd*.34,...musicCrowdScale(ensemble)};
}
export function performanceVisuals(visuals,presentation){
 if(!presentation)return visuals;
 const n=clamp(presentation.ensemble??presentation.count??1,1,5),sizing=musicCrowdScale(n),music=presentation.musicScale??sizing.musicScale,grains=presentation.musicGrainScale??sizing.musicGrainScale,background=clamp(presentation.backgroundLevel??1,.18,1),quiet=n===1?1:background/(1+(n-1)*.7);
 // Divide by actual canvas count immediately, even while the layout is easing.
 const particleFrameLimit=Math.floor(6000/clamp(presentation.count??1,1,5));
 return {...visuals,particleFrameLimit,particlesLabels:presentation.count>1?false:visuals.particlesLabels,particlesCentre:presentation.count>1?false:visuals.particlesCentre,particleBed:visuals.particleBed/(n*2-1),shapeParticleDensity:Math.max(n===1?.4:.08,visuals.shapeParticleDensity/Math.sqrt(n)*quiet),surfaceDust:visuals.surfaceDust*quiet,connectionParticleAmount:visuals.connectionParticleAmount*quiet,particleAmount:visuals.particleAmount/Math.pow(n,.18),musicalParticleSize:(visuals.musicalParticleSize??1)*grains,pianoStrength:visuals.pianoStrength*music,performanceMusicScale:music,performanceEnsemble:n,performanceViewScale:presentation.viewScale??1,performanceBackgroundLevel:background,performanceCentreScale:presentation.centreScale??1,performanceLabelScale:presentation.labelScale??1,performanceMaxPixels:presentation.count>3?960:presentation.count>1?1200:1600};
}
// Combine nearby background marks by app, direction, time and broad strength.
// Representatives are real source bursts/links; byte data and note anchors are
// never replaced by the presentation grouping or an invented cross-flow link.
export function performanceDetail(groups,emphasis,config,{period=60000,sourcePackets=[]}={}){
 if(!config)return null;
 const ids=new Set(config.packetIds||[]),protectedBursts=new Set();
 for(const id of ids){const b=groups.owners.get(groups.packetIds.get(id));if(b)protectedBursts.add(b);}
 for(const packet of sourcePackets){const b=groups.owners.get(packet);if(b)protectedBursts.add(b);}
 const cueLeads=new Map();
 for(const [link,cue]of emphasis){const key=cue?.action?.key||link.to.service||'cue',prior=cueLeads.get(key);if(!prior||(link.from.payload||0)+(link.to.payload||0)>(prior.from.payload||0)+(prior.to.payload||0))cueLeads.set(key,link);}
 for(const link of cueLeads.values()){protectedBursts.add(link.from);protectedBursts.add(link.to);}
 const ensemble=clamp(config.ensemble??config.count,1,5),multi=ensemble>1.001,detail=clamp(config.detail)*clamp(config.backgroundLevel??1,.18,1),crowd=clamp((ensemble-1)/4),mix=clamp(ensemble-1);
 const far=clamp(config.readability||0);
 if(!multi)return {burst:()=>1,link:()=>1,markScale:1,linkScale:1,important:b=>protectedBursts.has(b),sourceScale:1,
  maxBackgroundDots:Infinity,summary:()=>null,groupedBursts:groups.bursts.length,groupedLinks:groups.links.length,
  domains:config.count>1?0:1-far,network:1-far,far};
 const sections=Math.round((32+detail*56)/Math.sqrt(ensemble)),window=Math.max(300,period/sections);
 const strength=b=>clamp(Math.log2(1+scaledPayload(b.payload,b.service,b.scaleMultiplier)/256)/10);
 const buckets=new Map(),summaries=new Map();
 for(const b of groups.bursts){if(protectedBursts.has(b))continue;const key=[b.service,b.direction,Math.floor((b.start||0)/window),Math.floor(strength(b)*1.99)].join('/');
  let g=buckets.get(key);if(!g){g={representative:b,start:b.start||0,end:b.end||b.start||0,count:0,payload:0};buckets.set(key,g);}
  g.start=Math.min(g.start,b.start||0);g.end=Math.max(g.end,b.end||b.start||0);g.count++;g.payload+=Math.max(0,b.payload||0);
  if((b.payload||0)>(g.representative.payload||0))g.representative=b;
 }
 for(const g of buckets.values())summaries.set(g.representative,g);
 const linkGroups=new Map(),shownLinks=new Set();
 for(const l of groups.links){const key=[emphasis.has(l)?'cue':'traffic',l.to.service,l.from.direction,Math.floor((l.from.end||l.from.start||0)/window),Math.floor((l.to.start||0)/window)].join('/');
  const old=linkGroups.get(key),important=emphasis.has(l)||protectedBursts.has(l.from)||protectedBursts.has(l.to),score=(emphasis.has(l)?2e15:important?1e15:0)+(l.from.payload||0)+(l.to.payload||0);
  if(!old||score>old.score)linkGroups.set(key,{link:l,score,important});
 }
 const ranked=[...linkGroups.values()].sort((a,b)=>b.score-a.score),budget=Math.round((20+detail*30)/Math.sqrt(ensemble));
 for(const g of ranked)if(g.important)shownLinks.add(g.link);
 ranked.slice(0,budget).forEach(g=>shownLinks.add(g.link));
 const base=(.52-.20*crowd)*(.8+detail*.3),strong=.9;
 const blend=target=>1-mix+mix*target;
 // Recorded demos can retain all supplied exchanges. Keep their endpoint
 // marks visible too, so additional curves never end on hidden traffic.
 const connected=config.preserveConnections?new Set(groups.links.flatMap(l=>[l.from,l.to])):null;
 return {burst:b=>connected?.has(b)?strong:blend(protectedBursts.has(b)?strong:summaries.has(b)?base*(1-far*(.87-.6*strength(b))):0),
  link:l=>connected?1:blend(shownLinks.has(l)?(emphasis.has(l)||protectedBursts.has(l.from)||protectedBursts.has(l.to)?strong:base*1.35)*(1-far*.8):0),
  markScale:1-crowd*.22,linkScale:connected?1:1-crowd*.22,important:b=>protectedBursts.has(b),sourceScale:1+crowd*.18,maxBackgroundDots:Math.max(3,6-Math.floor(ensemble/2)),
  summary:b=>mix>.99&&!protectedBursts.has(b)?summaries.get(b):null,
  groupedBursts:buckets.size,groupedLinks:connected?groups.links.length:shownLinks.size,
  domains:config.count>1?0:1-far,network:(1-mix+mix*.4)*(1-far),far};
}

