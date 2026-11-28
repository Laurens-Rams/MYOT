// Acceptance and passive browser signal checks, never measured speaker output.
export class GuitarActionReports {
 constructor(){this.rows=new Map();}
 status(track,value,now=performance.now()){
  const previous=this.rows.get(track),same=previous?.phone===value.phone&&previous?.stream===value.stream;
  this.rows.set(track,{...value,at:now,last:same&&(value.ready||value.testReady&&previous.last?.test)?previous.last:null});
 }
 played(track,value,now=performance.now()){
  const row=this.rows.get(track);if(!row)return;
  this.rows.set(track,{...row,at:now,last:{...value,at:now}});
 }
 signal(track,value){
  const row=this.rows.get(track);if(!row?.last)return;
  row.last.context=value.context;
  row.last.voicePeak=Math.max(row.last.voicePeak||0,value.voicePeak);
  row.last.mixPeak=Math.max(row.last.mixPeak||0,value.mixPeak);
  if(value.routePeak!==null)row.last.routePeak=Math.max(row.last.routePeak||0,value.routePeak);
 }
 read(track,phone,stream,now=performance.now()){
  const r=this.rows.get(track);
  if(!r||r.phone!==phone||r.stream!==stream||now-r.at>1000)return {text:'Sound off / waiting',on:false};
  if(!r.ready&&!(r.testReady&&r.last?.test))return {text:r.reason||'Waiting for fresh input',on:false,testReady:r.testReady};
  if(r.last&&now-r.last.at<12000){
   const name={typing:'Typing',send:'Sent',receive:'Received',like:'Like?',share:'Share'}[r.last.type];
   const playing=r.last.voicePeak>.00001;
   const signal=r.last.context&&r.last.context!=='running'?'Audio paused':playing?'Audio present':now-r.last.at>700?'No action audio':'Checking audio';
   const db=v=>v>0?(20*Math.log10(v)).toFixed(1)+' dBFS':'silent';
   return {text:`${r.last.test?'Test':'Triggered'} · ${name} · ${signal}`,on:now-r.last.at<1500,testReady:r.testReady,
    detail:`${signal}. Action voice ${db(r.last.voicePeak)}; phone mix ${db(r.last.mixPeak)}; routed output ${r.last.routePeak===undefined?'not measured':db(r.last.routePeak)}; audio context ${r.last.context||'checking'}. Browser signal only; speaker output is not measured.`};
  }
  return {text:r.ready?'Listening for actions':r.reason,on:false,testReady:r.testReady};
 }
 clear(){this.rows.clear();}
}
export const guitarActionReports=new GuitarActionReports();
