// Recent byte volume, not the loudest individual packet. Idle keepalives and
// sustained tile-download bursts must not both pin the arrangement at “high”.
export class SearchMotion {
 constructor(){this.events=[];this.value=0;this.lastActive=-Infinity;this.gate=0;}
 add(at,bytes){this.events.push({at,bytes});}
 take(now,dt,reference=12000,sensitivity=.75,release=.25){
  this.events=this.events.filter(e=>now-e.at<=.65);
  const ref=Math.max(256,reference||12000);
  for(const e of this.events)if(e.bytes>=Math.max(256,ref*.03))this.lastActive=Math.max(this.lastActive,e.at);
  // Let close packet gaps breathe, then close the audible layer rapidly.
  // The independent PanningTension retains the slower musical memory.
  this.gate=Math.exp(-Math.max(0,now-this.lastActive-.12)/(Math.max(.12,release)/3));
  if(this.gate<.01)this.gate=0;
  const bytes=this.events.reduce((sum,e)=>sum+Math.min(e.bytes,ref*4),0);
  const target=1-Math.exp(-bytes*(.5+2*sensitivity)/(ref*3));
  this.value+=(target-this.value)*(1-Math.exp(-Math.max(0,dt)/(target>this.value?.08:.38)));
  return this.value*this.gate;
 }
}

export function movingSearchVoices({style,pos,bar,pressure,landing}){
 const p=Math.max(0,Math.min(1,pressure)),tier=p>.78?3:p>.48?2:p>.18?1:0;
 const b=((bar%4)+4)%4,cycle=Math.floor(bar/4),hits=[];
 const add=(sample,velocity,length=.2,pitch=0,extra={})=>hits.push({sample,velocity,length,pitch,...extra});
 const motifs=style===3?[[0,10],[0,7],[0,11],[0,6,14]]:style===4?[[0,6,8,14],[0,7,10],[0,6,11,14],[0,3,8,15]]:style===2?[[0,7,12],[0,6,10],[0,5,12],[0,7,10,15]]:[[0,6,10],[0,7,10],[0,6,11],[0,3,10,14]];
 const kicks=landing?[0]:motifs[b];
 if(kicks.includes(pos))hits.push({note:36,velocity:pos===0?110:96,length:.14});
 if(landing)return hits;
 if((style===4?[4,12]:[8]).includes(pos))add('searchSnare',82,.25);
 // Warm low body survives while separate Growl answers arrive between kicks.
 if(pos===(style===3?3:2))add('warm',84,1.25,0,{bassLane:'body'});
 if(pos===(b%2?11:13))add('growl',88,.85,[0,-2,0,2][b],{bassLane:'answer'});
 if((tier===0?[14]:tier===1?[6,14]:[2,6,10,14]).includes(pos))add('searchHat',tier===0?27:40+Math.round(p*19),.09);
 // Each bar gives a different voice the foreground; the following cycle swaps it.
 const colours=['searchTom','searchMetal','searchRim','searchTom'];
 const voice=colours[(b+style-1+cycle)%4];
 const cells=[[3,9,15],[5,11,14],[3,7,13],[2,9,15]][b];
 if(tier>=1&&(tier===1?cells.slice(0,1):cells).includes(pos))add(voice,57+Math.round(p*29),voice==='searchMetal'?.48:.24,[0,-3,2,-2][b]);
 if(tier>=2&&pos===[12,14,5,10][b])add('searchOpen',53+Math.round(p*16),.48);
 if(tier===3){
  if([1,7,11,15].includes(pos))add('searchHat',43+(pos%3)*5,.065);
  if(pos===[5,9,14,7][b])add('swan'+((b+cycle)%4),75,.26,0,{role:'glitch'});
  if(b%2&&[13,15].includes(pos))add(b===1?'searchSnare':'searchTom',pos===13?61:86,.15,pos===13?-2:2,{responsive:true});
 }
 return hits.map(h=>({...h,responsive:h.responsive??(!!h.sample&&!['warm','growl','searchSnare'].includes(h.sample)),movement:p,pan:h.sample&&!['warm','growl','searchSnare'].includes(h.sample)?(b%2?1:-1)*(.1+.35*p):0}));
}
