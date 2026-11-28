const unit=n=>Math.max(0,Math.min(1,Number(n)||0));
export const PANNING_RHYTHMS={0:'Percussion only',1:'Offbeat hats',2:'Rolling hats · soft snare',3:'Broken hats · soft snare'};
// Same kick beneath all choices. Accented offbeats make the pulse readable;
// the additional sixteenths answer it at a lower level, never random timing.
export function panningGroove({pos,bar=0,mode=1,energy=1,progress=0,hat=.8,snare=.35}){
 const m=unit(energy),p=unit(progress),out=[];if(!mode||m<=0)return out;
 const add=(note,velocity,length,role)=>out.push({type:'note',note,velocity:Math.round(velocity),length,role,responsive:true,panningGroove:true,genre:'techno'});
 const off=[2,6,10,14],broken=bar%2?[2,5,10,14]:[2,6,9,14];
 const main=mode===3?broken:off;
 if(hat>0&&main.includes(pos))add(38,(82+12*m)*(pos===6||pos===14?1:.86)*Math.sqrt(hat),.065,'panning-hat');
 const ghosts=mode===2?(bar%2?[1,7,11,15]:[3,7,9,15]):mode===3?[3,11]:[];
 if(hat>0&&m>.45&&p>.2&&ghosts.includes(pos))add(38,(42+15*m)*Math.sqrt(hat),.045,'panning-hat-ghost');
 // The existing native snare is deliberately well below the hat accents.
 if(mode>=2&&snare>0&&p>.15&&[4,12].includes(pos))add(37,(48+14*m)*(pos===12?1:.85)*Math.sqrt(snare),.08,'panning-snare');
 return out;
}

// A packet buys a bounded run; the clock merely places it on sixteenths.
// Stronger packets get more strokes, not an endlessly running tom loop.
export class BurstTomRuns {
 constructor(){this.until=-Infinity;this.index=0;this.queue=[];}
 take(packets,{now,beat,bpm,energy,enabled,amount=.65,gain=1}){
  if(!enabled||energy<=0||amount<=0){this.queue=[];return [];}
  const sec=60/bpm;
  const packet=packets.filter(p=>p.strength>.35).sort((a,b)=>b.strength-a.strength)[0];
  if(packet&&beat>=this.until){
   const first=Math.ceil((beat+.02/sec)*4)/4,count=packet.strength>.88?5:packet.strength>.62?4:3;
   this.until=first+2;const reverse=packet.up>packet.down,variant=this.index++%2;
   for(let i=0;i<count;i++)this.queue.push({type:'maps-sample',sample:'searchTom',at:now+(first+i*.25-beat)*sec,
    velocity:Math.round((i===0?95:80-i*5)*gain),length:.13,amount:amount*(.65+.35*packet.strength),
    pitch:(reverse?[-3,-1,2,0,3]:[3,0,2,-1,-3])[(i+variant)%5],section:'search',responsive:true,movement:energy,
    pan:i%2?.18:-.18,role:'burst-tom-run',sourceId:packet.id});
  }
  const ready=this.queue.filter(h=>h.at<=now+.09&&h.at>=now-.025);this.queue=this.queue.filter(h=>h.at>now+.09);return ready;
 }
}
