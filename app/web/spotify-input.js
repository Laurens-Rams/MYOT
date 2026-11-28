// Verified outgoing Spotify transport groups, never all-phone byte fallbacks.
// The receiver and browser clocks are related at the last received snapshot.
export function spotifyInput(state,track,now,receivedAt,sinceMs=-Infinity){
 const route=state.interaction?.routes?.find(r=>r.track===track);
 if(route?.label!=='spotify')return {selected:false,sample:null};
 const device=state.devices?.find(d=>d.track===track-1&&d.admitted);
 const data=device?.wifi?.phone_activity, signal=data?.spotify_activity;
 const age=now-receivedAt;
 if(!route.valid||!signal?.usable||!Number.isFinite(age)||age<0||age>1000||
    !Number.isFinite(data.now_ms)||!Number.isFinite(signal.checked_ms)||data.now_ms-signal.checked_ms>=1000)
  return {selected:true,sample:null};
 const events=(signal.events||[]).filter(e=>Number.isSafeInteger(e.id)&&Number.isFinite(e.time_ms)&&e.time_ms>=sinceMs&&Number.isFinite(e.validated_ms)&&
  Number.isFinite(e.up)&&e.up>0&&e.down===0&&data.now_ms-e.time_ms>=0&&data.now_ms-e.time_ms+age<=1000&&
  e.validated_ms>=e.time_ms&&data.now_ms-e.validated_ms>=0&&data.now_ms-e.validated_ms+age<=350)
  .map(e=>({id:e.id,at:(receivedAt-(data.now_ms-e.validated_ms))/1000,
    packetAt:(receivedAt-(data.now_ms-e.time_ms))/1000,clock:'validated availability',up:e.up,down:0}));
 return {selected:true,sample:{identity:`spotify|${device.id}|${data.stream_id}`,events,simulation:false}};
}
