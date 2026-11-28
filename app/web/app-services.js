import {SWITCH_DEFAULTS} from './app-switch-settings.js';
import {WhatsAppActionGuard,VOICE_NOTE_TIMEOUT_MS} from './whatsapp-action-guard.js';
import {appQuietWindow} from './app-quiet-policy.js';
import {specificAppEvidence,competingAppAction} from './app-specific-evidence.js';
import {briefWhatsAppExchange, freshWhatsAppActions, incomingWhatsAppLead, quietChatExchange, quietWhatsAppExchange, recentWhatsAppRequest, TypingHandover, whatsappAfterFeed} from './whatsapp-handover.js';

// Public product names for the Patch display. A product's website, background
// tasks and embedded content can all contact these same endpoints.
const domains = {
  'Instagram': ['instagram.com', 'cdninstagram.com'],
  'WhatsApp': ['whatsapp.com', 'whatsapp.net'],
  'YouTube': ['youtube.com'],
  'Spotify': ['spotify.com', 'scdn.co', 'spotifycdn.com'],
  'TikTok': ['tiktok.com', 'tiktokv.com', 'tiktokv.eu', 'tiktokv.us', 'tiktokcdn.com'],
  'Snapchat': ['snapchat.com', 'sc-cdn.net'],
  'Signal': ['signal.org'],
  'Telegram': ['telegram.org'],
  'Discord': ['discord.com', 'discordapp.com', 'discord.media'],
  'Messenger': ['messenger.com'],
  'Reddit': ['reddit.com', 'redditmedia.com', 'redditstatic.com'],
  'Pinterest': ['pinterest.com', 'pinimg.com'],
  'LinkedIn': ['linkedin.com', 'licdn.com'],
  'X': ['x.com', 'twitter.com', 'twimg.com'],
  'Netflix': ['netflix.com', 'nflxvideo.net'],
  'Twitch': ['twitch.tv', 'ttvnw.net'],
  'SoundCloud': ['soundcloud.com', 'sndcdn.com'],
  'Slack': ['slack.com', 'slack-msgs.com', 'slack-files.com'],
  'Zoom': ['zoom.us'],
  'Dropbox': ['dropbox.com', 'dropboxapi.com'],
  'ChatGPT': ['chatgpt.com'],
  'Apple Music': ['music.apple.com'],
};

// Shared providers require a product-specific host. For example, the saved
// Maps trials also contacted googlevideo.com. It cannot name YouTube here.
const exactHosts = {
  'mobilemaps.googleapis.com': 'Google Maps',
  'mobilemaps-pa-gz.googleapis.com': 'Google Maps',
  'streetviewpixels-pa.googleapis.com': 'Google Maps',
  'youtubei.googleapis.com': 'YouTube',
  'mail.google.com': 'Gmail', 'imap.gmail.com': 'Gmail',
  'smtp.gmail.com': 'Gmail', 'gmail.googleapis.com': 'Gmail',
  'drive.google.com': 'Google Drive', 'drive.googleapis.com': 'Google Drive',
  'meet.google.com': 'Google Meet', 'meet.googleapis.com': 'Google Meet',
  'photos.google.com': 'Google Photos',
  'teams.microsoft.com': 'Microsoft Teams', 'teams.live.com': 'Microsoft Teams',
  'outlook.live.com': 'Outlook', 'outlook.office365.com': 'Outlook',
  'chat.openai.com': 'ChatGPT',
};
const byDomain = new Map(Object.entries(domains).flatMap(([label, hosts]) =>
  hosts.map(host => [host, label])));
export const NAMED_SERVICES = Object.freeze([...new Set([...Object.keys(domains), ...Object.values(exactHosts)])]);

export function serviceForHost(value) {
  if (typeof value !== 'string' || value.length > 254) return null;
  const host = value.toLowerCase().replace(/\.$/, '');
  const labels = host.split('.');
  if (host.length > 253 || labels.length < 2 ||
      !labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  if (Object.hasOwn(exactHosts, host)) return exactHosts[host];
  for (let start = 0; start < labels.length - 1; start++) {
    const match = byDomain.get(labels.slice(start).join('.'));
    if (match) return match;
  }
  return null;
}

const RECENT_MS = 4000;
const BIN_MS = 250;
const MAX_SAMPLE_GAP_MS = 1500;
const FRESH_TRAFFIC_MS = 750;
const byteKey = new Map([['Instagram','instagram'], ['WhatsApp','whatsapp'],
  ['Google Maps','google_maps'], ['YouTube','youtube']]);
const receiverTitles = new Set(['Instagram','WhatsApp','Google Maps']);
const typingKey = (data,event) => JSON.stringify([data.stream_id,data.chat_clues?.resets,event.id,
  event.message_flow,event.start_ms,event.emitted_ms]);

function releasedService(data) {
  const idle = data?.inactivity ?? data?.bins?.at(-1)?.inactivity;
  return data?.selected === 'neutral' && ['inactive','return_check','uncertain'].includes(idle?.phase)
    ? [...byteKey].find(([,key]) => key === idle.service)?.[0] ?? null : null;
}

function contactName(names) {
  const handshakes = names.filter(item => Array.isArray(item) && item[0] === 'SNI');
  if (!handshakes.length || handshakes.some(item => item[2] !== false)) return null;
  const labels = new Set(handshakes.map(item => serviceForHost(item[1])));
  return labels.size === 1 ? labels.values().next().value : null;
}

// Only completed, continuously usable bins may supply display evidence.
// Observations in the decoder can arrive ahead of the last checked bin.
function usableSince(bins) {
  let edge = bins.at(-1)?.t;
  for (let i = bins.length - 1; i >= 0; i--) {
    const bin = bins[i];
    if (bin.t !== edge || bin.state === 'unavailable') break;
    edge -= BIN_MS;
  }
  return edge;
}

function freshWhatsAppCall(data, since) {
  const protocol = data.protocol_evidence;
  if (!protocol?.usable || protocol.error) return null;
  let latest = null;
  for (const event of protocol.recent || []) {
    if (event.hint !== 'call_related' || typeof event.protocol !== 'string' ||
        event.protocol.split('.').at(-1) !== 'WhatsAppCall' ||
        !Number.isFinite(event.t) || event.t <= since || event.t > data.now_ms ||
        data.now_ms-event.t > 2000 ||
        ![event.up,event.down].every(n => Number.isFinite(n) && n >= 0) ||
        event.up+event.down <= 0) continue;
    if (!latest || event.t > latest.t) latest = event;
  }
  return latest;
}

// Only these four services have individually attributed byte counts. A missing
// field is different from an observed zero, especially in older snapshots.
function namedVolumes(bins, since) {
  const recent = bins.slice(-8).filter(b => b.t - BIN_MS >= since);
  const totals = new Map();
  for (const [label,key] of byteKey) {
    let up = 0, down = 0, t = -Infinity, observed = false;
    const samples = [];
    for (const bin of recent) {
      const pair = bin.bytes?.[key];
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(n => Number.isFinite(n) && n >= 0)) continue;
      observed = true;
      if (pair[0] + pair[1] === 0) continue;
      up += pair[0]; down += pair[1]; t = bin.t;
      samples.push({t,size:pair[0]+pair[1]});
    }
    if (observed) totals.set(label, {label, t, samples, total:up+down, exchanged:samples.length >= 2 && up > 0 && down > 0});
  }
  return totals;
}

function volumeLeader(totals, primary, fresh, end, prefs) {
  if (primary && !totals.has(primary)) return null;
  if (!primary && fresh.some(e => !totals.has(e.label))) return null;
  const [first,next] = [...totals.values()].sort((a,b) => b.total - a.total);
  if (!first?.exchanged || first.total < prefs.minKiB*1024 ||
      first.total < prefs.leadRatio*(next?.total ?? 0)) return null;
  // A keep-alive after one large transfer must not complete its confirmation.
  const substantial = first.samples.filter(s => s.size >= prefs.minKiB*1024/8);
  const last = substantial.at(-1);
  return substantial.length >= 2 && end-last.t <= 500 ? {label:first.label,t:last.t} : null;
}

export class ServiceContacts {
  constructor() {
    this.names = new Map();
    this.clear();
  }

  clear(needsFresh = false) {
    this.names.clear();
    this.primary = null;
    this.lastRecognised = null;
    this.selectionEvidence=null;
    this.lastTraffic = this.lastContact = -Infinity;
    this.challenger = null;
    this.specificCheck=null;this.specificUsed=new Set();this.selectionFloor=-Infinity;this.specificEntryEnd=-Infinity;this.specificReason='';
    this.ignoredReceiver = null;
    this.started = false;
    this.last = null;
    this.presented = null;
    this.needsFresh = needsFresh;
    this.stream = null;
    this.lastWhatsAppAction = this.lastWhatsAppOpening = -Infinity;
    this.typingHandover = new TypingHandover();
    this.typingEntryEnd = null;
    this.lastSecondaryTyping = -Infinity;
    this.lastReceiver = null;
    this.receiverChangedAt = this.whatsAppVisitAt = -Infinity;
    this.whatsAppExpired = false;
    this.actionPriorityUntil = -Infinity;
    this.lastChatActivity = -Infinity;
    this.whatsAppReentry = null;
    this.whatsAppReason = '';
    this.whatsAppBackground = false;
    // Keep already classified opening pulses through a display gap. Keys include
    // the phone stream and reader reset, so they cannot suppress another visit.
    this.openingTyping ??= new Map();
    this.openingTypingUntil = -Infinity;
    this.actionFloor = -Infinity;
    // Suppressed opening evidence must stay suppressed across a display gap.
    // The guard resets itself on a different decoder epoch or clock rollback.
    this.actionGuard ??= new WhatsAppActionGuard();
    this.now = this.end = this.since = undefined;
  }

  read(data, measured) {
    if (!measured || !data?.stream_id) {
      this.clear(this.needsFresh || !!this.stream);
      return [];
    }
    if (this.last === data) return this.result;
    const now = data.now_ms, bins = data.bins, end = bins.at(-1).t;
    const since = usableSince(bins);
    const recent = Math.max(since, now - RECENT_MS);
    const interrupted = since > this.end || bins.some(b => b.state === 'unavailable' && b.t >= this.end);
    if (data.stream_id !== this.stream || now < this.now || interrupted) {
      this.clear(this.needsFresh || !!this.stream);
      if (this.needsFresh) this.actionFloor = end-BIN_MS;
    }
    this.stream = data.stream_id;
    this.now = now;
    this.end = end;
    this.since = since;
    const seen = new Map();
    function add(label, t, kind) {
      const old = seen.get(label);
      if (!old || (kind === 'traffic' && old.kind === 'contact') || (kind === old.kind && t > old.t))
        seen.set(label, {label, t, kind});
    }

    const annotations = data.traffic_annotations;
    if (annotations?.state === 'available') {
      for (const row of annotations.rows || []) {
        const [, t, seq, direction, protocol, , names, , , delay] = row;
        if (t < since || t >= end || !Number.isFinite(t) || !Number.isSafeInteger(seq) ||
            direction !== 'up' || !['tcp', 'udp'].includes(protocol) ||
            !Number.isFinite(delay) || delay < 0 || delay > 1000 || !Array.isArray(names)) continue;
        const label = contactName(names);
        if (!label) continue;
        const record = this.names.get(seq);
        if (!record) this.names.set(seq, {label, last: t});
        if (t >= recent) add(label, t, 'contact');
      }
    }
    // The receiver supplies only packet-number references for ongoing exchanges.
    // Keep only the product label. The underlying endpoint never enters this cache.
    for (const item of data.named_connections || []) {
      const record = this.names.get(item.packet);
      if (!record) continue;
      if (Number.isFinite(item.up_ms) && Number.isFinite(item.down_ms) &&
          Math.min(item.up_ms, item.down_ms) >= recent && Math.max(item.up_ms, item.down_ms) < end) {
        record.last = Math.max(record.last, item.up_ms, item.down_ms);
        add(record.label, record.last, 'traffic');
      }
    }
    // Fresh per-packet proofs also survive a handshake older than this page.
    // They identify the service, not the foreground screen or button pressed.
    const spotify=data.spotify_activity;
    if(spotify?.usable && spotify.up_bytes>0 && spotify.down_bytes>0 &&
       Number.isFinite(spotify.last_payload_ms) && spotify.last_payload_ms>=recent &&
       spotify.last_payload_ms>=since && spotify.last_payload_ms<end)
      add('Spotify',spotify.last_payload_ms,'traffic');
    for (const [seq, record] of this.names) {
      if (now - record.last > 120000) this.names.delete(seq);
    }
    while (this.names.size > 512) this.names.delete(this.names.keys().next().value);
    // Older receivers already supply per-service YouTube byte totals. Require
    // fresh traffic in both directions across multiple bins on that named service.
    const youtube = bins.filter(b => b.t > recent && b.t - BIN_MS >= since &&
      b.bytes?.youtube?.some(n => n > 0));
    if (youtube.length >= 2 && youtube.some(b => b.bytes.youtube[0] > 0) &&
        youtube.some(b => b.bytes.youtube[1] > 0)) add('YouTube', youtube.at(-1).t, 'traffic');
    this.volumes = namedVolumes(bins, since);
    for (const v of this.volumes.values()) {
      if (v.exchanged && seen.has(v.label)) add(v.label, v.t, 'traffic');
    }
    this.result = [...seen.values()].sort((a,b) => b.t - a.t || a.label.localeCompare(b.label));
    this.last = data;
    return this.result;
  }

  select(label, stamp, kind, receiver, reason=null) {
    this.selectionEvidence={reason:reason||(kind==='contact'?'Connection name':kind==='retained'?'Retained estimate':'Service exchange')};
    if (label === 'WhatsApp' && this.primary !== label && this.lastRecognised?.label !== label) {
      this.whatsAppVisitAt = this.end;
      this.openingTypingUntil = this.end + 1500;
    }
    if (label === 'Instagram' && (this.primary === 'WhatsApp' || this.whatsAppExpired))
      this.typingHandover.returnedToInstagram(this.end);
    this.primary = label;
    this.selectionFloor=this.end;this.specificCheck=null;this.specificReason='';
    // An initial held receiver choice has an identity, but no observed action
    // timestamp. Do not turn the page-load time into its "last seen" age.
    this.lastRecognised = {label, t:kind === 'retained' ? null : stamp};
    this.lastContact = kind === 'contact' ? stamp : -Infinity;
    this.lastTraffic = kind === 'contact' ? -Infinity : stamp;
    this.challenger = null;
    // A receiver which is still outputting the old app must not immediately
    // reclaim the title. Fresh network evidence can still bring that app back.
    this.ignoredReceiver = receiver && label !== receiver ? receiver : null;
  }

  viewerData(data) {
    const clues = data?.chat_clues;
    if (!data || data.stream_id !== this.stream) return data;
    if (!clues || !this.openingTyping.size) return this.actionGuard.update(data,this.view?.displayPrimary);
    const events = (clues.events || []).filter(event => event.kind !== 'typing_pulse' ||
      !this.openingTyping.has(typingKey(data,event)));
    return this.actionGuard.update({...data,chat_clues:{...clues,events}},this.view?.displayPrimary);
  }

  hideOpeningTyping(data, event) {
    this.openingTyping.set(typingKey(data,event),event.emitted_ms);
    while (this.openingTyping.size > 256) this.openingTyping.delete(this.openingTyping.keys().next().value);
    this.openingTypingUntil = -Infinity;
  }

  specificHandover(data,confirmed,previous,prefs){
    const since=Math.max(this.since,this.actionFloor,this.selectionFloor);
    const candidates=specificAppEvidence(data,since).filter(e=>e.label!==this.primary&&!this.specificUsed.has(e.epoch+'/'+e.key));
    const labels=new Set(candidates.map(e=>e.label));
    if(labels.size>1||competingAppAction(data,this.primary,this.now)||
      data.capture_health?.capture_ready===false||data.reader_recovery?.state==='recovering'){
      this.specificCheck=null;return false;
    }
    if(!labels.size){
      // A decoder may emit an action only after its reply grace. A quiet poll
      // does not advance confirmation or erase a still-recent first action.
      if(this.specificCheck&&this.now-this.specificCheck.last>MAX_SAMPLE_GAP_MS)this.specificCheck=null;
      return false;
    }
    // Prefer a qualified action to a later generic exchange of the same app.
    const next=candidates.sort((a,b)=>Number(!!a.direct)-Number(!!b.direct)||a.t-b.t).at(-1);
    // Instagram keeps its existing handover rules, except a return from
    // Spotify. Its fresh feed evidence still vetoes an ambiguous third app.
    if(next.label==='Instagram'&&this.primary!=='Spotify'){this.specificCheck=null;return false;}
    // Maps' receiver selection already qualified a named request/reply pattern.
    // Require a newly changed receiver (or initial view) and fresh exchange.
    const nominated=next.label==='Google Maps'&&next.exchange&&confirmed==='Google Maps'&&
      (!this.started||this.receiverChangedAt>this.selectionFloor&&this.end-this.receiverChangedAt<=1000);
    if(!nominated&&!next.action&&!next.exchange){this.specificCheck=null;return false;}
    let check=this.specificCheck;
    if(!check||check.label!==next.label||check.epoch!==next.epoch||next.t<check.last||next.t-check.last>MAX_SAMPLE_GAP_MS)
      check=this.specificCheck={label:next.label,epoch:next.epoch,first:next.t,last:next.t,key:next.key,count:1};
    else if(check.key!==next.key&&next.t>check.last){check.last=next.t;check.key=next.key;check.count++;}
    // Typing/search already aggregate Maps exchanges; Spotify navigation
    // already has a client request and response. Those need no second action.
    // Generic Maps exchanges and Spotify controls still require distinct
    // source events across the user's confirmation span, never repeated polls.
    if(!nominated&&!next.direct&&(check.count<2||check.last-check.first<prefs.confirmSeconds*1000))return false;
    for(const e of candidates)this.specificUsed.add(e.epoch+'/'+e.key);
    while(this.specificUsed.size>256)this.specificUsed.delete(this.specificUsed.values().next().value);
    this.needsFresh=false;this.select(next.label,next.t,'traffic',previous);
    this.specificEntryEnd=this.end;this.started=true;
    this.specificReason=nominated?'Maps receiver and fresh exchange agree':next.direct?next.reason:`Repeated ${next.label} activity`;
    this.selectionEvidence={reason:nominated?'Named Maps exchange':this.specificReason};
    return true;
  }

  updatePrimary(evidence, confirmed, previous, prefs) {
    const data = this.last;
    const released = releasedService(data);
    if (released && confirmed !== released) {
      // The shared receiver already applied its inactivity grace. A remembered
      // heading or a tiny named keep-alive must not undo that release. Retain
      // the existing display hold; fresh actions and a real volume lead below
      // can still identify activity again.
      if (previous === released) previous = null;
      evidence = evidence.filter(e => e.label !== released);
    }
    if (data.selected !== this.lastReceiver) {
      this.receiverChangedAt = this.lastReceiver ? this.end : -Infinity;
      this.lastReceiver = data.selected;
    }
    const since = Math.max(this.since, this.actionFloor);
    const incumbent=this.primary||this.lastRecognised?.label;
    const fromOther=!!incumbent&&incumbent!=='WhatsApp';
    this.whatsAppBackground=false;
    // Call media can be unclassified in the service byte totals while the
    // phone's separate protocol reader has already identified WhatsAppCall.
    // Renew from that observation's time, never from repeated display polls.
    const call = freshWhatsAppCall(data, since);
    if (call) {
      this.whatsAppExpired = false;
      this.whatsAppReentry = null;
      this.needsFresh = false;
      this.select('WhatsApp', call.t, 'traffic', previous);
      this.whatsAppReason = 'WhatsApp call traffic';
      this.actionPriorityUntil = call.t + 2000;
      this.typingEntryEnd = null;
      this.started = true;
      return;
    }
    let action = null, openingPulse = null;
    for (const event of freshWhatsAppActions(data,since,this.lastWhatsAppAction)) {
      this.lastWhatsAppAction = event.emitted_ms;
      // Keep the immediate, distinct send/upload paths. Small opening-like
      // controls following an incoming record must not steal another app.
      if(fromOther && !['text_send','photo_like_send','media_upload'].includes(event.kind) &&
         incomingWhatsAppLead(data,event.start_ms,since,event.message_flow))continue;
      if (event.kind !== 'typing_pulse') { action = event; continue; }
      const ig = this.volumes.get('Instagram');
      const igActive = ig?.exchanged && ig.total >= prefs.minKiB*1024 &&
        ig.samples.some(s=>s.size>=prefs.minKiB*1024/8 && this.end-s.t<=FRESH_TRAFFIC_MS);
      if (this.typingHandover.observe(event,this.primary,igActive)) {
        if (!action || action.kind === 'typing_pulse') action = event;
        if (!openingPulse && ((this.primary !== 'WhatsApp' && this.lastRecognised?.label !== 'WhatsApp') ||
            (event.emitted_ms >= this.whatsAppVisitAt-BIN_MS && event.emitted_ms <= this.openingTypingUntil)))
          openingPulse = event;
      } else if (this.primary === 'WhatsApp') {
        this.lastChatActivity = Math.max(this.lastChatActivity,event.emitted_ms);
        if (event.emitted_ms >= this.whatsAppVisitAt-BIN_MS && event.emitted_ms <= this.openingTypingUntil)
          this.hideOpeningTyping(data,event);
      } else {
        this.lastSecondaryTyping = event.emitted_ms;
      }
    }
    const request = recentWhatsAppRequest(data, this.since);
    // The guard for background re-entry belongs to the old WhatsApp visit.
    // A later positive Instagram selection starts a new handover.
    if (this.whatsAppExpired && data.state === 'active' && data.selected === 'instagram' && confirmed === 'Instagram') {
      this.whatsAppExpired = false;
      this.whatsAppReentry = null;
    }
    const fromInstagram = this.primary === 'Instagram' ||
      (!this.primary && data.selected === 'neutral' && data.inactivity?.service === 'instagram');
    const openingFloor = Math.max(this.lastWhatsAppOpening,
      this.primary === 'Instagram' ? this.typingHandover.returnedAt : -Infinity);
    const freshOpening = candidate => candidate && candidate.up > Math.max(openingFloor,fromOther?this.selectionFloor:-Infinity) &&
      !incomingWhatsAppLead(data,candidate.up,since,candidate.flow) ? candidate : null;
    const chat = fromOther || fromInstagram || this.whatsAppExpired ? freshOpening(quietChatExchange(data, since)) : null;
    const named = (fromOther||fromInstagram) && !chat ? freshOpening(quietWhatsAppExchange(data, this.names, since)) : null;
    const receiverChanged = data.selected === 'whatsapp' && this.end-this.receiverChangedAt <= 1000;
    const brief = (fromOther||fromInstagram) && !chat && !named ? freshOpening(briefWhatsAppExchange(data, since, receiverChanged)) : null;
    const afterFeed = this.primary === 'Instagram' && !chat && !named && !brief
      ? freshOpening(whatsappAfterFeed(data,since,evidence.find(e=>e.label==='WhatsApp'))) : null;
    const opening = chat ?? named ?? brief ?? afterFeed;
    if (action || opening) {
      const stamp = action ? action.emitted_ms : opening.down;
      if (opening) this.lastWhatsAppOpening = opening.up;
      const reasons = {typing_pulse:'Typing clue', text_send:'Sent text clue', send_candidate:'Send-like exchange',
        media_upload:'WhatsApp media upload',photo_like_send:'Media-send clue',
        voice_note_recording_pulse:'Voice-note clue', voice_note_pause_pulse:'Voice-note clue'};
      this.whatsAppReason = chat ? 'Chat connection active' : action ? reasons[action.kind] :
        named?.corroborated ? 'WhatsApp chat and service reply' : brief?.corroborated ? 'WhatsApp chat and receiver agree' :
        afterFeed ? 'WhatsApp exchange after Instagram quieted' :
        brief ? 'New WhatsApp exchange' : 'WhatsApp request and reply';
      this.whatsAppExpired = false;
      this.whatsAppReentry = null;
      this.needsFresh = false;
      this.select('WhatsApp', stamp, 'traffic', previous, this.whatsAppReason);
      // Opening a chat itself produced a typing-like exchange in the phone
      // controls. It may identify the visit without claiming visible typing.
      // The raw event remains available to the reader and diagnostic inspector.
      if (openingPulse) {
        this.hideOpeningTyping(data,openingPulse);
        if (action === openingPulse) this.whatsAppReason = 'Chat opening clue';
      }
      // Let old Instagram download bins leave the two-second comparison window.
      this.actionPriorityUntil = stamp + 2000;
      this.typingEntryEnd = action?.kind === 'typing_pulse' && !opening ? this.end : null;
      this.lastChatActivity = action || chat || opening?.corroborated ? stamp : -Infinity;
      this.started = true;
      return;
    }
    if(this.specificHandover(data,confirmed,previous,prefs))return;
    // Incoming messages, auto-downloads and acknowledgments can nominate WA
    // and even win the byte comparison. Preserve an established other app
    // unless one of the outgoing action / client-led opening paths above won.
    // The original evidence stays visible in the secondary service list.
    if(fromOther){
      this.whatsAppBackground=confirmed==='WhatsApp'||previous==='WhatsApp'||evidence.some(e=>e.label==='WhatsApp');
      if(confirmed==='WhatsApp')confirmed=null;
      if(previous==='WhatsApp')previous=null;
      evidence=evidence.filter(e=>e.label!=='WhatsApp');
      if(this.challenger?.label==='WhatsApp')this.challenger=null;
    }
    if (this.primary === 'WhatsApp') {
      this.lastTraffic = Math.max(this.lastTraffic, request);
      if (confirmed === 'Instagram' && data.selected === 'instagram' &&
          this.receiverChangedAt > this.whatsAppVisitAt && this.end-this.receiverChangedAt <= 1000) {
        const afterEntry = namedVolumes(data.bins, Math.max(this.since,this.whatsAppVisitAt));
        const leader = volumeLeader(afterEntry,'WhatsApp',evidence,this.end,prefs);
        if (leader?.label === 'Instagram') {
          this.select('Instagram',leader.t,'traffic',previous);
          this.started = true;
          return;
        }
      }
      if (this.now < this.actionPriorityUntil) {
        // Ignore residual feed bytes on entry, but let genuinely new Instagram
        // traffic start its ordinary confirmation even inside the typing hold.
        if (this.typingEntryEnd === null ||
            volumeLeader(namedVolumes(data.bins,this.typingEntryEnd),this.primary,[],this.end,prefs)?.label !== 'Instagram') return;
      }
      const voice = data.chat_clues?.voice_note_evidence;
      const pulse = voice?.last;
      const recentRecording = data.chat_clues?.usable && voice?.state === 'recording_like' &&
        pulse?.kind === 'voice_note_recording_pulse' && pulse.start_ms >= since &&
        pulse.emitted_ms <= this.now && this.now-pulse.start_ms < VOICE_NOTE_TIMEOUT_MS;
      if (recentRecording) this.lastTraffic = Math.max(this.lastTraffic, pulse.emitted_ms);
      if (!recentRecording && this.now>appQuietWindow(this,data,prefs).deadline) {
        this.primary = null;
        this.challenger = null;
        this.whatsAppExpired = true;
      }
    }
    if (this.whatsAppExpired) {
      // The receiver can retain WhatsApp indefinitely, including on Home.
      // Repeated polls and small background replies cannot re-seed the title.
      if (confirmed === 'WhatsApp') confirmed = null;
      if (previous === 'WhatsApp') previous = null;
      evidence = evidence.filter(e => e.label !== 'WhatsApp');
    }
    if ((data.selected === 'neutral' && data.inactivity?.phase === 'inactive') ||
        (!this.primary && this.lastRecognised)) {
      // Tiny background exchanges must not start a new Instagram/Maps title
      // after the reader has explicitly gone inactive. Keep those contacts in
      // the secondary evidence; a real volume lead or new activity can re-enter.
      const dormant = label => ['Instagram','Google Maps'].includes(label) &&
        this.primary !== label && confirmed !== label;
      if (dormant(previous)) previous = null;
      evidence = evidence.filter(e => !dormant(e.label));
    }
    if (this.needsFresh) {
      if (confirmed || evidence.some(e => e.label === previous)) this.needsFresh = false;
      else previous = null;
    }
    if (previous !== this.ignoredReceiver) this.ignoredReceiver = null;
    const accepted = confirmed && confirmed !== this.ignoredReceiver ? confirmed : null;
    const own = evidence.find(e => e.label === this.primary);
    if (this.primary !== 'WhatsApp') {
      if (own?.kind === 'contact') this.lastContact = Math.max(this.lastContact, own.t);
      if (own?.kind === 'traffic') this.lastTraffic = Math.max(this.lastTraffic, own.t);
      if (accepted && accepted === this.primary) this.lastTraffic = Math.max(this.lastTraffic, this.end);
    }
    const hold = prefs.quietSeconds * 1000;
    const expires = Math.max(this.lastTraffic + hold, this.lastContact + Math.min(hold, RECENT_MS));
    const quiet = this.now > expires;
    if (this.now>appQuietWindow(this,data,prefs).deadline && this.primary !== 'WhatsApp' && this.primary !== previous) this.primary = null;

    const fresh = evidence.filter(e => e.kind === 'traffic' && this.end-e.t <= FRESH_TRAFFIC_MS);
    // After an evidence-based switch, old download buckets cannot immediately
    // reclaim the title. Newly arriving competing traffic still qualifies.
    const volumeWindow=this.end-this.specificEntryEnd<2000?
      namedVolumes(data.bins,Math.max(this.since,this.specificEntryEnd)):this.volumes;
    let lead = volumeLeader(volumeWindow, this.primary, fresh, this.end, prefs);
    if(fromOther&&lead?.label==='WhatsApp')lead=null;
    if (this.whatsAppExpired && lead?.label === 'WhatsApp') {
      // Brief closing/sync bursts can be kilobytes. After expiry, require two
      // seconds of new qualifying samples or specific chat evidence to re-enter.
      if (!this.whatsAppReentry || lead.t-this.whatsAppReentry.last > FRESH_TRAFFIC_MS)
        this.whatsAppReentry = {first:lead.t};
      this.whatsAppReentry.last = lead.t;
      if (lead.t-this.whatsAppReentry.first < 2000) lead = null;
      else this.whatsAppExpired = false;
    } else this.whatsAppReentry = null;
    if (lead && lead.label === this.primary) this.lastTraffic = Math.max(this.lastTraffic,lead.t);
    const settling = this.challenger?.receiver && this.challenger.label === previous ? previous : null;
    const receiver = accepted || settling;
    let other = fresh.length === 1 ? fresh[0] : null;
    // For a still-held receiver app, an early switch to another of its three
    // targets needs a measured lead. Small background replies stay secondary.
    if (!quiet && this.primary && this.primary === previous && receiverTitles.has(previous) && receiverTitles.has(other?.label)) other = null;
    const candidate = lead?.label || receiver || other?.label;
    const stamp = lead ? lead.t : receiver ? this.end : other?.t;
    if (!this.primary) {
      const seed = this.started ? null : previous;
      const contact = evidence.length === 1 && this.now-evidence[0].t <= Math.min(hold, RECENT_MS) ? evidence[0] : null;
      if (lead) this.select(lead.label, lead.t, 'traffic', previous,'Traffic lead');
      else if (receiver || seed) this.select(receiver || seed, this.end, receiver ? 'traffic' : 'retained', previous);
      else if (other) this.select(other.label, other.t, 'traffic', previous);
      else if (contact) this.select(contact.label, contact.t, contact.kind, previous);
    } else if (candidate && candidate !== this.primary) {
      let check = this.challenger;
      if (!check || check.label !== candidate || stamp < check.last || stamp-check.last > MAX_SAMPLE_GAP_MS)
        check = this.challenger = {label:candidate, first:stamp};
      check.last = stamp;
      check.receiver = candidate === receiver;
      const oldVolume = this.volumes.get(this.primary);
      if (lead && candidate !== receiver && oldVolume?.exchanged && oldVolume.total >= prefs.minKiB*1024)
        check.contested = true;
      if (check.receiver) check.contested = false;
      check.required = prefs.confirmSeconds * (check.contested ? 2 : 1);
      if (stamp-check.first >= check.required*1000) this.select(candidate, stamp, 'traffic', previous,lead?'Traffic lead':'Sustained service evidence');
    } else {
      this.challenger = null;
    }
    this.started = true;
  }

  presentation(data, measured, {current, previous, instagramContext}, prefs = SWITCH_DEFAULTS) {
    if (measured && data && this.presented === data && this.prefs === prefs) return this.view;
    // Changing the byte thresholds starts a fresh comparison. Timing edits can
    // reuse already observed timestamps without manufacturing another packet.
    if (this.prefs && (this.prefs.minKiB !== prefs.minKiB || this.prefs.leadRatio !== prefs.leadRatio)) this.challenger = null;
    this.prefs = prefs;
    const evidence = this.read(data, measured);
    const confirmed = current || (['DM clue','Meta call','Feed activity'].includes(instagramContext) ? 'Instagram' : null);
    if (measured && data?.stream_id) this.updatePrimary(evidence, confirmed, previous, prefs);
    const primary = measured && !data?.stream_id ? confirmed || previous || null : this.primary;
    if (primary && this.lastRecognised?.label === primary && Number.isFinite(this.lastRecognised.t))
      this.lastRecognised.t = Math.max(this.lastRecognised.t,this.lastTraffic,this.lastContact);
    // Silence expires activity, not knowledge of the last observed service.
    // Show Neutral as the current state; keep history in the supporting line
    // and retain its cue panel/visit memory without rearming old cue events.
    // This memory belongs only to a continuously usable phone stream: read()
    // clears it on a gap, missing input, reader restart or a different phone.
    const remembered = measured && !primary ? this.lastRecognised : null;
    const released = measured && !primary ? releasedService(data) : null;
    const displayPrimary = primary || remembered?.label || null;
    const others = new Set(evidence.map(e => e.label));
    if (measured && this.now-this.lastSecondaryTyping <= 1500) others.add('WhatsApp');
    if (confirmed) others.add(confirmed);
    if (this.challenger) others.add(this.challenger.label);
    others.delete(displayPrimary);
    if (released) others.delete(released);
    const otherNames = [...others].sort();
    const own = evidence.find(e => e.label === primary);
    let caption = '';
    if (otherNames.length) caption = (primary ? 'Also · ' : 'Traffic · ') + otherNames.join(', ');
    else if (primary === 'Instagram' && instagramContext) caption = instagramContext === 'quiet' ? 'Quiet' : instagramContext;
    else if (primary === 'WhatsApp' && this.now < this.actionPriorityUntil) caption = this.whatsAppReason;
    else if (primary && primary === current) caption = 'Service traffic';
    else if (own) caption = own.kind === 'traffic' ? 'Two-way traffic' : 'Service contact';
    else if (primary) caption = 'Last recognised service';
    if(primary && appQuietWindow(this,data,prefs,primary).reading && !otherNames.length)
      caption = 'Reading pause · no fresh app traffic';
    if (remembered) {
      const seconds = Number.isFinite(remembered.t) ? Math.max(0,Math.floor((this.now-remembered.t)/1000)) : null;
      const age = seconds === null ? '' : seconds < 60 ? ` · ${seconds} s ago` : ` · ${Math.floor(seconds/60)} min ago`;
      caption = `Last seen · ${remembered.label}${age}` + (otherNames.length ? ` · Also ${otherNames.join(', ')}` : '');
    } else if (released) caption = `Traffic faded · ${released}` + (otherNames.length ? ` · Also ${otherNames.join(', ')}` : '');
    const details = [own, ...otherNames.map(label => evidence.find(e => e.label === label))]
      .filter(Boolean).map(e => e.label + (e.kind === 'traffic' ? ' · two-way traffic' : ' · connection name'));
    const note = remembered || released ? 'Neutral after activity faded. A quiet app and the Home screen can look alike in traffic.' :
      details.length ? details.join(' / ') + '. A browser or background app can also make these connections.' :
      primary && primary !== previous ? 'Last recognised service. Waiting for fresh traffic.' : '';
    const check = this.challenger;
    const contactOnly = primary && otherNames.find(label => evidence.find(e => e.label === label)?.kind === 'contact');
    const switchStatus = primary === 'WhatsApp' && this.now < this.actionPriorityUntil ? this.whatsAppReason :
      this.specificReason&&this.end-this.specificEntryEnd<2000?this.specificReason:
      check ? `Checking ${check.label} · ${((check.last-check.first)/1000).toFixed(2)} of ${check.required.toFixed(2)} s${check.contested ? ' · both apps busy' : ''}` :
      this.whatsAppBackground && displayPrimary!=='WhatsApp' ? 'WhatsApp traffic · current app kept' :
      primary === 'Instagram' && this.now-this.lastSecondaryTyping <= 1500 ? 'WhatsApp typing pulse · Instagram kept' :
      contactOnly ? `${contactOnly} has a connection name. Waiting for two-way traffic.` :
      otherNames.length && primary ? 'Several services are active. Waiting for a clear lead.' : '';
    const secondaryExchanges = evidence.filter(e => e.kind === 'traffic' && otherNames.includes(e.label));
    // The receiver already attributes these payload bins to WhatsApp. A
    // download on a long-lived connection can precede its reply or arrive
    // without a fresh handshake. This only drives the musical contact layer.
    if(primary&&primary!=='WhatsApp'&&measured&&data?.stream_id){
      const bin=data.bins.slice(-4).reverse().find(b=>{
        const pair=b.bytes?.whatsapp;
        return b.state!=='unavailable'&&b.t-BIN_MS>=this.since&&b.t<=data.now_ms&&data.now_ms-b.t<=FRESH_TRAFFIC_MS&&
          Array.isArray(pair)&&pair.length===2&&pair.every(n=>Number.isFinite(n)&&n>=0)&&pair[1]>=128;
      });
      if(bin&&!secondaryExchanges.some(e=>e.label==='WhatsApp'&&data.now_ms-e.t<=FRESH_TRAFFIC_MS))
        secondaryExchanges.push({label:'WhatsApp',kind:'incoming',t:bin.t});
    }
    this.view = {primary, secondaryExchanges, displayPrimary, remembered:!!remembered, heading:primary || (remembered || released ? 'Neutral' : 'App unknown'), caption,
      selectionEvidence:this.selectionEvidence,keepLegacy:!!primary && primary === previous, switchStatus, note};
    this.presented = measured ? data : null;
    return this.view;
  }
}
