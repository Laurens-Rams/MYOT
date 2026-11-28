import {spotifyInput} from './spotify-input.js';
import {spotifyTrafficReadings} from './spotify-activity-model.js';
import {trackDevice} from './track-reading.js';

// Reuse the receiver's Spotify evidence, never all-phone traffic or an
// assumed playback state. Seconds here; spotifyInput uses milliseconds.
export function spotifyJazzInput(state,track,now,receivedAt){
 const route=state?.interaction?.routes?.find(r=>r.track===track);
 if(route?.label!=='spotify')return {selected:false};
 const device=trackDevice(state,track),phone=state.wifi?.phones?.find(p=>p.id===device?.id);
 const data=phone?.phone_activity??device?.wifi?.phone_activity,elapsed=now-receivedAt;
 const since=route.spotify_groove_only_until_ms??-Infinity;
 const source=`spotify|${device?.id}|${data?.stream_id}|${since}`;
 const empty={selected:true,source,sample:null,cue:null};
 if(!route.valid||state.source?.mode!=='wifi'||!state.running||state.connection_lost||
    !device?.admitted||!(phone?.associated??device.wifi?.associated)||!data||
    data.now_ms<since||!Number.isFinite(elapsed)||elapsed<0||elapsed>.75)return empty;
 const view={...data,now_ms:data.now_ms+elapsed*1000},r=spotifyTrafficReadings(view,true);
 if(!r.spotify_strength.available)return empty;
 // Both views describe the same admitted phone. Use the canonical receiver
 // copy for transport events, as for the visible Spotify cue lights.
 const inputState={...state,devices:state.devices.map(d=>d===device?{...d,wifi:{...d.wifi,phone_activity:data}}:d)};
 const sample=spotifyInput(inputState,track,now*1000,receivedAt*1000,since).sample;
 const scroll=r.spotify_scroll.event,browse=r.spotify_browse.event,control=r.spotify_control.event;
 const intent=[['pan',scroll,1],['typing',browse,2],['search',control,3]].filter(([,event])=>event&&event.start_ms>=since)
  .sort((a,b)=>Math.abs(a[1].emitted_ms-b[1].emitted_ms)<120?b[2]-a[2]:b[1].emitted_ms-a[1].emitted_ms)[0];
 return {selected:true,source,sample,cue:{app:'spotify',stream:data.stream_id,inputAvailable:true,
  available:true,strength:data.spotify_actions.matched_ms>=since?r.spotify_strength.strength:0,
  ...(intent?{[intent[0]]:true,[intent[0]+'Event']:true,[intent[0]+'Stamp']:intent[1].id}:{})}};
}
