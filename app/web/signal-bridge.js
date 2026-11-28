// Musical continuity only. Held values never become fresh sensor observations.
export class SignalBridge {
 constructor(){this.clear();}
 clear(){this.value=null;this.key=null;this.until=-Infinity;}
 observe(value,{fresh=false,hard=false,key=null,now,holdMs=2000}={}){
  if(hard||this.key!==null&&key!==this.key){this.clear();if(hard)return null;}
  if(fresh){this.key=key;this.value=value;this.until=now+holdMs;return {...value,signalHeld:false};}
  if(!this.value)return null;
  return {...this.value,signalHeld:now<this.until,signalExpired:now>=this.until,holdUntil:this.until,
   fresh:false,rateFresh:false,controlRate:null,controlLevel:null,guarded:false,burst:false};
 }
}
export function musicPermission(state,track,instrument,id=null){
 const graph=state?.graph?.graph,row=state?.graph?.tracks?.find(r=>r.track===track),node=graph?.nodes?.find(n=>n.id===`track-${track}`);
 const device=state?.devices?.find(d=>d.track===track-1)||(id?state?.devices?.find(d=>d.id===id):null);
 const assigned=graph?.studio?.assignments?.[track-1];
 const hard=!state?.running||state.output?.panic||node?.params.muted||device?.muted||
  graph?.nodes?.find(n=>n.id===instrument)?.params.enabled===false||assigned&&assigned!==instrument;
 return {hard:!!hard,key:`${state?.graph?.session}|${track}|${row?.generation}|${assigned||instrument}`,row,device};
}
