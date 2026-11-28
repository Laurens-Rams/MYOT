// Display-only aggregation. Never interpolate quarter-second totals into detail.
export function liveTrafficTail(data) {
 const tail=data?.traffic_detail?.live_tail, closed=data?.bins?.at(-1);
 if(!tail || !Array.isArray(tail.rows) || !closed || closed.state==='unavailable' ||
    !['active','held','waiting'].includes(data.state) || data.capture_health?.capture_ready===false ||
    tail.start_ms!==closed.t || !Number.isFinite(tail.through_ms) || !Number.isFinite(data.now_ms) ||
    tail.through_ms<closed.t || tail.through_ms-closed.t>750 ||
    data.now_ms<tail.through_ms || data.now_ms-tail.through_ms>500)return null;
 return tail;
}

export function detailedTraffic(data, windowMs, requestedMs=1){
 const coarse=(data?.bins||[]).filter(b=>b.t>data.now_ms-windowMs&&b.t<=data.now_ms);
 const fine=data?.traffic_detail;
 if(!fine||fine.resolution_ms!==1||windowMs>10000||!Array.isArray(fine.rows))return coarse;
 const ms=[1,5,10,25,50,100,250].includes(requestedMs)?requestedMs:1;
 const groups=new Map(),states=new Map((data.bins||[]).map(b=>[b.t,b.state]));
 const closed=data.bins?.at(-1)?.t||0, tail=liveTrafficTail(data);
 const end=tail?.through_ms??closed;
 const first=Math.max(data.now_ms-windowMs,closed-10000,(data.bins?.[0]?.t||250)-250);
 for(let t=Math.floor(first/ms)*ms+ms;t<=end;t+=ms){
  // A display cell touching an unavailable recognition interval stays a gap.
  let available=true;
  for(let k=Math.floor((t-ms)/250)*250+250;k<t+250&&k<=Math.ceil(t/250)*250;k+=250)
   if(k<=closed && (!states.has(k)||states.get(k)==='unavailable'))available=false;
  groups.set(t,{t,up:0,down:0,bin_ms:ms,state:available?'observed':'unavailable'});
 }
 for(const rows of [fine.rows,tail?.rows??[]]){
  for(const [t,up,down] of rows){
   if(t<=first||t>end || (rows===fine.rows?t>closed:t<=closed))continue;
   const b=groups.get(Math.ceil(t/ms)*ms);
   if(b&&b.state!=='unavailable'){b.up+=up;b.down+=down;}
  }
 }
 return [...groups.values()];
}
