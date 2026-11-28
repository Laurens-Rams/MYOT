// The same read-only packet trace used by Circle. Its per-phone packet IDs and
// decoder clock remain attached all the way from a sound to its visible source.
// This starts no capture and never modifies recognition or packet history.
export class GuitarPacketFeed {
 constructor(api,now=()=>performance.now()/1000){this.api=api;this.now=now;this.rows=new Map();}
 clear(){this.rows.clear();}
 sync(track,{active,phone,epoch,identity},now){
  if(!active||!phone||!epoch){this.rows.delete(track);return;}
  const key=`${identity}|${phone}|${epoch}`;let row=this.rows.get(track);
  if(row?.identity!==key){row={identity:key,phone,epoch,cursor:0,primed:false,received:-Infinity,polled:-Infinity,deliveredEvents:[]};this.rows.set(track,row);}
  if(!row.busy&&now-row.polled>=.1)void this.poll(track,row,now);
 }
 async poll(track,row,now){
  row.busy=true;row.polled=now;
  try{
   const data=await this.api.request('/api/packet-observer?'+new URLSearchParams({phone:row.phone,after:row.cursor,epoch:row.epoch}),undefined,{timeoutMs:1000});
   if(this.rows.get(track)!==row)return;
   const at=this.now();
   if(data?.epoch!==row.epoch||data.state!=='observing'||!Number.isFinite(data.now_ms)||!Number.isSafeInteger(data.cursor)||!Number.isSafeInteger(data.latest_cursor)||!Array.isArray(data.updates)||at-now>.4){row.primed=false;row.deliveredEvents=[];return;}
   const baseline=!row.primed||data.reset||data.dropped||data.cursor<data.latest_cursor||data.cursor<row.cursor;
   const previous=row.cursor;row.cursor=data.latest_cursor;row.received=at;row.primed=true;
   if(baseline){row.deliveredEvents=[];return;}
   row.deliveredEvents=row.deliveredEvents.filter(e=>at-e.at<.35);
   for(const [cursor,e]of data.updates){
    if(cursor<=previous||!Array.isArray(e)||!Number.isSafeInteger(e[1])||!['up','down'].includes(e[3])||!Number.isFinite(e[0])||data.now_ms-e[0]<0||data.now_ms-e[0]>250||!Number.isFinite(e[6])||e[6]<=0||!Number.isFinite(e[12])||e[12]<0||e[12]>1000)continue;
    row.deliveredEvents.push({id:cursor,packetId:e[1],sourceMs:e[0],flow:String(e[2]),at:at-(data.now_ms-e[0])/1000,direction:e[3],bytes:e[6],clock:'decoder availability'});
   }
   row.deliveredEvents=row.deliveredEvents.slice(-4000);
  }catch{if(this.rows.get(track)===row){row.primed=false;row.deliveredEvents=[];}}
  finally{row.busy=false;}
 }
 read(track,now){const row=this.rows.get(track);return row?.primed&&now-row.received<=.6?row:null;}
}
