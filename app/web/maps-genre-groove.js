const unit=x=>Math.max(0,Math.min(1,x));
// Native pads: kick, sidestick, closed hat, ride, low tom, snare, high tom, crash.
// Genre changes use the existing kits and clock; no extra sample pack is layered.
export function mapsGenre(style=.5,previous='techno'){
 if(style<.22||previous==='funk'&&style<.35)return 'funk';
 if(style>.78||previous==='jazz'&&style>.65)return 'jazz';
 return 'techno';
}
export function genreDrumHits({genre,pos,bar=0,phase='regular',movement=0,stage=0,progress=0,variation=.8,colour='native'}){
 if(!['funk','jazz'].includes(genre))return [];
 const jazz=genre==='jazz',m=unit(movement),v=unit(variation),drop=phase==='drop',build=phase==='build',h=[];
 const add=(note,velocity,extra={})=>h.push({type:'note',note,velocity:Math.round(velocity),length:note===39?.24:.12,foundation:note===36,role:build?'typing':drop?'search-groove':'genre-groove',...extra});
 const swing=jazz?(pos%4===2?1/6:0):(pos%2?.045:0);
 if(build){
  const p=unit(progress);
  // A tighter snare/hat roll, with more subdivisions as typing continues.
  if((p<.35?pos%4===0:p<.75?pos%2===0:true))add(jazz?41:38,35+55*p,{offsetBeats:swing});
  if([0,8].includes(pos))add(36,48+25*p);
  if([4,12].includes(pos))add(jazz?37:41,50+36*p);
  if(p>.65&&[7,15].includes(pos))add(40,50+22*p,{offsetBeats:swing});
  return h;
 }
 if(phase==='search')return h;
 if(jazz){
  const kicks=[[0,10],[0,7],[0,8],[0,11]][bar%4];
  if(kicks.includes(pos))add(36,drop?75:57,{offsetBeats:swing});
  if([0,4,6,8,12,14].includes(pos))add(39,[0,8].includes(pos)?(drop?87:74):pos%4===2?54:65,{offsetBeats:swing});
  if([4,12].includes(pos))add(38,52);
  const comp=[[7],[3,14],[6],[10,15]][bar%4];
  if(comp.includes(pos))add(37,drop?72:57,{offsetBeats:swing});
 }else{
  const kicks=drop?[[0,3,8,11],[0,6,8,14]][bar%2]:[[0,6,8],[0,3,10]][bar%2];
  if(kicks.includes(pos))add(36,pos===0?112:96,{offsetBeats:swing});
  if([4,12].includes(pos))add(41,drop?110:94);
  if(pos%2===0)add(38,pos%4===0?68:53);
  if([11,15].includes(pos))add(37,42,{offsetBeats:swing});
 }
 if(drop&&bar===0&&pos===0)add(43,jazz?72:85,{role:'genre-landing'});
 if(m<=0)return h;
 // Preserve growl-first / upper-later / sustained-development timing, but
 // translate it to low-tom answers, kit articulation and idiomatic comping.
 if(stage===1&&pos%4===0)add(40,52+26*m,{responsive:true,role:'genre-low-answer',offsetBeats:swing});
 if(stage>=2&&[7,15].includes(pos))add(jazz?41:39,50+32*m,{responsive:true,role:'genre-upper-answer',offsetBeats:swing});
 if(stage>=3&&v>0){
  const family=({carbon:0,machined:1,dry:2,glitch:3})[colour]??bar%4;
  const cells=jazz?[[3,10],[6,14],[7,11],[13,15]][family]:[[2,7,10],[3,9,14],[6,11,15],[7,13,15]][family];
  for(const [i,p] of cells.entries())if(pos===p)add((jazz?[[37,40],[41,42],[37,41],[40,42]]:[[38,37],[40,42],[37,41],[38,42]])[family][i%2],(45+40*m)*v,{responsive:true,role:'genre-variation',offsetBeats:swing});
 }
 return [...h.reduce((m,e)=>{if(!m.has(e.note)||m.get(e.note).velocity<e.velocity)m.set(e.note,e);return m;},new Map()).values()];
}
