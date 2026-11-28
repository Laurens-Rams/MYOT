import {eventEvidence,stateEvidence} from './evidence-text.js';
import {CIRCLE_HISTORY_MS} from './circle-time.js';
import {CUE_LABELS,isMainCue} from './cue-labels.js';
// Mind Your Own Traffic's receiver supplies the discrete events. Its Patch model supplies
// the context-dependent lamps. This viewer only retains and places their readings.
import {PatchCueContext} from '../patch-input.js';
import {PatchCueReadings} from '../patch-cue-lights.js';
import {CHAT_KINDS} from '../chat-clue-model.js';
import {INSTAGRAM_DM_KINDS} from '../instagram-dm-model.js';
import {voiceKey} from '../voice-note-model.js';
import {voiceInterruption,suppressedWhatsAppAction} from '../whatsapp-action-guard.js';
import {openingSuppressed,openingWindows} from '../app-opening-policy.js';
import {contextualWhatsAppSend,observedWhatsAppMedia} from '../whatsapp-handover.js';
import {mapsTrafficReadings} from '../maps-activity-model.js';
import {instagramFeedControl} from '../instagram-activity-model.js';
import {spotifyActionLabels,spotifyTrafficReadings} from '../spotify-activity-model.js';
import {AudioTrace,VideoTrace,ACTIVITY_DEFAULTS} from '../phone-activity-model.js';

const notation=Object.fromEntries(Object.entries({text_send:4,photo_like_send:4,media_upload:4,send:4,receive:3,
  typing_pulse:2,typing:2,send_candidate:3,voice_note_recording_pulse:3,voice_note_pause_pulse:3,
  call:1,audio:1,video:1,call_answered:4,video_call_answered:4,feed:1,downloads:0,maps_typing:2,maps_search:2,
  maps_voice:2,maps_loading:1,maps_exchanges:0,maps_strength:0,spotify_scroll:2,spotify_browse:2,spotify_control:2,spotify_loading:1,spotify_strength:0}).map(([kind,priority])=>[kind,['',CUE_LABELS[kind],priority]]));
const stateKinds = ['call','audio','video','feed','downloads'];
const voiceKinds = ['voice_note_recording_pulse','voice_note_pause_pulse'];
const settings = ACTIVITY_DEFAULTS;

export class ActionHistory {
  constructor() {
    this.context = new PatchCueContext();
    this.readings = new PatchCueReadings();
    this.audio = new AudioTrace();
    this.video = new VideoTrace();
    this.states = [];
    this.lit = new Set();
    this.events = [];
    this.retained = new Map();
    this.diagnostics = new Map();
  }
  retain(now) {
    if(Number.isFinite(now)){
      for(const [key,event] of this.retained)if(event.time<now-CIRCLE_HISTORY_MS)this.retained.delete(key);
      this.states=this.states.filter(c=>(c.until??c.time)>=now-CIRCLE_HISTORY_MS);
    }
    this.events=[...new Map([...this.retained.values(),...this.states].map(e=>[e.key,e])).values()].sort((a,b)=>a.time-b.time);
  }
  pause(now=this.last) {
    this.available=false;this.app=null;this.lit.clear();this.readings=new PatchCueReadings();
    for(const state of this.states)state.active=false;
    this.retain(now);
  }
  update(reading, data=reading.data) {
    const now=data?.now_ms,epoch=data?.stream_id?data.stream_id+'/'+(data.chat_clues?.resets??0):null;
    // A real source reset invalidates history; a temporary missing reading does not.
    if(epoch&&(this.epoch!==epoch||now<this.last)){this.retained.clear();this.diagnostics.clear();this.states=[];this.lit.clear();}
    if(epoch)this.epoch=epoch;
    const bin=data?.bins?.at(-1);
    const age=data?.now_ms-bin?.t;
    // The router can decode a phone that has no assigned musical track.
    // Chat event ownership comes from the phone's decoder. Contextual lamps
    // still use the displayed Patch app and its original context gates.
    this.available = !!(data?.stream_id && ['active','held','waiting'].includes(data.state) &&
      data.reader_recovery?.state!=='recovering' && data.capture_health?.capture_ready!==false &&
      bin && bin.state!=='unavailable' && Number.isFinite(bin.up) && Number.isFinite(bin.down) &&
      age>=0 && age<=1500);
    const app=reading.measured ? reading.displayApp : null;
    const safe = this.context.update(reading);
    if (!this.available) {
      this.pause(now);
      return;
    }
    let since=bin.t;
    for (let i=data.bins.length-1; i>=0 && data.bins[i].t===since && data.bins[i].state!=='unavailable'; i--) since-=250;
    this.since=since;
    const floor=Math.max(since,now-CIRCLE_HISTORY_MS), clues=(reading.viewerData??data).chat_clues;
    const discrete = [];
    for(const [key,d]of this.diagnostics)if(d.time<floor)this.diagnostics.delete(key);
    const rejected=data.chat_clues?.typing_evidence?.last_filter;
    if(rejected?.reason==='Background pair filtered'&&rejected.emitted_ms>=floor&&rejected.emitted_ms<=now){
      const key='withheld/'+rejected.packet+'/'+rejected.start_ms;
      this.diagnostics.set(key,{key,service:'whatsapp',kind:'withheld',label:'Typing withheld',priority:0,
        time:rejected.emitted_ms,started:rejected.start_ms,flow:rejected.message_flow,
        packetIds:[rejected.packet].filter(Number.isSafeInteger),amounts:[],evidenceOnly:true,
        evidence:{rule:rejected.rule_revision,unit:rejected.evidence_source==='encrypted_record'?'encrypted record':'payload group',
          sizes:rejected.sizes,relationship:'Background pair · typing withheld'},rawEvidence:structuredClone(rejected)});
    }
    for(const w of openingWindows(reading.viewerData)){
      if(w.entered<floor||w.entered>now)continue;
      const key='opening/'+w.app+'/'+w.entered;
      this.diagnostics.set(key,{key,service:w.app,kind:'withheld',label:'Opening guard',priority:0,
        time:w.entered,packetIds:[],amounts:[],evidenceOnly:true,
        evidence:{rule:'app-opening-policy',relationship:'Entry traffic excluded from action cues'},rawEvidence:structuredClone(w)});
    }
    const collect = (service,event) => {
      if (!Number.isSafeInteger(event.id) || !Number.isFinite(event.start_ms) || !Number.isFinite(event.emitted_ms) ||
          event.start_ms<since || event.start_ms>event.emitted_ms || event.emitted_ms<floor || event.emitted_ms>now) return;
      const definition=notation[event.kind];
      if(!definition || event.kind==='send_candidate'&&!contextualWhatsAppSend(event)||event.kind==='media_upload'&&!observedWhatsAppMedia(event))return;
      const [icon,,priority]=definition,label=CUE_LABELS[event.kind];
      const packetIds=[event.outgoing_packet,event.packet,event.reply_packet,...(event.evidence?.packet_ids||[])].filter(Number.isSafeInteger);
      const amounts=[['Outgoing exchange',event.exchange_bytes],['Upload',event.upload_bytes],
        ['Outgoing group',event.outgoing_bytes],['Incoming group',event.incoming_bytes],['Encrypted record',event.bytes]]
        .filter(([,amount])=>Number.isFinite(amount));
      discrete.push({key:[service,event.kind,event.id,event.emitted_ms].join('/'),service,kind:event.kind,
        icon,label,priority,time:event.emitted_ms,started:event.start_ms,packetIds:[...new Set(packetIds)],
        flow:event.message_flow,amounts,evidence:eventEvidence(event),rawEvidence:structuredClone(event),characterEstimateEligible:event.character_estimate_eligible!==false,
        sourceKey:voiceKey(event),packet:event.packet,supportsPacket:event.supports_packet,interruptedAt:event.interrupted_ms,interruptionReason:event.interruption_reason,
        detail:voiceKinds.includes(event.kind)?'Inferred encrypted-record pattern. Exact recording start and final ending are not observed.':
          event.kind==='send_candidate'?'Context-supported send-like exchange; message contents and character count are unavailable.':
          event.kind==='media_upload'?'Observed outgoing WhatsApp media bytes; photo, video, voice note and file types are not distinguished.':undefined});
    };
    const policy=reading.viewerData?.whatsapp_guard??data.whatsapp_guard;
    if (clues?.usable) {
      const voice=clues.voice_note_evidence;
      const validVoice=voice?.schema==='voice-note-clues-v1';
      const reclassified=new Set((validVoice ? voice.reclassified_typing || [] : []).map(voiceKey));
      const visibleTyping=new Set((clues.events||[]).filter(e=>e.kind==='typing_pulse').map(voiceKey));
      for(const event of data.chat_clues?.events||[])if(event.kind==='typing_pulse'&&!visibleTyping.has(voiceKey(event)))reclassified.add(voiceKey(event));
      for(const [key,event]of this.retained)if(event.kind==='typing_pulse'&&reclassified.has(event.sourceKey))this.retained.delete(key);
      for (const e of clues.events || []) if (CHAT_KINDS.includes(e.kind) &&
        !(e.kind==='typing_pulse' && reclassified.has(voiceKey(e)))) collect('whatsapp',e);
      for (const e of policy?.callOutcomes?.events??[]) collect('whatsapp',e);
      if (validVoice) for (const e of voice.events || []) if (voiceKinds.includes(e.kind)) collect('whatsapp',e);
      const ig=clues.instagram_dm_evidence;
      if (ig?.usable) for (const e of ig.events || []) if (INSTAGRAM_DM_KINDS.includes(e.kind)) collect('instagram',e);
    }
    // A completed cue remains inspectable for the turn even when it leaves the
    // receiver's short event list or a brief outage. Only explicit source resets,
    // reclassification and history expiry remove previously observed evidence.
    for(const event of discrete)this.retained.set(event.key,event);
    for(const [key,event]of this.retained)if(event.service==='instagram'&&
      openingSuppressed(reading.viewerData,'instagram',event.started,event.time))this.retained.delete(key);
    for(const [key,event]of this.retained)if(event.service==='whatsapp'){
      if(event.kind==='send_candidate'&&policy?.callOutcomes?.withheld?.includes(event.rawEvidence.id)){this.retained.delete(key);continue;}
      const source={start_ms:event.started,emitted_ms:event.time};
      if(suppressedWhatsAppAction(source,policy)){this.retained.delete(key);continue;}
      if(event.kind==='voice_note_recording_pulse'){
        const stop=voiceInterruption(source,policy);if(stop){event.interruptedAt=stop.at;event.interruptionReason=stop.reason;}
      }
    }
    for(const [key,event]of this.retained)if(event.time<now-CIRCLE_HISTORY_MS)this.retained.delete(key);
    // A title can be accepted after a sustained feed/Maps lamp first appeared.
    // Remove that opening segment too; keeping it would bypass the cue guard.
    this.states=this.states.filter(event=>!openingSuppressed(reading.viewerData,event.service,event.time));
    for(const event of this.states)for(const w of openingWindows(reading.viewerData,event.service)){
      if(event.time<w.from&&(event.until??event.time)>=w.from){event.until=w.from;event.active=false;}
    }
    // Chat events carry their own service. Sustained lights depend on the
    // currently supported app, exactly as in the Patch panel.
    if (this.app!==app || now-this.last>1500) {
      for(const state of this.states)if(now-this.last>1500||state.kind!=='feed'&&!state.kind.startsWith('maps_')&&!state.kind.startsWith('spotify_'))state.active=false;
      this.lit.clear();this.readings=new PatchCueReadings();
    }
    this.app=app;this.last=now;
    const signals=app==='whatsapp' ? {audio:this.audio.update(safe,true,settings).current,
      video:this.video.update(safe,true,settings).current} : {};
    const lights=this.readings.update(app,safe,true,settings,signals);
    this.states=this.states.filter(c=>(c.until??c.time)>=now-CIRCLE_HISTORY_MS);
    const maps=mapsTrafficReadings(reading.viewerData??data,true),feed=instagramFeedControl(reading.viewerData??data,true,'instagram',-Infinity);
    const readings=[...stateKinds.filter(k=>k!=='feed').map(kind=>({service:app,kind,light:lights[kind]})),
      {service:'instagram',kind:'feed',light:feed},
      ...Object.entries(maps).map(([kind,light])=>({service:'google_maps',kind,light})),
      ...Object.entries(spotifyTrafficReadings(data,true)).map(([kind,light])=>({service:'spotify',kind,light}))];
    for (const {service,kind,light} of readings) {
      if(!notation[kind]||!isMainCue({kind}))continue;
      const current=this.states.findLast(c=>c.service===service&&c.kind===kind&&c.active);
      if (!light?.on) {if(current)current.active=false;this.lit.delete(kind);continue;}
      if (current) {
        if (!Object.hasOwn(spotifyActionLabels,kind) || current.rawEvidence?.id===light.event?.id) {current.until=now;continue;}
        current.active=false;
      }
      this.lit.add(kind);
      const [icon,,priority]=notation[kind],label=CUE_LABELS[kind];
      const lookback=kind==='maps_typing'?4000:kind==='maps_search'?1500:kind==='feed'?1000:
        ['maps_loading','downloads'].includes(kind)?1000:['maps_exchanges','maps_strength'].includes(kind)?500:2000;
      this.states.push({key:[service,kind,now].join('/'),service,kind,icon,label,priority,time:now,
        until:now,active:true,evidence:stateEvidence(service,kind,reading.viewerData??data,light),rawEvidence:light.event?structuredClone(light.event):null,evidenceStart:Math.max(since,now-lookback,...openingWindows(reading.viewerData,service).filter(w=>w.until<=now).map(w=>w.until)),
        detail:[light.detail,light.title,'Dashed links indicate same-service traffic in the reading window; exact supporting packets are not supplied.'].filter(Boolean).join(' · '),packetIds:light.event?.evidence?.packet_ids?.slice()||[],amounts:[]});
    }
    this.retain(now);
  }
}

export function actionPackets(action,groups) {
  if(action.members)return [...new Set(action.members.flatMap(member=>actionPackets(member,groups)))];
  return action.packetIds.map(id=>groups.packetIds.get(id)).filter(p=>{
    if (!p || p[0]>action.time+1 || (action.flow!=null && String(action.flow)!==String(p[2]))) return false;
    const evidence=p[18] || p[17];
    return !evidence?.ambiguous && (!evidence?.service || evidence.service===action.service) &&
      evidence?.basis!=='Conflicting service evidence';
  });
}
