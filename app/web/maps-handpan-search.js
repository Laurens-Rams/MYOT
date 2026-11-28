import {handpanNotes} from './maps-handpan.js';
import {retimeEvents} from './drum-distance-tempo.js';

// One composed answer per accepted Search cue. The underlying drum transport
// never stops or enters a drop; only ordinary handpan attacks make room.
export class HandpanSearch {
 constructor(){this.queue=[];this.clock=null;this.until=-Infinity;this.next=-Infinity;this.count=0;}
 clear(){this.queue=[];this.until=-Infinity;this.clock=null;}
 start({now,timing,music,amount,gain,stamp}){
  if(!(amount>0&&gain>0)||timing.beat<this.next)return false;
  const first=Math.ceil((timing.beat+.018*timing.bpm/60)*4-1e-8)/4,notes=handpanNotes(music);
  // Rise, a close-spaced upper turn, then a deliberate descent to the root.
  // A 3-beat answer is recognisable and bounded, rather than random density.
  const cells=[0,.5,.75,1,1.25,1.5,2,2.25,2.75],degrees=[0,2,4,5,6,4,3,1,0],accents=[1,.70,.78,.96,.68,.76,.92,.72,.88];
  this.until=first+3;this.next=first+4;this.count++;
  this.clock={at:now,beat:timing.beat,bpm:timing.bpm};
  this.queue=cells.map((beat,i)=>({type:'maps-sample',sample:'handpan',role:'search-handpan',origin:'handpan-search',section:'search',
   handpanLayer:true,handpanFill:true,at:timing.timeFor(first+beat),noteTarget:notes[degrees[i]%notes.length],
   amount,velocity:Math.round(96*accents[i]*gain),length:i===8?1.65:.95,
   touch:i%2,pan:[-.18,-.1,0,.12,.18,.1,0,-.12,0][i],sourceId:`search:${stamp}`,responsive:false}));
  return true;
 }
 active(beat){return beat<this.until;}
 take(now,timing,enabled=true){
  if(!enabled){this.clear();return [];}
  retimeEvents(this.queue,this.clock,timing);this.clock={at:now,beat:timing.beat,bpm:timing.bpm};
  const ready=this.queue.filter(h=>h.at<=now+.09&&h.at>=now-.025);this.queue=this.queue.filter(h=>h.at>now+.09);
  return ready;
 }
 status(beat){return {handpanSearchActive:this.active(beat),handpanSearchCount:this.count,handpanSearchBeatsLeft:Math.max(0,this.until-beat)};}
}
