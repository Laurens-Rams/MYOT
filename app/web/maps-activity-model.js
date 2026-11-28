// Observed traffic and provisional action hypotheses remain separate.
import {applyAppOpeningGuard} from './app-opening-policy.js';
export const mapsCueNotes = {
  maps_typing:'Provisional: four similar, balanced exchanges establish a typing-like rhythm. Further matching exchanges refresh its pulse immediately, including after a short pause. Opening an empty search bar can send no traffic; packets are not individual keys or words.',
  maps_search:'Provisional: download-heavy Maps traffic after a typing-like rhythm on that connection, or after a recent Google voice-search upload. Cancelling a query then moving the map may overlap. A cached result can be missed.',
  maps_voice:'Provisional: outgoing data to the Google voice-search connection observed in the marked Maps check, following recent Maps traffic. Silent listening also uploads. Other Google apps can share this service; speech and microphone state are not directly observed.',
  maps_load:'Supporting description of incoming Maps traffic: Light below 256 KiB in the last second, Larger at or above it. It describes loading, not map distance or proof of a new area; search results, menus and map movement can overlap.',
  maps_strength:'One activity strength from 0 to 100. A sensitive 100 ms burst response combines with the amount transferred over the last second, so small exchanges respond promptly and bigger or repeated transfers have room to grow. Counts identified Maps uploads/downloads and the associated voice-search upload. Returns to zero after 250 ms without qualifying packets; zero cannot prove the phone is untouched.',
  maps_exchanges:'Substantial outgoing and incoming groups on the same Maps connection. Typing produced this rhythm, but map movement and loading can also produce it. These are not keystrokes or confirmed searches.',
  maps_loading:'At least 64 KiB arrived on identified Maps connections in the last second, with traffic still fresh. Search results, map updates and other loading can overlap. Place taps and directions are not identified.'
};
export const mapsSummaryNotes = {
  exchanges:'The last completed group of outgoing/incoming exchanges on identified Maps connections. The count settles after 750 ms without another exchange. It is not a keystroke count.',
  download:'Incoming payload observed on identified Maps connections, grouped until 750 ms without another qualifying incoming packet. Size includes encrypted transport overhead; duration runs from the first to last observed packet, excluding the quiet wait. This is a traffic burst, not a file size or confirmed search duration.'
};

export function mapsBurstSummary(data,running) {
  data=applyAppOpeningGuard(data);
  const v=data?.maps_activity, empty={exchanges:'',download:''};
  if(!mapsTrafficReadings(data,running).maps_strength.available||v.summary_schema!=='maps-bursts-v1')return empty;
  const valid=r=>r&&Number.isInteger(r.id)&&r.id>0&&
    [r.start_ms,r.end_ms,r.completed_ms].every(Number.isFinite)&&
    r.start_ms<=r.end_ms&&r.completed_ms-r.end_ms>=750&&r.completed_ms<=v.sample_ms;
  const exchange=v.last_exchange_burst, download=v.last_download_burst;
  if(valid(exchange)&&Number.isInteger(exchange.count)&&exchange.count>0)
    empty.exchanges='Last burst · '+exchange.count+(exchange.count===1?' exchange':' exchanges');
  if(valid(download)&&Number.isSafeInteger(download.bytes)&&download.bytes>=65536){
    const size=download.bytes>=1e6?(download.bytes/1e6).toFixed(1)+' MB':Math.round(download.bytes/1e3)+' kB';
    const duration=(download.end_ms-download.start_ms)/1000;
    empty.download='Last download · '+size+' · '+(duration<.1?'<0.1':duration.toFixed(1))+' s';
  }
  return empty;
}
export function mapsTrafficReadings(data,running) {
  data=applyAppOpeningGuard(data);
  const v=data?.maps_activity, now=data?.now_ms;
  const waiting=Object.fromEntries(Object.entries(mapsCueNotes).map(([key,title])=>
    [key,{on:false,available:false,strength:null,detail:'Waiting',title}]));
  if(!running||!data?.stream_id||!['active','held','waiting'].includes(data.state)||
     data.capture_health?.capture_ready===false||data.reader_recovery?.state==='recovering'||
     v?.schema!=='maps-activity-v1'||!Number.isFinite(now)||!Number.isFinite(v.sample_ms)||
     now<v.sample_ms||now-v.sample_ms>750||!['quiet','traffic','exchanges','loading'].includes(v.state)||
     !Number.isInteger(v.strength)||v.strength<0||v.strength>100) return waiting;
  const fresh=Number.isFinite(v.matched_ms)&&v.matched_ms<=v.sample_ms&&now-v.matched_ms>=0&&now-v.matched_ms<250;
  const exchange=Number.isFinite(v.exchange_ms)&&v.exchange_ms<=v.sample_ms&&now-v.exchange_ms>=0&&now-v.exchange_ms<500;
  if(v.strength>0&&!fresh||v.exchanges&&!exchange||v.loading&&(!fresh||v.down_bytes_1s<65536))return waiting;
  const active=v.strength>0;
  const sequence=['maps-sequence-v1','maps-sequence-v2'].includes(v.action_policy)&&v.action_provisional===true;
  const actionFresh=(stamp,ttl)=>Number.isFinite(stamp)&&stamp<=v.sample_ms&&now>=stamp&&now-stamp<ttl;
  const typing=sequence&&v.typing_like===true&&actionFresh(v.typing_ms,500);
  const search=sequence&&v.search_like===true&&v.loading===true&&actionFresh(v.search_ms,250);
  const bounded=n=>Number.isInteger(n)&&n>=0&&n<=100;
  const voiceAvailable=v.voice_policy==='maps-voice-contact-v1'&&bounded(v.voice_strength)&&
    Number.isSafeInteger(v.voice_up_bytes_1s)&&v.voice_up_bytes_1s>=0;
  const voice=voiceAvailable&&v.voice_like===true&&v.voice_strength>0&&actionFresh(v.voice_ms,450);
  const loadAvailable=v.load_policy==='maps-load-volume-v1'&&bounded(v.load_strength)&&
    ['quiet','light','larger'].includes(v.load_band);
  const load=loadAvailable&&v.load_band!=='quiet'&&v.load_strength>0&&actionFresh(v.load_ms,250);
  const pulse=on=>on?{id:v.typing_ms,emitted_ms:v.typing_ms}:null;
  return {
    maps_typing:{available:sequence,on:typing&&!search,event:pulse(typing&&!search),detail:typing&&!search?'Possible':'',title:mapsCueNotes.maps_typing},
    maps_search:{available:sequence,on:search,detail:search?'Possible':'',title:mapsCueNotes.maps_search},
    maps_voice:{available:voiceAvailable,on:voice,strength:voiceAvailable?(voice?v.voice_strength:0):null,detail:voice?'Possible':'',title:mapsCueNotes.maps_voice},
    maps_load:{available:loadAvailable,on:load,strength:loadAvailable?(load?v.load_strength:0):null,detail:load?(v.load_band==='larger'?'Larger':'Light'):loadAvailable?'Quiet':'Waiting',title:mapsCueNotes.maps_load},
    maps_strength:{available:true,on:active,strength:v.strength,detail:active?'Active':'Quiet',title:mapsCueNotes.maps_strength},
    maps_exchanges:{available:true,on:!!v.exchanges,detail:v.exchanges?'Recent':'',title:mapsCueNotes.maps_exchanges},
    maps_loading:{available:true,on:!!v.loading,detail:v.loading?'↓ '+Math.round(v.down_bytes_1s/1000)+' kB/s':'',title:mapsCueNotes.maps_loading}
  };
}

// Fresh Maps traffic remains visible even while another app heading is held.
export class MapsActivityMeter {
  update(data,running,app) {
    const readings=mapsTrafficReadings(data,running), meter=readings.maps_strength;
    const now=data?.now_ms;
    if(!meter.available||data?.stream_id!==this.stream||now<this.clock)this.lastMatch=null;
    if(meter.on||readings.maps_voice.on)this.lastMatch=Math.max(meter.on?data.maps_activity.matched_ms:-Infinity,readings.maps_voice.on?data.maps_activity.voice_ms:-Infinity);
    this.stream=data?.stream_id;this.clock=now;
    const recent=this.lastMatch!=null&&now>=this.lastMatch&&now-this.lastMatch<=2400;
    const action=readings.maps_search.on?'Search-like':readings.maps_voice.on?'Voice search-like':readings.maps_typing.on?'Typing-like':null;
    return {readings,...meter,summary:mapsBurstSummary(data,running),detail:app!=='google_maps'&&action?action:meter.detail,
      visible:app==='google_maps'||meter.available&&recent};
  }
}
