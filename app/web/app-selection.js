import {ServiceContacts} from './app-services.js';
import {patchInput} from './patch-input.js';
import {APP_INSTRUMENT_MAP} from './app-instrument-map.js';
import {SWITCH_DEFAULTS} from './app-switch-settings.js';
import {appQuietWindow} from './app-quiet-policy.js';

const byName = new Map(APP_INSTRUMENT_MAP.map(row => [row.name,row]));
const names = Object.fromEntries(APP_INSTRUMENT_MAP.map(row => [row.service,row.name]));

// Report the existing title policy's hold, rather than a second Auto deadline.
// This reads its evidence timestamps; it does not advance them or change a rule.
function quietStatus(input, model, prefs) {
  const name = input.serviceView.primary;
  const last = name || model.lastRecognised?.label || names[input.idle?.service];
  const service = byName.get(last)?.service ?? null;
  const base = {schema:'app-selection-quiet-v1',service,home_observed:false};
  if (!input.measured) return {...base,phase:'unavailable',reason:'Waiting for usable input.'};
  if (!name) return {...base,phase:input.serviceView.heading === 'Neutral' ? 'inactive' : 'off',
    delay_ms:0,remaining_ms:0,reason:input.serviceView.note || 'No current app evidence.'};
  const now = input.data.now_ms;
  let {deadline,delay} = appQuietWindow(model,input.data,prefs,name);
  const idle = input.idle;
  // The title already retains an accepted Instagram/Maps selection until the
  // receiver's quiet check finishes, plus any still-live display evidence.
  if (name !== 'WhatsApp' && names[input.data.selected] === name && idle?.service === service) {
    if (['learning','uncertain','unavailable'].includes(idle.phase)) return {...idle,...base};
    if (['active','checking'].includes(idle.phase) && Number.isFinite(idle.remaining_ms)) {
      deadline = Math.max(deadline,now+idle.remaining_ms);delay = Math.max(delay,idle.delay_ms);
    }
  }
  if (!Number.isFinite(deadline)) return {...base,phase:'learning',reason:'Waiting for a timed activity observation.'};
  const remaining = Math.max(0,deadline-now);
  return {...base,delay_ms:delay,remaining_ms:Math.min(delay,remaining),quiet_ms:Math.max(0,delay-remaining),
    phase:remaining < delay-500 ? 'checking' : 'active',
    reason:'The app name and Auto instrument share this quiet hold. Fresh qualifying activity renews it.'};
}

// One decision per phone and receiver snapshot, shared by Patch, Perform,
// app voices and the audio resolver. Raw receiver data remains unchanged.
export class AppSelection {
  constructor() { this.models=new Map();this.originals=new WeakMap(); }
  update(state, prefs=SWITCH_DEFAULTS) {
    const raw=this.originals.get(state) ?? state;
    if (raw?.source?.mode !== 'wifi') { this.models.clear();return raw; }
    const studio=raw.graph?.graph?.studio;
    if (!studio) return raw;
    const selections=[], routes=[];
    for (let track=1;track<=studio.assignments.length;track++) {
      const device=raw.devices?.find(d=>d.track===track-1 && d.admitted);
      const row=raw.graph.tracks?.find(r=>r.track===track);
      const identity=`${raw.graph.session}|${device?.id}|${row?.generation}|${device?.wifi?.association_epoch}|${device?.wifi?.reception_resets}`;
      let slot=this.models.get(track);
      if (slot?.identity!==identity) { slot={identity,model:new ServiceContacts()};this.models.set(track,slot); }
      const input=patchInput(raw,track,false,slot.model,prefs), name=input.serviceView.primary;
      const mapping=byName.get(name), label=mapping?.service ?? 'neutral';
      const previous=raw.interaction?.routes?.find(r=>r.track===track) ?? {track};
      const automatic=studio.assignments[track-1]==='auto';
      const valid=!!(input.measured && device?.admitted && row?.fresh && raw.source?.state!=='error');
      // Anchor the drum opening to this phone's first recognised Spotify snapshot.
      if(input.measured){
        const {now_ms,stream_id}=input.data;
        if(label!=='spotify')slot.spotifyVisit=null;
        else{
          const visit=slot.spotifyVisit;
          if(!visit||visit.stream!==stream_id||now_ms<visit.last)
            slot.spotifyVisit={stream:stream_id,until:now_ms+3000};
          slot.spotifyVisit.last=now_ms;
        }
      }
      const route={...previous,track,automatic,valid,label:valid?label:'unknown',
        service_name:name,selection_source:'app-title',selection_stream:input.data?.stream_id,
        selection_ms:input.data?.now_ms,mapping_missing:!!name && !mapping,
        instrument:automatic ? (valid && mapping ? studio.activity_map?.[mapping.key] ?? mapping.defaultInstrument ?? 'neutral' : 'neutral') : studio.assignments[track-1],
        inactivity:quietStatus(input,slot.model,prefs),reason:input.serviceView.note || 'Auto follows the displayed app.'};
      if(label==='spotify'&&slot.spotifyVisit)route.spotify_groove_only_until_ms=slot.spotifyVisit.until;
      if(label==='spotify' && route.instrument==='bows'){
        route.reason='Spotify selected. Bowed strings follows the saved phone-traffic burst settings; individual actions are not classified.';
      }else if(label==='spotify'&&route.instrument==='narrator'){
        route.reason='Spotify narrator uses fresh provisional browsing/list/control cues. Exact buttons and playback state remain unknown.';
      }else if(label==='whatsapp'&&route.instrument==='narrator'){
        route.reason='Singing narrator follows fresh chat clues and sustained call changes. Message size and media type remain qualified estimates.';
      }else if(label==='spotify'){
        const signal=input.data?.spotify_activity;
        route.network_burst=valid&&signal?.usable?signal.strength:0;
        route.traffic_bytes=valid&&signal?.usable?signal.up_bytes:0;
        route.reason='Spotify connection traffic. Scroll, Play and Pause are not individually classified.';
      }
      routes.push(route);
      selections.push({track,phone_id:input.phone?.id,stream_id:input.data?.stream_id,now_ms:input.data?.now_ms,
        measured:input.measured,serviceView:input.serviceView,instagramContext:input.instagramContext,
        viewerEvents:input.viewerData?.chat_clues?.events,whatsappGuard:input.viewerData?.whatsapp_guard});
    }
    const result={...raw,app_selection:{schema:'shared-app-selection-v1',tracks:selections},
      wifi:{...raw.wifi,phones:raw.wifi?.phones?.map(phone=>{
        const policy=selections.find(s=>s.phone_id===phone.id)?.whatsappGuard;
        return policy?{...phone,phone_activity:{...phone.phone_activity,whatsapp_guard:policy}}:phone;
      })},
      interaction:raw.interaction?.enabled ? {...raw.interaction,routes} : raw.interaction};
    this.originals.set(result,raw);
    return result;
  }
}
