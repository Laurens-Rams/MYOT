// Authored voice fragments for the instrument handover, never measured traffic.
// Shared by the test button and real route changes; never sent to traffic LEDs.
export class DrumOpeningRequests {
 constructor(identity,started,until=Infinity){Object.assign(this,{identity,started,until,cursor:0,events:[]});}
 read(now){
  const offsets=[.04,.34,.78,1.12],amounts=[2600,9000,21000,5500];
  while(this.cursor<256){
   const index=this.cursor,at=this.started+Math.floor(index/4)*1.55+offsets[index%4];
   if(at>now)break;
   this.cursor++;
   const up=index%4===3?amounts[index%4]:0,down=up?0:amounts[index%4];
   if(now-at<=.3&&at<this.until)this.events.push({id:index+1,at,up,down});
  }
  this.events=this.events.filter(event=>now-event.at<=.35);
  return {identity:this.identity,events:this.events,openingPreview:true,fresh:true};
 }
}
