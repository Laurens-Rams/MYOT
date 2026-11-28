// Circle-only visual activity gate. Keep the packets and inferred actions.
// A long trickle cannot become a large exchange merely by accumulating bytes.
export const QUIET_LINK_BYTES=1024;
const peaks=new WeakMap();
export function burstActivityPeak(burst){
  const packets=burst.packets;
  let state=peaks.get(burst);
  if(!state||state.count>packets.length||state.first!==packets[0]){
    state={first:packets[0],count:0,left:0,sum:0,peak:0};peaks.set(burst,state);
  }
  while(state.count<packets.length){
    const p=packets[state.count];state.sum+=Math.max(0,p[6]||0);
    while(state.left<state.count&&p[0]-packets[state.left][0]>1000)
      state.sum-=Math.max(0,packets[state.left++][6]||0);
    state.peak=Math.max(state.peak,state.sum);state.count++;
  }
  return state.peak;
}

export function connectionVisible(link,evidence=null,selected=null){
  if(evidence?.basis==='packet')return true;
  if(selected&&link.from.flow===selected[2])return true;
  return burstActivityPeak(link.from)+burstActivityPeak(link.to)>=QUIET_LINK_BYTES;
}
