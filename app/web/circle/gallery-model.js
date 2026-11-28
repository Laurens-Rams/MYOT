// Gallery metadata contains no phone names, MAC addresses or packet identifiers.
export const GRID_SIDE=20, SHEET_SIZE=GRID_SIDE*GRID_SIDE;
export const gridSide=value=>Math.max(5,Math.min(100,Math.round(Number(value)||GRID_SIDE)));
export function tilePosition(sequence,side=GRID_SIDE){
 side=gridSide(side);const capacity=side*side;
 const index=Math.max(0,Math.trunc(sequence)-1);
 return {sheet:Math.floor(index/capacity)+1,index:index%capacity,row:Math.floor(index%capacity/side),column:index%side};
}

// Only archive turns actually followed from their beginning. A reset, rewind,
// inspection pause or missing feed invalidates the current turn, never invents
// intervening snapshots. Source time, not the wall clock, determines completion.
export class CompletedTurns{
 reset(){this.last=null;}
 observe({epoch,time,period,now,active}){
  if(!active||!epoch||!Number.isFinite(time)||!Number.isFinite(period)||period<1000){this.reset();return null;}
  const turn=Math.floor(time/period),phase=time-turn*period,previous=this.last;
  if(!previous||previous.epoch!==epoch||previous.period!==period||time<previous.time||now-previous.now>2500){
   this.last={epoch,time,period,now,turn,complete:phase<750};return null;
  }
  this.last={epoch,time,period,now,turn,complete:turn===previous.turn?previous.complete:phase<2500&&turn===previous.turn+1};
  return turn===previous.turn+1&&previous.complete?{epoch,period,start:previous.turn*period,end:turn*period}:null;
 }
}

const host=value=>typeof value==='string'&&value.length<=253&&/^[a-z0-9_.-]+\.[a-z0-9_-]+$/i.test(value)?value.toLowerCase():null;
export function gallerySummary(events,contacts=[],samples=[],start=0,end=Infinity){
 const rows=events.filter(e=>e[0]>=start&&e[0]<end),domains=new Set(),services=new Set();
 for(const row of contacts){const h=host(row.host);if(h)domains.add(h);}
 let up=0,down=0;
 for(const e of rows){const bytes=Math.max(0,Number(e[5])||0);if(e[3]==='up')up+=bytes;else if(e[3]==='down')down+=bytes;
  for(const n of e[10]||[]){const h=host(n[1]);if(h)domains.add(h);}
  const h=host(e[11])||host(e[17]?.name);if(h)domains.add(h);
  if(e[17]?.service)services.add(String(e[17].service).slice(0,60));
 }
 for(const s of samples)if(s.time>=start&&s.time<end&&s.view?.primary)services.add(String(s.view.primary).slice(0,60));
 return {packets:rows.length,up,down,domains:[...domains].sort(),services:[...services].sort()};
}
export function selectEntries(entries,{query='',sort='newest',starred=false,from='',to=''}={}){
 const terms=query.toLowerCase().trim().split(/\s+/).filter(Boolean),begin=from?new Date(from+'T00:00:00').getTime():-Infinity,finish=to?new Date(to+'T23:59:59.999').getTime():Infinity;
 return entries.filter(e=>(!starred||e.starred)&&e.completedAt>=begin&&e.completedAt<=finish&&terms.every(t=>[e.sequence,e.note||'',...(e.domains||[]),...(e.services||[])].join(' ').toLowerCase().includes(t))).sort((a,b)=>{
  if(sort==='oldest')return a.sequence-b.sequence;
  if(sort==='traffic')return (b.up+b.down)-(a.up+a.down)||b.sequence-a.sequence;
  if(sort==='domains')return b.domains.length-a.domains.length||b.sequence-a.sequence;
  return b.sequence-a.sequence;
 });
}
export const formatBytes=n=>n>=1024**3?(n/1024**3).toFixed(2)+' GB':n>=1024**2?(n/1024**2).toFixed(1)+' MB':n>=1024?(n/1024).toFixed(0)+' KB':n+' B';
