export const DRUM_OPENING_SECONDS=4;

// A musical entrance, not a detector rule. Consume early actions/packets so
// the regular groove has room and no notes are banked for the end of the wait.
// Only accepted non-action Maps activity can quietly earn panning progress.
export class DrumOpeningWindow {
 constructor(now){this.until=now+DRUM_OPENING_SECONDS;this.cursor=-Infinity;this.stamps={};}
 active(now){return now<this.until;}
 filter(sample,maps,now){
  const holding=this.active(now);
  const panning={holding,energy:holding&&maps?.available&&!maps.typing&&!maps.typingEvent&&!maps.search&&!maps.searchEvent&&!maps.voice&&!maps.voiceEvent?Math.max(0,Math.min(1,(Number(maps.openingStrength??maps.strength)||0)/100)):0};
  if(holding){
   for(const e of sample?.events||[])if(Number.isFinite(e.id))this.cursor=Math.max(this.cursor,e.id);
   for(const key of ['typingStamp','searchStamp','voiceStamp'])if(Number.isFinite(maps?.[key]))this.stamps[key]=Math.max(this.stamps[key]??-Infinity,maps[key]);
  }
  const traffic=sample?{...sample,events:holding?[]:(sample.events||[]).filter(e=>e.id>this.cursor&&(e.capturedAt??e.at)>=this.until)}:sample;
  if(!maps)return {traffic,maps,holding,panning};
  const cues={...maps};
  if(holding)Object.assign(cues,{available:false,inputAvailable:false,strength:0,loading:false,downBytes:0});
  for(const [name,stamp] of [['typing','typingStamp'],['search','searchStamp'],['voice','voiceStamp']]){
   if(holding||Number.isFinite(this.stamps[stamp])&&!(cues[stamp]>this.stamps[stamp])){cues[name]=false;cues[name+'Event']=false;}
  }
  return {traffic,maps:cues,holding,panning};
 }
}
