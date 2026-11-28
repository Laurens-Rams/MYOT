import {sawPhrase} from './maps-saw-voice.js';
const unit=x=>Math.max(0,Math.min(1,x));
// Accepted preview rhythm and synthesis; the existing native Techno kick
// remains the only kick. A phrase selects one saw variation, never all three.
export function technoDrop({pos,bar,colourBar=bar,kind=0,movement=0,tension=0,variation=.8,hookLevel=.55,bassLevel=.8}){
 const m=unit(movement),t=unit(tension),v=unit(variation),family=((colourBar%4)+4)%4,hits=[];
 const add=(sample,velocity,length,extra={})=>hits.push({sample,velocity,length,...extra});
 if(pos%4===0)hits.push({note:36,velocity:pos===0?124:120,length:.18,foundation:true,role:'search-groove'});
 if([4,12].includes(pos))add('searchSnare',80,.13,{amount:.38,role:'search-backbeat'});
 if([2,6,10,14].includes(pos))add('searchHat',pos===6||pos===14?87:68,.09,{amount:.62,role:'search-hat'});
 for(const h of sawPhrase(kind,bar))if(h.step===pos&&bassLevel>0)add('dropSaw',100,h.length,{
  noteTarget:h.note,accent:h.accent,chord:h.chord,sawKind:kind,colour:unit(hookLevel/.55),
  amount:bassLevel,role:'drop-saw',brightness:.25+.45*m+.1*t,kickOffsetBeats:-(pos%4)/4
 });
 if(m<=.18||v===0)return hits;
 // Traffic changes the foreground immediately. Renewed bursts and sustained
 // panning choose different phrase families, with one foreground at a time.
 const cells=[[3,7,11,15],[1,6,10,14],[3,6,9,13],[2,7,10,15]][family];
 const sample=['searchRim','searchTom','searchMetal','swan3'][family];
 const slots=m>.58?cells:cells.slice(0,2);
 if(slots.includes(pos))add(sample,Math.round((66+27*m)*v),sample==='searchMetal'?.24:.15,{role:'packet-detail',responsive:true,movement:m,tension:t,pan:pos%2?-.3:.3});
 if(m>.5&&[6,14].includes(pos))add('searchOpen',Math.round((65+15*t)*v),.19,{role:'packet-air',responsive:true,movement:m});
 if(m>.75&&[1,7,11,15].includes(pos))add('searchHat',Math.round((43+14*t)*v),.055,{role:'packet-detail',responsive:true,movement:m});
 if(m>.75&&t>.4&&family===3&&[13,15].includes(pos))add('searchTom',Math.round((pos===15?91:68)*v),.13,{role:'packet-fill',responsive:true,movement:m,pitch:pos===15?-2:0});
 return hits;
}
