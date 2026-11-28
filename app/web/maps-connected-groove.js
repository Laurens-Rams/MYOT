const unit=x=>Math.max(0,Math.min(1,x));
// Shared four-on-the-floor skeleton. Build and drop use the same clock,
// accents and voices; development adds subdivisions rather than new motifs.
export function kickAccent(pos,energy=0,contrast=.75){
 const pattern=[122,64,110,80],c=unit(contrast),m=unit(energy);
 return Math.round(102+(pattern[Math.floor(pos/4)%4]-102)*c+8*m);
}
export function connectedBuild({pos,elapsed,buildBeats=16,doubles=true,energy=0,contrast=.75,bar=0}){
 const progress=unit(elapsed/Math.max(4,buildBeats)),stage=Math.min(3,Math.floor(progress*4)),hits=[];
 const sample=(sample,velocity,length,extra={})=>hits.push({sample,velocity,length,brightness:.12+.65*progress,section:'build',build:true,role:'typing',...extra});
 if([0,4,8,12].includes(pos))hits.push({note:36,velocity:kickAccent(pos,energy,contrast),length:.14,role:'typing-kick',build:true,mainPulse:true,preserveAccent:true});
 if((stage===0?[2,10]:[2,6,10,14]).includes(pos))sample('searchHat',Math.round(34+27*progress),.07);
 if([4,12].includes(pos))sample('searchRim',Math.round(30+28*progress),.11);
 if(stage>=2&&[7,15].includes(pos))sample('searchHat',38+stage*4,.055);
 if(stage===3&&[10,14].includes(pos))sample('searchTom',48,.14);
 // Quarter notes → eighths → a final-beat sixteenth pickup → continuous sixteenths.
 // Keep subdivision hits lighter so the main pulse remains recognisable.
 if(doubles&&stage>=1&&pos%4===2)hits.push({note:36,velocity:Math.round(50+20*progress),length:.065,role:'typing-kick',build:true,preserveAccent:true});
 if(doubles&&((stage===2&&pos>=12&&pos%2===1)||(stage===3&&pos%2===1&&(bar%2===0||pos>=8))))hits.push({note:36,velocity:Math.round(43+18*progress),length:.045,role:'typing-kick',build:true,preserveAccent:true});
 return hits;
}
export function connectedDrop({pos,bar,movement=0,tension=0,variation=.8}){
 const m=unit(movement),t=unit(tension)*m,hits=[];
 if([0,4,8,12].includes(pos))hits.push({note:36,velocity:pos===0?124:120,length:.22,role:'search-groove',foundation:true});
 if([4,12].includes(pos))hits.push({sample:'searchSnare',velocity:92,length:.21,role:'search-backbeat'});
 if([2,6,10,14].includes(pos))hits.push({sample:'searchHat',velocity:pos===6||pos===14?65:57,length:.085,role:'search-hat'});
 if([2,10].includes(pos))hits.push({sample:'warm',velocity:70,length:.18,bassLane:'body',role:'bass'});
 // Strength changes orchestration; phrase families change its rhythm and timbre.
 const v=unit(variation),family=((bar%4)+4)%4;
 const cells=[[3,7,11,15],[1,6,10,14],[3,6,9,13],[2,7,10,15]][family];
 const colour=['searchRim','searchTom','searchMetal','searchTom'][family];
 if(m>.2&&v>0&&(m>.55?cells:cells.slice(0,2)).includes(pos))hits.push({sample:colour,velocity:Math.round((52+25*m)*v),length:colour==='searchMetal'?.22:.16,pitch:[0,-3,2,-2][family],role:'packet-detail',responsive:true,movement:m,tension:t,pan:pos%2?-.3:.3});
 if(m>.5&&v>0&&pos===[14,6,10,2][family])hits.push({sample:'searchOpen',velocity:Math.round(68*v),length:.2,role:'packet-detail',responsive:true,movement:m});
 if(m>.72&&v>0){
  if([1,7,11,15].includes(pos))hits.push({sample:'searchHat',velocity:Math.round((42+12*t)*v),length:.06,role:'packet-detail',responsive:true,movement:m});
  if(pos===[13,11,15,9][family])hits.push({sample:'swan'+family,velocity:Math.round((58+15*t)*v),length:.12+.08*t,role:'packet-detail',responsive:true,movement:m});
  if((family===3||t>.5)&&[13,15].includes(pos))hits.push({sample:family%2?'searchSnare':'searchTom',velocity:Math.round((pos===15?78:56)*v),length:.12,role:'packet-fill',responsive:true,movement:m});
 }
 return hits;
}
export function connectedLanding(beat,build){
 // The phone cue must never move the musical grid. Reserve a quarter beat
 // for a brief breath, then land on the existing downbeat.
 return Math.ceil((beat+.25)/4)*4;
}
