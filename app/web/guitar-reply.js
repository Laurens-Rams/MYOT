import {clamp} from './guitar-model.js';
// A bounded response to actual strikes, never a clock-driven melody.
export class GuitarReply {
 constructor(random=Math.random){this.random=random;this.reset();}
 reset(){this.last=-Infinity;this.energy=0;this.pending=false;}
 strike(now,plan){
  const gap=now-this.last;
  this.energy=gap<.85?Math.min(4,this.energy*Math.exp(-gap/2)+1-gap/.85):0;
  this.last=now;this.pending=true;this.notes=plan.notes;this.position=plan.position;
 }
 advance(now,p){
  if(p.performance_mode!=='off'||p.chop<=0||p.repeats<1){this.reset();return null;}
  if(!this.pending||now-this.last<p.gap_s)return null;
  this.pending=false;
  // A suspended tab must not play a stale reply on returning.
  if(now-this.last>p.gap_s+.3)return null;
  const count=Math.min(Math.round(p.repeats),1+Math.floor(this.energy)),hits=[];
  let slot=clamp(this.position,0,5),delay=0;
  for(let i=0;i<count;i++){
   const candidates=[slot-2,slot-1,slot+1,slot+2].filter(x=>x>=0&&x<6);
   slot=candidates[Math.floor(this.random()*candidates.length)];
   hits.push({note:this.notes[slot],slot,delay,gain:.32*p.chop*(.9+.1*this.random())*.84**i,layer:'reply',durationScale:.5});
   delay+=.12+.12*this.random();
  }
  return {hits};
 }
}
