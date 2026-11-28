// Small, service-specific activity can challenge a volume-led title. These
// are router inferences, never proof that an app is on the phone's screen.
import {validSpotifyAction} from './spotify-activity-model.js';

export function specificAppEvidence(data,since){
 const now=data?.now_ms;
 if(!data?.stream_id||!Number.isFinite(now)||data.capture_health?.capture_ready===false||
  data.reader_recovery?.state==='recovering'||!['active','held','waiting'].includes(data.state))return [];
 // Readers advance between completed 250 ms bins. Validate their timestamps
 // against the decoder clock, not the older end of the last completed bin.
 const fresh=(t,age=750)=>Number.isFinite(t)&&t>since&&t<=now&&now-t<=age;
 const out=[],m=data.maps_activity,f=data.instagram_feed;
 if(f?.schema==='instagram-feed-v1'&&f.state==='scroll_like'&&Number.isFinite(f.strength)&&f.strength>0&&f.strength<=100&&
  fresh(f.sample_ms)&&fresh(f.matched_ms,Math.min(750,f.release_ms??850)))
  out.push({label:'Instagram',t:f.matched_ms,key:'instagram/'+f.matched_ms,action:true});
 if(m?.schema==='maps-activity-v1'&&fresh(m.sample_ms)&&['quiet','traffic','exchanges','loading'].includes(m.state)){
  // An ordered Maps exchange is independent of how much Instagram downloaded.
  const exchange=m.exchanges===true&&fresh(m.exchange_ms,500)&&
   Number.isInteger(m.exchange_count)&&m.exchange_count>0&&
   Number.isFinite(m.up_bytes_1s)&&m.up_bytes_1s>=256&&Number.isFinite(m.down_bytes_1s)&&m.down_bytes_1s>=256;
  const sequence=m.action_provisional===true&&['maps-sequence-v1','maps-sequence-v2'].includes(m.action_policy);
  const typing=exchange&&sequence&&m.typing_like===true&&fresh(m.typing_ms,500);
  const search=sequence&&m.search_like===true&&m.loading===true&&fresh(m.search_ms,500)&&
   m.search_source!=='voice'&&m.down_bytes_1s>=65536;
  if(typing||search||exchange){
   const t=Math.max(typing?m.typing_ms:-Infinity,search?m.search_ms:-Infinity,exchange?m.exchange_ms:-Infinity);
   out.push({label:'Google Maps',t,key:'maps/'+t,action:typing||search,exchange,
    direct:typing||search,reason:typing?'Fresh Maps typing pattern':search?'Fresh Maps search pattern':null});
  }
 }
 const s=data.spotify_actions;
 if(s?.schema==='spotify-actions-v1'&&s.available===true&&s.actions_provisional===true&&fresh(s.sample_ms)){
  for(const [kind,e] of Object.entries(s.cues||{})){
   if(!['control_like','list_scroll_like','browse_like'].includes(kind)||!validSpotifyAction(e,kind,s.sample_ms)||
    typeof e.connection_id!=='string'||!e.connection_id||
    !fresh(e.emitted_ms)||!fresh(e.matched_ms,1500)||e.start_ms<=since||
    !Number.isFinite(e.outgoing_bytes)||!Number.isFinite(e.incoming_bytes))continue;
   const up=e.outgoing_bytes,down=e.incoming_bytes;
   // The current reader already checked named connection ownership and its
   // request/reply pattern. Do not reclassify it using obsolete byte floors.
   // Older readers retain their original qualification contract.
   const current=s.revision==='spotify-actions-v2'&&e.evidence?.rule==='spotify-actions-v2';
   const qualified=current?up>0&&down>0:kind==='control_like'?up>=1024&&down>=1024&&up/down>=.2&&up/down<=4:
    kind==='list_scroll_like'?up>=4096&&down>=64&&down<=up/6:up>=192&&down>=8192;
   if(qualified)out.push({label:'Spotify',t:e.matched_ms,key:`spotify/${s.resets??0}/${kind}/${e.id}`,action:true,
    direct:kind!=='control_like',reason:kind==='browse_like'?'Fresh Spotify browsing pattern':
     kind==='list_scroll_like'?'Fresh Spotify scrolling pattern':null});
  }
 }
 return out.map(e=>({...e,epoch:`${data.stream_id}/${data.chat_clues?.resets??0}/${e.label==='Spotify'?s.resets??0:0}`}));
}

export function competingAppAction(data,primary,now){
 const fresh=t=>Number.isFinite(t)&&t<=now&&now-t<=750;
 if(primary==='Instagram'){
  const f=data.instagram_feed,d=data.chat_clues?.instagram_dm_evidence;
  return f?.schema==='instagram-feed-v1'&&f.state==='scroll_like'&&f.strength>0&&fresh(f.matched_ms)||
   data.chat_clues?.usable&&d?.usable&&d.events?.some(e=>['typing','send'].includes(e.kind)&&fresh(e.emitted_ms));
 }
 if(primary==='WhatsApp'){
  const c=data.chat_clues;
  return c?.usable&&(c.events?.some(e=>['typing_pulse','text_send','send_candidate','photo_like_send','media_upload'].includes(e.kind)&&fresh(e.emitted_ms))||
   c.voice_note_evidence?.state==='recording_like'&&fresh(c.voice_note_evidence.last?.emitted_ms));
 }
 return specificAppEvidence(data,-Infinity).some(e=>e.label===primary&&e.action);
}
