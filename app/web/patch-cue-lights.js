// A fixed set of lamps for each service. The evidence models are shared with Details.
import {el} from './dom.js';
import {ChatCluePreview} from './chat-clue-model.js';
import {OutgoingTrafficMeter} from './outgoing-traffic-model.js';
import {InstagramDMPreview} from './instagram-dm-model.js';
import {InstagramReactionPreview,REACTION_NOTE} from './instagram-reaction-model.js';
import {instagramCueNotes, instagramFeedControl, InstagramFeedMeter, instagramTrafficCues, metaCallCues} from './instagram-activity-model.js';
import {mapsCueNotes, mapsSummaryNotes, MapsActivityMeter, mapsTrafficReadings} from './maps-activity-model.js';
import {playbackReadings} from './spotify-playback.js';
import {spotifyActionLabels, spotifyCueNotes, spotifyTrafficReadings} from './spotify-activity-model.js';

const layouts = {
  whatsapp: ['typing', 'call', 'answer', 'voice', 'audio', 'sent', 'upload', 'outgoing', 'video', 'media'],
  instagram: ['typing', 'sent', 'received', 'reaction', 'share', 'call', 'audio', 'video', 'media', 'downloads', 'feed'],
  google_maps: ['maps_typing','maps_search','maps_voice','maps_strength','maps_load'],
  spotify: [...Object.keys(spotifyActionLabels),'spotify_loading','spotify_strength']
};
const names = {...spotifyActionLabels,spotify_loading:'Loading',spotify_strength:'Activity strength',typing:'Typing', voice:'Voice note', sent:'Sent', received:'Received',reaction:'Like?',share:'Share',
  upload:'Media upload', outgoing:'Outgoing traffic',
  call:'Call-like', answer:'Pickup', media:'Media contact', audio:'Audio', video:'Video', downloads:'Download burst', feed:'Feed motion',
  maps_typing:'Typing-like', maps_search:'Search-like', maps_voice:'Voice search-like', maps_load:'Loading',
  maps_strength:'Traffic', maps_exchanges:'Exchanges', maps_loading:'Loading'};
const descriptions = {
  reaction:REACTION_NOTE,
  share:'Sound preview only. The observed chat exchange also occurred during quiet, so sharing is not detected separately.',
  upload:'An outgoing burst on an observed WhatsApp media connection. Photo, video, voice note and other file types remain unknown.',
  outgoing:'Fresh outgoing phone traffic, whether or not an action is recognised. Type unknown. This light does not confirm that a note was audible.',
  typing:'A pulse of typing-like traffic', voice:'Recording-like and pause/stop-like voice-message pulses',
  sent:'Most recent message-send clue', received:'Incoming-first Instagram DM clue',
  answer:'Inferred from WhatsApp call setup, a chat acknowledgement and fresh call media.',
  call:'WhatsApp call-related protocol evidence', media:'The phone exchanged data with a WhatsApp media server. Photos and voice notes both produced this light. File type and sender are unknown.',
  audio:'Outgoing audio-like call traffic, on the shared 0–100 display scale',
  video:'Change in outgoing video-like traffic, on the shared 0–100 display scale'
};

function eventLight(lane, detail = '') {
  return {on:!!lane?.flash, event:lane?.event, detail};
}

function sendLight(text, photo, candidate) {
  const lane=[text,photo,candidate].filter(l=>l?.event).sort((a,b)=>
    a.event.emitted_ms-b.event.emitted_ms || a.event.id-b.event.id).at(-1);
  if (!lane) return eventLight(null);
  if (lane.event.kind === 'send_candidate') return eventLight(lane, 'Send-like');
  if (lane.event.kind === 'photo_like_send') return eventLight(lane, 'Photo-like');
  return eventLight(lane, lane.characters == null ? 'Text' : '≈' + lane.characters + ' chars');
}

export class PatchCueReadings {
  constructor() {
    this.whatsapp = new ChatCluePreview();
    this.outgoing = new OutgoingTrafficMeter();
    this.instagram = new InstagramDMPreview();
    this.reaction = new InstagramReactionPreview();
  }

  update(app, data, running, settings, signals, feed) {
    if (app === 'spotify') {
      return playbackReadings(data,running,spotifyTrafficReadings(data,running));
    }
    if (app === 'google_maps') return mapsTrafficReadings(data,running);
    if (app === 'instagram') {
      const view = this.instagram.update(data, running, settings);
      const lanes = Object.fromEntries(view.lanes.map(lane => [lane.kind, lane]));
      const message = (lane, key) => {
        const bytes = lane.event?.[key];
        const detail = Number.isFinite(bytes) ? (bytes < 1000 ? bytes + ' B' : (bytes / 1000).toFixed(1) + ' kB') : '';
        return eventLight(lane, detail);
      };
      return {reaction:this.reaction.update(data,running,settings),share:{on:false,available:false,detail:'Preview only'},typing:{...eventLight(lanes.typing), trail:view.pulses}, sent:message(lanes.send, 'outgoing_bytes'),
        received:message(lanes.receive, 'incoming_bytes'), feed:feed??instagramFeedControl(data,running,app), ...instagramTrafficCues(data, running),
        ...metaCallCues(data,running,settings)};
    }
    if (app !== 'whatsapp') return {};
    const view = this.whatsapp.update(data, running, settings);
    const lanes = Object.fromEntries(view.lanes.map(lane => [lane.kind, lane]));
    const voiceDetail = {recording_like:'Rec?', pause_like:'Pause?', ambiguous:'Unclear'}[view.voice.state] ?? '';
    const protocol = data?.protocol_evidence;
    const freshHint = hint => running && protocol?.usable && protocol.recent?.some(event =>
      event.hint === hint && Number.isFinite(event.t) && data.now_ms >= event.t && data.now_ms - event.t <= 2000);
    const signalLight = (signal, showValue) => ({
      on:!!(running && signal?.valid), detail:running && signal?.valid && showValue ? String(Math.round(signal.value)) : ''
    });
    const answer=data?.whatsapp_guard?.callOutcomes?.events?.findLast(e=>e.emitted_ms>(data.patchCueSince??-Infinity)&&
      e.emitted_ms<=data.now_ms&&data.now_ms-e.emitted_ms<=settings.chatFlashSeconds*1000);
    return {typing:{...eventLight(lanes.typing_pulse), trail:view.typing.pulses}, voice:eventLight(lanes.voice_note, voiceDetail),
      answer:{on:!!(running&&answer),detail:running&&answer?(answer.kind==='video_call_answered'?'Video call answered?':'Call answered?'):''},
      sent:sendLight(lanes.text_send, lanes.photo_like_send, lanes.send_candidate),
      upload:eventLight(lanes.media_upload, lanes.media_upload?.event ? `${(lanes.media_upload.event.upload_bytes/1000).toFixed(1)} kB · type unknown` : ''),
      outgoing:this.outgoing.update(data,running),
      call:{on:!!freshHint('call_related')}, media:{on:!!freshHint('media_service_contact')},
      audio:signalLight(signals.audio, settings.audioShowValue), video:signalLight(signals.video, settings.showValue)};
  }
}

export class PatchCueLights {
  constructor() {
    this.root = el('div', {class:'patch-cue-lights', role:'group', 'aria-label':'Activity cues'});
    this.items = new Map();
    this.feedMeter = new InstagramFeedMeter();
    this.mapsMeter = new MapsActivityMeter();
  }

  setApp(app) {
    if (this.app === app && this.items.size) return;
    this.app = app;
    this.root.dataset.app=app??'neutral';
    this.readings = new PatchCueReadings();
    this.items.clear();
    this.root.replaceChildren();
    this.mapsSupport = null;
    this.playbackStatus = null;
    const keys=[...(layouts[app]??[]),...(app==='instagram'?[]:['feed']),...(app==='google_maps'?[]:['maps_strength'])];
    for (const key of keys) {
      const dot = el('i', {class:'cue-light', 'aria-hidden':'true'});
      const value = el('strong', {class:'cue-detail'});
      const meter = ['feed','maps_strength','spotify_strength'].includes(key) ? el('meter',{class:'feed-strength',min:0,max:100,
        'aria-label':key==='feed'?'Feed activity strength out of 100':key==='spotify_strength'?'Spotify activity strength out of 100':'Maps activity strength out of 100'}) : null;
      const trail = key === 'typing' ? el('span', {class:'cue-trail', role:'img',
        'aria-label':'Timing of typing pulses over the last 30 seconds', title:'Typing pulses · last 30 s'}) : null;
      const title = spotifyCueNotes[key] || mapsCueNotes[key] || ((app==='instagram'||key==='feed') && instagramCueNotes[key]) || descriptions[key];
      const name=key==='maps_strength'?(app==='google_maps'?'Activity strength':'Maps activity'):key==='feed' && app!=='instagram'?'Instagram feed':names[key];
      const row = el('div', {class:'patch-cue', 'data-cue':key, role:'group', title},
        dot, el('span', {class:'cue-name'}, name), value, meter, trail);
      this.items.set(key, {row, name, dot, value, meter, trail, lastPulse:null});
      this.root.append(row);
    }
    if(app==='spotify'){
      this.playbackStatus=el('small',{class:'spotify-playback-status',hidden:'',
        title:'Spotify traffic shows verified bytes sent and received in a one-second window. Last exchange shows incoming bytes on the client and dealer connections around a candidate control. The lights show playback matches.'});
      this.root.append(this.playbackStatus);
    }
    if(app==='google_maps'){
      const exchanges=el('p',{title:mapsSummaryNotes.exchanges});
      const download=el('p',{title:mapsSummaryNotes.download});
      const root=el('div',{class:'maps-cue-support',hidden:'','aria-label':'Last observed Maps bursts'},exchanges,download);
      this.mapsSupport={root,exchanges,download};this.root.append(root);
    }
  }

  update(data, running, settings, signals) {
    const feed=this.feedMeter.update(data,running,this.app);
    const maps=this.mapsMeter.update(data,running,this.app);
    const states = this.readings?.update(this.app, data, running, settings, signals,feed) ?? {};
    const now = performance.now();
    const clock = data?.now_ms;
    const epoch = [data?.stream_id, data?.chat_clues?.resets].join('/');
    const continuous = running && this.lastRunning && epoch === this.epoch &&
      clock >= this.clock && clock - this.clock <= 1500;
    let shown = 0;
    for (const [key, item] of this.items) {
      const state = key==='maps_strength'?maps:key==='feed'?feed:states[key];
      const isProtocol = key.startsWith('spotify_') || key.startsWith('maps_') || key === 'call' || key === 'media' || key === 'downloads' || key === 'feed';
      const isSignal = key === 'audio' || key === 'video';
      item.row.hidden = isProtocol ? (!settings.showClues || (key==='feed'&&!feed.visible) || (key==='maps_strength'&&!maps.visible)) : isSignal ?
        !(key === 'audio' ? settings.audioOverlay : settings.overlay) :
        !settings.showChatClues || (key === 'voice' && !settings.showVoiceNotes);
      if (item.row.hidden) continue;
      shown++;
      let detail = state.detail || '';
      if (item.meter) {
        item.meter.hidden = state.strength == null;
        if (state.strength != null) {
          item.meter.value = state.strength;
          detail = key==='maps_strength'&&this.app==='google_maps' ? state.strength+' / 100' : detail+' · '+state.strength;
        }
      }
      item.row.dataset.available = String(state.available !== false);
      if (item.value.textContent !== detail) {
        item.value.textContent = detail;
        item.value.title = detail;
      }
      if (item.trail) {
        const pulses = settings.showTypingPulses ? state.trail : [];
        // Quantise to the small display, while Details retains exact pulse timing.
        const positions = [...new Set(pulses.map(pulse => Math.min(30, Math.max(0, Math.round(30 - pulse.age)))))];
        const signature = positions.join(',');
        if (item.positions !== signature) {
          item.trail.replaceChildren(...positions.map(x => el('i', {style:'left:' + (100*x/30) + '%'})));
          item.positions = signature;
        }
        item.trail.hidden = !settings.showTypingPulses || !positions.length;
      }
      const event = state.event;
      const arrival = continuous && this.app !== this.sampleApp && event &&
        event.emitted_ms > this.clock && event.emitted_ms <= clock;
      if (!continuous || !event) item.until = -Infinity;
      if (arrival) item.until = event.emitted_ms + settings.chatFlashSeconds * 1000;
      const on = state.on || (event && clock < item.until) || false;
      const fresh = continuous && on && (event ? event.id !== item.lastPulse : item.on === false);
      item.lastPulse = on ? event?.id : null;
      item.on = on;
      item.row.dataset.on = String(on);
      const label = [item.name,detail,on ? 'evidence present' : ''].filter(Boolean).join(' · ');
      if (item.row.getAttribute('aria-label') !== label) item.row.setAttribute('aria-label', label);
      // Sustained call signals stay lit. Closely spaced clues share one pulse.
      if (fresh && now >= (item.nextPulse ?? 0) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        item.dot.animate([{boxShadow:'0 0 0 2px var(--patch-blue)'}, {boxShadow:'0 0 0 0 transparent'}], key==='maps_typing'?220:440);
        item.nextPulse = now + (key==='maps_typing'?100:500);
      }
    }
    if(this.playbackStatus){
      const status=running&&settings.showClues ? data?.patchPlaybackStatus || '' : '';
      if(this.playbackStatus.textContent!==status)this.playbackStatus.textContent=status;
      this.playbackStatus.hidden=!status;
    }
    if(this.mapsSupport){
      const {root,exchanges,download}=this.mapsSupport,summary=maps.summary;
      for(const [node,text] of [[exchanges,summary.exchanges],[download,summary.download]]){
        if(node.textContent!==text)node.textContent=text;
        node.hidden=!text;
      }
      root.hidden=!settings.showClues||!summary.exchanges&&!summary.download;
    }
    this.root.hidden = shown === 0;
    this.lastRunning = running;
    this.sampleApp = this.app;
    this.epoch = epoch;
    this.clock = clock;
  }
}
