// Keep the saved mapping keys used by ActivityRoutes; opening this panel never
// migrates a patch or changes an instrument's sound parameters.
export const APP_INSTRUMENT_MAP=Object.freeze([
 {service:'instagram',key:'instagram_scroll',name:'Instagram'},
 {service:'google_maps',key:'webpage_load',name:'Google Maps'},
 {service:'whatsapp',key:'text_send',name:'WhatsApp'},
 {service:'spotify',key:'spotify',name:'Spotify',defaultInstrument:'bows'},
 {service:'vpn',key:'vpn',name:'VPN',defaultInstrument:'piano'},
]);

export function appMappingPatch(studio,service,instrument){
 const row=APP_INSTRUMENT_MAP.find(row=>row.service===service);
 if(!row)throw new Error('Choose a supported app.');
 return {activity_map:{...studio.activity_map,[row.key]:instrument}};
}
