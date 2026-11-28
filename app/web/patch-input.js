// Patch reads the receiver snapshot. Musical routing continues to use the runtime.
import {trackDevice} from './track-reading.js';
import {ServiceContacts} from './app-services.js';
import {instagramCallContext,instagramFeedControl,metaCallCues} from './instagram-activity-model.js';
import {APP_NAMES} from './phone-activity.js';
import {applyWhatsAppGuard} from './whatsapp-action-guard.js';
import {vpnObservation} from './vpn-state.js';

const heldPhases = new Set(['checking', 'return_check', 'inactive', 'uncertain', 'unavailable']);
const currentApps = new Set(['whatsapp', 'instagram', 'google_maps', 'spotify']);
const cueApps = new Map([...currentApps].map(id => [APP_NAMES[id], id]));

function instagramDisplayContext(data, measured, idle, previous) {
  if (!measured || (data.selected && data.selected !== 'neutral') || idle?.phase === 'unavailable') return null;
  if (metaCallCues(data,measured).call.on && instagramCallContext(data,previous)) return 'Meta call';
  if (instagramFeedControl(data,measured,'instagram').on) return 'Feed activity';
  const source = data.chat_clues?.instagram_dm_evidence;
  if (!data.chat_clues?.usable || !source?.usable) return null;
  const fresh = source.events?.some(event =>
    (event.kind === 'typing' || event.kind === 'send') && Number.isFinite(event.emitted_ms) &&
    event.emitted_ms <= data.now_ms && data.now_ms - event.emitted_ms <= 1500);
  if (fresh) return 'DM clue';
  return data.selected === 'neutral' && idle?.service === 'instagram' ? 'quiet' : null;
}

export function patchInput(state, track, simulated = false, services = new ServiceContacts(), switchPrefs) {
  const device = trackDevice(state, track);
  const wifi = state.source?.mode === 'wifi';
  const phone = wifi && state.wifi?.phones?.find(item => item.id === device?.id);
  const data = phone?.phone_activity;
  const bin = data?.bins?.at(-1);
  const age = data?.now_ms - bin?.t;
  const measured = !!(state.running && !state.connection_lost && phone?.associated && data?.reader_recovery?.state !== 'recovering' &&
    ['active', 'held', 'waiting'].includes(data?.state) && bin && bin.state !== 'unavailable' &&
    age >= 0 && age <= 1500 && Number.isFinite(bin.up) && Number.isFinite(bin.down));
  const idle = data?.inactivity ?? bin?.inactivity;
  const shared = state.app_selection?.tracks?.find(row => row.track === track && row.phone_id === phone?.id &&
    row.stream_id === data?.stream_id && row.now_ms === data?.now_ms && row.measured === measured);
  const current = measured && data.state === 'active' && !heldPhases.has(idle?.phase);
  const app = current && currentApps.has(data.selected) ? data.selected : null;
  // A held sample can still name the same service. Keep that identity separate
  // from a new app selection and from positive, service-specific cue events.
  const namedApp = measured && currentApps.has(data.selected) &&
    !['inactive','unavailable'].includes(idle?.phase) ? data.selected : null;
  const lastContact=Math.max(services.lastTraffic??-Infinity,services.lastContact??-Infinity);
  const previous=services.stream===data?.stream_id && data?.now_ms-lastContact<=(services.prefs?.quietSeconds??8)*1000
    ? services.primary : null;
  const instagramContext = shared ? shared.instagramContext : instagramDisplayContext(data, measured, idle, previous);
  const legacyApp = namedApp || (instagramContext ? 'instagram' : null);
  const observedVpn = measured && vpnObservation(data);
  const ordinaryView = shared?.serviceView ?? services.presentation(data, measured, {current: APP_NAMES[app],
    previous: APP_NAMES[legacyApp], instagramContext}, switchPrefs);
  const serviceView = observedVpn && !shared ? {...ordinaryView,primary:'VPN',displayPrimary:'VPN',heading:'VPN',caption:observedVpn.protocol,
    // The tunnel owns the foreground. Include every independently named exchange
    // visible to the router, including the service the ordinary view put first.
    secondaryExchanges:services.read(data,measured).filter(e=>e.kind==='traffic'),
    keepLegacy:false,note:observedVpn.protocol+' tunnel observed. Apps inside it are hidden; bursts remain audible.',
    selectionEvidence:{reason:observedVpn.basis}} : ordinaryView;
  const displayApp = cueApps.get(serviceView.displayPrimary ?? serviceView.primary) ?? null;
  let status = '';
  if (state.connection_lost) status = 'Connection lost';
  else if (simulated) status = 'Simulated movement';
  else if (!device) status = 'No phone connected';
  else if (!state.running) status = 'Input stopped';
  else if (state.source?.mode === 'demo') status = 'Simulated input';
  else if (!wifi) status = device.fresh ? '' : 'Signal missing';
  else if (!measured) status = 'Input missing';
  else if (data.traffic?.up === 0 && data.traffic?.down === 0) status = 'Quiet';
  else if (device.wifi?.signal_fresh === false) status = 'Signal missing';
  const autoRoute = state.interaction?.enabled ? state.interaction.routes?.find(row => row.track === track) : null;
  const viewerData = shared ? applyWhatsAppGuard(data?.chat_clues ? {...data,chat_clues:{...data.chat_clues,events:shared.viewerEvents??data.chat_clues.events}} : data,shared.whatsappGuard) : services.viewerData(data);
  return {data, viewerData, measured, app, displayApp, instagramContext, serviceView, status, device, phone, idle, autoRoute};
}

// A switch back to an app must not replay clues from its previous turn on screen.
export class PatchCueContext {
  update({data, viewerData, measured, app, displayApp = app}) {
    data = viewerData ?? data;
    const now = data?.now_ms;
    if (data?.stream_id !== this.stream || now < this.now) {
      this.since = -Infinity;
    } else if (this.now !== undefined && displayApp !== this.app && Number.isFinite(now)) {
      // A clue delivered with the switch can precede this poll's clock.
      this.since = Math.min(this.now, now);
    }
    this.now = now;
    this.stream = data?.stream_id;
    this.app = displayApp;
    if (!measured || !data) return data;
    const clues = data.chat_clues || {};
    const filter = events => (events || []).filter(event => event.emitted_ms > (this.since ?? -Infinity));
    const whatsapp = displayApp === 'whatsapp';
    const instagram = displayApp === 'instagram' && clues.instagram_dm_evidence;
    const voice = whatsapp && clues.voice_note_evidence;
    const protocol = data.protocol_evidence;
    return {...data, patchCueSince:this.since ?? -Infinity, protocol_evidence: protocol && {...protocol, recent: whatsapp ?
      (protocol.recent || []).filter(event => event.t > (this.since ?? -Infinity)) : []}, chat_clues: {...clues,
      usable: clues.usable && (whatsapp || !!instagram),
      events: whatsapp ? filter(clues.events) : [],
      instagram_dm_evidence: instagram ? {...instagram, events: filter(instagram.events)} : undefined,
      instagram_reaction_evidence: displayApp==='instagram'&&clues.instagram_reaction_evidence ?
        {...clues.instagram_reaction_evidence,events:filter(clues.instagram_reaction_evidence.events)} : undefined,
      voice_note_evidence: voice ? {...voice, events: filter(voice.events),
        last: voice.last?.emitted_ms > (this.since ?? -Infinity) ? voice.last : null} : undefined
    }};
  }
}
