// Read-only display projection. Detection and musical scheduling stay in Airfield.
import {GUITAR_DEFAULTS} from './guitar-model.js';
import {EXHIBITION_PHONE_LIMIT} from './exhibition-capacity.js';
import {APP_INSTRUMENT_MAP} from './app-instrument-map.js';
export function circleFeed(source,graph,names){
 const studio=graph?.graph?.studio||{},bpm=source?.musicClock?.bpm??graph?.music_clock?.bpm??studio.shared?.bpm;
 const guitar={...GUITAR_DEFAULTS,...graph?.graph?.nodes?.find(n=>n.id==='guitar')?.params};
 const guitarMemoryMs=1000*(guitar.gap_s+(guitar.performance_mode==='transform'?guitar.transform_memory_s:guitar.reset_s));
 const devices=source?.wifi?.phones?source.wifi.phones.map(w=>({...((source.devices||[]).find(d=>d.id===w.id)||{id:w.id,name:w.name,track:w.track,admitted:w.track!=null}),wifi:w})):source?.devices||[];
 return {phoneLimit:source?.phone_limit??EXHIBITION_PHONE_LIMIT,state:!source||source.connection_lost||source.running===false?'unavailable':'connected',tempo:Number.isFinite(bpm)&&bpm>=20&&bpm<=300?{schema:'airfield-shared-tempo-v1',bpm}:null,
 joinNetwork:source?.wifi?.connection_setup?.join_code_network||null,
 waitingPhones:devices.filter(d=>d.wifi?.associated&&(d.wifi.waiting_to_rejoin||d.wifi.registered===false||d.wifi.waiting_for_slot)).map(d=>({
  id:d.id,name:d.wifi.name||d.name||'Phone',epoch:d.wifi.association_epoch,
  countdown:d.wifi.return_countdown_s??null,
  manualJoin:!d.wifi.waiting_to_rejoin&&!d.wifi.waiting_for_slot,
  canJoin:!d.wifi.waiting_for_slot&&(!d.wifi.waiting_to_rejoin||!!d.wifi.signal_fresh&&d.wifi.in_range!==false),outside:d.wifi.in_range===false})),
 departedIds:devices.filter(d=>d.wifi&&(d.wifi.associated===false||d.wifi.registered===false||d.wifi.waiting_to_rejoin)).map(d=>d.id),
 instruments:{schema:'circle-instruments-v1',guitarMemoryMs,assignments:studio.assignments||[],names,
 apps:APP_INSTRUMENT_MAP.map(a=>({service:a.service,name:a.name,instrument:studio.activity_map?.[a.key]??a.defaultInstrument??'neutral'})),
 flipped:Array.from({length:5},(_,i)=>graph?.graph?.nodes?.find(n=>n.id===`track-${i+1}`)?.params?.flip_left_right===true)},
 phones:devices.filter(d=>d.wifi?.registered&&!d.wifi.waiting_to_rejoin).slice(0,100).map(d=>{
  const w=d.wifi,a=w.phone_activity||{},network=a.traffic_annotations||{state:'unavailable',rows:[]},detail=a.traffic_detail||{};
  const data={...a,bins:(a.bins||[]).slice(-240),named_connections:(a.named_connections||[]).slice(-256),traffic_annotations:network};
  // Avoid forwarding the large duplicate raw detail: packets use their own bounded cursor.
  delete data.traffic_detail;
  return {id:d.id,participating:!w.waiting_for_slot,name:((w.name_mode||w.name_inferred||w.name_saved)&&w.name)||d.name||w.name||'Phone',nameInferred:!!w.name_inferred,epoch:a.stream_id||'',state:a.state||'waiting',now_ms:a.now_ms||0,associated:!!w.associated,reason:a.reason||'',history_ms:10000,rows:detail.clock==='decoder_availability'?(detail.rows||[]).slice(-10000):[],annotations:network,
   departureCountdown:w.departure_countdown_s??null,
   proximity:w.associated&&w.calibrated&&!w.calibration?.capture&&(w.signal_fresh||w.held)&&Number.isFinite(w.closeness)?{percent:Math.round(w.closeness*100),held:!!w.held}:null,
   spatial:{id:d.id,associated:!!w.associated,association_epoch:w.association_epoch,reception_resets:w.reception_resets,motion:w.motion,csi_spatial:w.csi_spatial,movement_settings:w.movement_settings},recognition:{track:d.track,admitted:!!d.admitted,selection:source.app_selection,data}};
 })};
}
