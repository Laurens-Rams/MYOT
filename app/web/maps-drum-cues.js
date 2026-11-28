import {trackDevice} from './track-reading.js';
import {mapsTrafficReadings} from './maps-activity-model.js';
import {applyAppOpeningGuard} from './app-opening-policy.js';

// Reuse the Maps detector shown by Patch. Advance its clock between snapshots
// so a frozen receiver cannot sustain or replay a typing/search cue.
export function mapsDrumCues(state,track,elapsed=0,retainPan=false){
 const device=trackDevice(state??{},track);
 const phone=state?.wifi?.phones?.find(p=>p.id===device?.id);
 const data=applyAppOpeningGuard(phone?.phone_activity);
 if(state?.source?.mode!=='wifi'||!state.running||state.connection_lost||!phone?.associated||!data||!Number.isFinite(elapsed)||elapsed<0)return null;
 const view={...data,now_ms:data.now_ms+elapsed*1000},r=mapsTrafficReadings(view,true);
 // Only the beat-only opening consumes this strength. Keep the normal guarded
 // readings and actions unchanged; validate freshness on the same advancing
 // clock, so frozen snapshots cannot earn hidden progress.
 const original=data.maps_opening_activity??data.maps_activity;
 const opening=data.maps_opening_activity?mapsTrafficReadings({...view,whatsapp_guard:null,maps_activity:original},true):r;
 const openingAction=[original?.typing_ms,original?.search_ms,original?.voice_ms].some(stamp=>Number.isFinite(stamp)&&stamp<=original.sample_ms&&view.now_ms>=stamp&&view.now_ms-stamp<1200);
 const openingStrength=opening.maps_strength.available&&!openingAction&&!opening.maps_typing.on&&!opening.maps_search.on&&!opening.maps_voice.on?opening.maps_strength.strength:0;
 const v=data.maps_activity;
 // Deliver a recently observed event once even if its short display pulse has
 // expired between receiver updates. This does not extend the detector state.
 const inputAvailable=!!(data.stream_id&&['active','held','waiting'].includes(data.state)&&
  data.capture_health?.capture_ready!==false&&data.reader_recovery?.state!=='recovering'&&v?.schema==='maps-activity-v1'&&
  Number.isFinite(view.now_ms)&&Number.isFinite(v.sample_ms)&&view.now_ms>=v.sample_ms&&view.now_ms-v.sample_ms<=750);
 const recent=stamp=>inputAvailable&&Number.isFinite(stamp)&&stamp<=v.sample_ms&&view.now_ms>=stamp&&view.now_ms-stamp<1200;
 // A short positive receiver sample may reach the audio tick just after its
 // 250 ms display pulse. The journey consumes its original timestamp once.
 const latePan=retainPan&&!r.maps_strength.on&&v?.strength>0&&recent(v.matched_ms)&&
  view.now_ms-v.matched_ms<500&&mapsTrafficReadings({...view,now_ms:v.sample_ms},true).maps_strength.on;
 const sequence=['maps-sequence-v1','maps-sequence-v2'].includes(v?.action_policy)&&v?.action_provisional===true;
 return {stream:data.stream_id,inputAvailable,openingStrength,panActive:r.maps_strength.on||latePan,
  typingEvent:sequence&&recent(v.typing_ms)&&!(Number.isFinite(v.search_ms)&&v.search_ms>=v.typing_ms),
  searchEvent:sequence&&recent(v.search_ms),
  voiceEvent:v?.voice_policy==='maps-voice-contact-v1'&&recent(v.voice_ms)&&!(Number.isFinite(v.search_ms)&&v.search_source==='voice'&&v.search_ms>=v.voice_ms),available:r.maps_strength.available||latePan,typing:r.maps_typing.on,search:r.maps_search.on,searchSource:data.maps_activity?.search_source,
  voice:r.maps_voice.on,voiceStamp:data.maps_activity?.voice_ms,voiceRemainingMs:Math.max(0,450-(view.now_ms-data.maps_activity?.voice_ms)),
  loading:r.maps_loading.on,matchedStamp:data.maps_activity?.matched_ms,downBytes:data.maps_activity?.down_bytes_1s,
  typingStamp:data.maps_activity?.typing_ms,searchStamp:data.maps_activity?.search_ms,strength:latePan?v.strength:r.maps_strength.strength};
}
