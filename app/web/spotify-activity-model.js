export const spotifyActionLabels = Object.freeze({spotify_control:'Controls',spotify_browse:'Browsing',spotify_scroll:'Scrolling'});
export const spotifyCueNotes = Object.freeze({
 spotify_scroll:'An upload-heavy Spotify client exchange or successive requests for cover art. Opening a page can also match.',
 spotify_browse:'A fresh Spotify image or content request followed by a download. Scrolling and prefetching can also match.',
 spotify_control:'A two-way Spotify client exchange or a recorded playback pattern. Play, pause, skip, seek and navigation can produce similar traffic.',
 spotify_loading:'Fresh incoming payload on verified Spotify connections, at least 32 KiB in the last second. This describes transfer activity, not audible playback.',
 spotify_strength:'Verified Spotify activity from 0–100, with separate upload/download scales and a short release. It is not a measured swipe speed. Cross-phone accuracy still needs physical validation.'
});
const kinds={spotify_scroll:'list_scroll_like',spotify_browse:'browse_like',spotify_control:'control_like'};
export function spotifyActionsReady(data,running) {
 const v=data?.spotify_actions, now=data?.now_ms;
 return !!(running && data?.stream_id && ['active','held','waiting'].includes(data.state) &&
   data.capture_health?.capture_ready!==false && data.reader_recovery?.state!=='recovering' &&
   v?.schema==='spotify-actions-v1' && v.available===true && v.actions_provisional===true &&
   Number.isFinite(now) && Number.isFinite(v.sample_ms) && now>=v.sample_ms && now-v.sample_ms<=750 &&
   Number.isInteger(v.strength) && v.strength>=0 && v.strength<=100);
}
export function validSpotifyAction(e,kind,sample) {
 return e?.kind===kind && e.provisional===true && Number.isSafeInteger(e.id) && e.id>0 &&
   Number.isFinite(e.start_ms) && Number.isFinite(e.matched_ms) && Number.isFinite(e.emitted_ms) &&
   e.start_ms<=e.matched_ms && e.matched_ms<=e.emitted_ms && e.emitted_ms<=sample &&
   Number.isInteger(e.strength) && e.strength>0 && e.strength<=100;
}
const validEvent=validSpotifyAction;
// A Patch frame can arrive after the brief lamp has gone out. The receiver
// retains the same event ID in its history, scoped to this phone and stream.
export function recentSpotifyControls(data) {
 const v=data.spotify_actions;
 return (v.events ?? [v.cues?.control_like]).filter(e=>validEvent(e,'control_like',v.sample_ms) &&
   data.now_ms-e.emitted_ms<2500);
}
export function recentSpotifyNavigation(data) {
 const v=data.spotify_actions;
 const events=v.events ?? [v.cues?.list_scroll_like,v.cues?.browse_like];
 return events.filter(e=>['list_scroll_like','browse_like'].includes(e?.kind) &&
   validEvent(e,e.kind,v.sample_ms) && data.now_ms-e.emitted_ms<4000);
}
export function spotifyTrafficReadings(data,running) {
 const v=data?.spotify_actions,now=data?.now_ms,since=data?.patchCueSince??-Infinity;
 const empty=()=>Object.fromEntries(Object.entries(spotifyCueNotes).map(([k,title])=>
  [k,{available:false,on:false,strength:null,detail:v?'Waiting':'Restart Mind Your Own Traffic to load rules',title}]));
 if(!spotifyActionsReady(data,running)) return empty();
 const fresh=(t,ttl)=>Number.isFinite(t)&&t>since&&t<=v.sample_ms&&now>=t&&now-t<ttl;
 const out={};
 for(const [key,kind] of Object.entries(kinds)){
  const e=v.cues?.[kind] ?? v.events?.findLast(event=>event.kind===kind);
  const on=!!(validEvent(e,kind,v.sample_ms)&&fresh(e.emitted_ms,1500));
  out[key]={available:true,on,event:on?e:null,strength:on?e.strength:0,detail:on?'Possible':'',title:spotifyCueNotes[key]};
 }
 const active=v.strength>0&&fresh(v.matched_ms,350);
 out.spotify_strength={available:true,on:active,strength:active?v.strength:0,detail:active?'Active':'Quiet',title:spotifyCueNotes.spotify_strength};
 const load=v.loading===true&&fresh(v.loading_ms,350)&&Number.isSafeInteger(v.down_bytes_1s)&&v.down_bytes_1s>=32768;
 out.spotify_loading={available:true,on:load,detail:load?'↓ '+Math.round(v.down_bytes_1s/1000)+' kB/s':'',title:spotifyCueNotes.spotify_loading};
 return out;
}

export class SpotifyActivityMeter {
 update(data,running,app){
  const readings=spotifyTrafficReadings(data,running),meter=readings.spotify_strength,now=data?.now_ms;
  if(!meter.available||data?.stream_id!==this.stream||now<this.clock)this.lastMatch=null;
  if(meter.on)this.lastMatch=data.spotify_actions.matched_ms;
  this.stream=data?.stream_id;this.clock=now;
  const recent=this.lastMatch!=null&&now>=this.lastMatch&&now-this.lastMatch<=2400;
  return {...meter,readings,visible:app==='spotify'||meter.available&&recent};
 }
}
