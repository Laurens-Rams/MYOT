import {retimeEvents} from './drum-distance-tempo.js';
// Count audible, fresh bell cues, not packets or repeated inference polls.
// A held typing field keeps the count. Search/panning/disconnect ends it.
export class TypingToms {
 constructor(){this.reset();}
 reset(){this.count=0;this.queue=[];this.next=-Infinity;this.episode=null;this.clock=null;}
 take({bells=0,active,now,timing,amount,gain,episode}){
  if(!active){this.reset();return [];}
  if(episode!==this.episode){this.reset();this.episode=episode;}
  retimeEvents(this.queue,this.clock,timing);this.clock={at:now,beat:timing.beat,bpm:timing.bpm};
  const before=this.count;this.count+=bells;
  if(amount<=0||gain<=0){this.queue=[];return [];}
  if(Math.floor(this.count/3)>Math.floor(before/3)&&timing.beat>=this.next){
   const sec=60/timing.bpm,first=Math.ceil((timing.beat+.02/sec)*2)/2+.5;
   this.next=first+2;
   [3,0,-3].forEach((pitch,i)=>this.queue.push({type:'maps-sample',sample:'searchTom',
    at:timing.timeFor(first+i*.25),velocity:Math.round((94-i*9)*gain),amount,length:.13,
    pitch,section:'build',responsive:false,brightness:.6,build:true,
    origin:'typing-section',role:'typing-tom-reply'}));
  }
  const ready=this.queue.filter(h=>h.at<=now+.09&&h.at>=now-.025);
  this.queue=this.queue.filter(h=>h.at>now+.09);return ready;
 }
 status(){return {typingBellCount:this.count,typingTomsReady:this.count>=3};}
}
