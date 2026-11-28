// The accepted Carbon foundation owns typed search, never microphone search.
export class CarbonDrop {
 constructor(){this.clear();}
 clear(){this.start=null;this.end=null;this.next=null;this.last=null;this.release=false;}
 owns(beat){return this.start!==null&&beat>=this.start&&beat<this.end;}
 update({timing,o,typedDrop,blocked}){
  this.release=false;this.beat=timing.beat;
  if(!o.carbonDrop||blocked){const was=this.start!==null;this.clear();this.release=was;return;}
  if(typedDrop!==null&&typedDrop!==this.last){this.release=this.start!==null;this.last=typedDrop;this.start=typedDrop;this.end=typedDrop+o.dropBeats;this.next=null;}
  if(this.start!==null&&timing.beat>=this.end){this.start=null;this.end=null;this.next=null;}
 }
 take(now,timing,o,gain,pulse){
  const out=this.release?[{type:'maps-selected-release',group:'carbon',at:now,velocity:1,length:.12}]:[];this.release=false;
  if(this.start===null)return out;
  const sec=60/timing.bpm;
  this.next=Math.max(this.next??-Infinity,Math.ceil(timing.beat-.025/sec),this.start);
  while(timing.timeFor(this.next)<=now+.09){
   const beat=this.next++,local=beat-this.start,at=timing.timeFor(beat);if(beat>=this.end)continue;
   const emit=e=>out.push({type:'maps-sample',carbonVoice:true,selectedGroup:'carbon',origin:'carbon-drop',section:'carbon',at,velocity:110*gain,amount:1,level:1,responsive:false,...e});
   if(pulse>0)emit({sample:'carbonKick',kitVoice:'kick',note:36,role:'carbon-kick',amount:o.searchLevel,level:[1,.91,.98,.93][local%4],length:Math.min(sec,60/142),rate:1});
   if(local%4===0){
    const bar=Math.floor(local/4)%6,length=Math.min(4,this.end-beat)*sec;
    emit({sample:`carbonBass${bar}`,role:'carbon-bass',amount:o.carbonBass,length,rate:timing.bpm/142});
    emit({sample:`carbonPercussion${bar}`,role:'carbon-percussion',amount:o.carbonPercussion,length,rate:timing.bpm/142});
   }
  }
  return out;
 }
 status(){return {carbonDrop:this.owns(this.beat),carbonStart:this.start,carbonEnd:this.end};}
}
