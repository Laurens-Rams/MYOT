// Presentation/sonification policy only. Entry is inferred from the app title;
// the router does not observe the phone screen. Decoder evidence stays intact.
export const APP_OPENING_MS=Object.freeze({whatsapp:3000,instagram:1500,google_maps:3000});
export const appService=name=>({'WhatsApp':'whatsapp','Instagram':'instagram','Google Maps':'google_maps'}[name]??name);
const inside=(t,w)=>Number.isFinite(t)&&t>=w.from&&t<w.until;
export function openingWindows(data,app){
 const p=data?.whatsapp_guard;
 if(!p||p.epoch!==`${data.stream_id}/${data.chat_clues?.resets??0}`)return [];
 return (p.openingWindows??p.windows?.map(w=>({...w,app:'whatsapp'}))??[]).filter(w=>!app||w.app===app);
}
export const openingSuppressed=(data,app,...times)=>openingWindows(data,app).some(w=>times.some(t=>inside(t,w)));
export const appOpeningActive=data=>openingSuppressed(data,appService(data?.whatsapp_guard?.app??data?.selected),data?.now_ms);

// Apply the same stamped exclusions to the Instagram/Maps visual and musical
// consumers, including late delivery after the timer has elapsed.
export function applyAppOpeningGuard(data){
 if(!data||!openingWindows(data).length)return data;
 const blocked=(app,...times)=>openingSuppressed(data,app,...times);
 const ig=blocked('instagram',data.now_ms),maps=blocked('google_maps',data.now_ms);
 const keep=e=>!blocked('instagram',e.start_ms,e.emitted_ms);
 const clues=data.chat_clues,feed=data.instagram_feed,call=data.meta_call_evidence,v=data.maps_activity;
 const filtered=source=>source&&{...source,events:(source.events||[]).filter(keep)};
 let mapsView=v;
 if(v&&openingWindows(data,'google_maps').length){
  const hide=stamp=>maps||blocked('google_maps',stamp);
  mapsView={...v};
  for(const [stamp,flags] of [['matched_ms',['strength']],['exchange_ms',['exchanges']],['typing_ms',['typing_like']],
   ['search_ms',['search_like']],['voice_ms',['voice_like','voice_strength','voice_up_bytes_1s']],['load_ms',['load_strength']]]){
   if(hide(v[stamp])){mapsView[stamp]=null;for(const flag of flags)mapsView[flag]=typeof v[flag]==='boolean'?false:0;}
  }
  // These are one-second aggregates; withhold an overlapping bucket rather
  // than attributing opening bytes to a later action.
  if(maps||openingWindows(data,'google_maps').some(w=>v.sample_ms>=w.from&&v.sample_ms-1000<w.until)){
   Object.assign(mapsView,{loading:false,load_strength:0,load_band:'quiet',down_bytes_1s:0,up_bytes_1s:0,voice_up_bytes_1s:0});
  }
  for(const k of ['last_exchange_burst','last_download_burst'])if(v[k]&&blocked('google_maps',v[k].start_ms,v[k].end_ms,v[k].completed_ms))mapsView[k]=null;
 }
 return {...data,chat_clues:clues&&{...clues,instagram_dm_evidence:filtered(clues.instagram_dm_evidence),
  instagram_reaction_evidence:filtered(clues.instagram_reaction_evidence)},
  instagram_feed:feed&&(ig||blocked('instagram',feed.matched_ms)?{...feed,state:'quiet',strength:0,matched_ms:null}:feed),
  // Preserve one original Maps reading for silent musical progress only.
  // Reapplying this presentation guard must not replace it with muted data.
  maps_opening_activity:maps?(data.maps_opening_activity?.sample_ms===v?.sample_ms?data.maps_opening_activity:v):null,
  meta_call_evidence:call&&{...call,
   ...(ig||blocked('instagram',call.sample_ms)?{call:false,audio_mbps:0,audio_in_mbps:0,video_mbps:0,video_in_mbps:0}:{}),
   ...(blocked('instagram',call.setup_ms)?{setup:false,setup_ms:null}:{}),
   ...(blocked('instagram',call.path_ms)?{path_ms:null}:{})},maps_activity:mapsView};
}
