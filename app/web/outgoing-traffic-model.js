// A visible traffic reading, independent of audio permission and action guesses.
export class OutgoingTrafficMeter {
 constructor(){this.reset();}
 reset(){this.key=null;this.clock=-Infinity;this.cursor=-Infinity;this.last=null;this.changed=-Infinity;}
 update(data,running,wall=performance.now()){
  const now=data?.now_ms,key=data?.stream_id;
  if(!running||!key||!Number.isFinite(now)||!['active','held','waiting'].includes(data.state)){
   this.reset();return {on:false,available:false,detail:'—'};
  }
  const seed=key!==this.key||now<this.clock;
  if(seed){this.reset();this.key=key;this.changed=wall;}
  if(now!==this.clock)this.changed=wall;
  if(wall-this.changed>900){this.last=null;return {on:false,available:false,detail:'—'};}
  const detail=data.traffic_detail;
  // Use one representation only: detailed rows and their live tail may overlap.
  const rows=detail?Array.from(new Map([...(detail.rows||[]),...(detail.live_tail?.rows||[])].map(r=>[r[0],r])).values()):
   (data.bins||[]).map(b=>[b.t,b.up||0,b.down||0]);
  if(seed){this.cursor=Math.max(-Infinity,...rows.map(r=>r[0]));this.clock=now;return {on:false,detail:'Listening'};}
  let bytes=0,at=0;
  for(const r of rows)if(r[0]>this.cursor&&r[0]<=now&&now-r[0]<=600&&Number.isFinite(r[1])&&r[1]>0){bytes+=r[1];at=Math.max(at,r[0]);}
  this.cursor=Math.max(this.cursor,...rows.filter(r=>r[0]<=now).map(r=>r[0]));
  this.clock=now;
  if(bytes>=128)this.last={at,bytes,strength:Math.round(Math.min(1,Math.log1p(bytes/128)/Math.log1p(65536/128))*100)};
  const recent=this.last&&now-this.last.at<5000;
  const amount=recent?(this.last.bytes<1000?`${Math.round(this.last.bytes)} B`:`${(this.last.bytes/1000).toFixed(1)} kB`):'';
  return {on:!!(recent&&now-this.last.at<600),available:true,bytes:recent?this.last.bytes:0,
   strength:recent?this.last.strength:0,detail:recent?`${amount} · ${this.last.strength}% · type unknown`:'Listening'};
 }
}
