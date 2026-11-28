import {WhatsAppCueGate} from './whatsapp-live-cues.js';
import {WhatsAppActionGuard,VOICE_NOTE_TIMEOUT_MS} from './whatsapp-action-guard.js';
import {videoSize,videoTiming} from './piano-video.js';
import {musicPermission} from './signal-bridge.js';
const smooth=x=>{const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t);};

// Musical gates over existing receiver evidence, not another activity detector.
// Quiet media gaps may hold the call for 3 s; unavailable input never does.
export class PianoActivityEffects {
 constructor(instrument='piano'){this.instrument=instrument;this.tracks=new Map();}
 clear(){this.tracks.clear();}
 read(state,track,now,enabled=true,options={}){
  const p=musicPermission(state,track,this.instrument),phone=state?.wifi?.phones?.find(x=>x.id===p.device?.id);let data=phone?.phone_activity;
  const clock=data?.now_ms,key=`${p.key}|${p.device?.id}|${data?.stream_id}|${data?.chat_clues?.resets}`;
  let m=this.tracks.get(track);
  if(!m||m.key!==key||clock<m.clock||now<m.at){m={key,clock,changed:now,at:now,audio:-Infinity,video:-Infinity};this.tracks.set(track,m);}
  m.guard??=new WhatsAppActionGuard();data=m.guard.update(data);
  if(clock!==m.clock){m.changed=now;m.clock=clock;}m.at=now;
  const live=!!(enabled&&!p.hard&&p.row?.fresh&&p.row.age_s<(state?.config?.stale_s??8)&&p.device?.admitted&&
   !p.device.simulation&&!state?.simulations?.some(s=>s.track===track)&&!state?.connection_lost&&phone?.associated&&
   data?.stream_id&&Number.isFinite(clock)&&now-m.changed<.9&&['active','held','waiting'].includes(data.state));
  if(!live){m.mediaGate=null;m.videoGesture=null;m.audio=m.video=m.setup=-Infinity;m.recordingAt=null;m.filterAt=now;m.filterFrom=m.filterGoal=0;return {track,identity:key,live:false,recording:false,recordingEffectsGain:0,videoSendEffectsGain:0,videoSendActive:false,call:false,connecting:false,callFilterGain:0,audio:false,video:false};}
  m.mediaGate??=new WhatsAppCueGate();
  const media=m.mediaGate.update(data,live,key,now,options);
  if(media.reset||!options.videoSend)m.videoGesture=null;
  const envelope=g=>{
   if(!g)return 0;
   const elapsed=now-g.at;
   if(elapsed<.45)return g.from+(g.peak-g.from)*smooth(elapsed/.45);
   if(elapsed<g.hold)return g.peak;
   return g.peak*(1-smooth((elapsed-g.hold)/g.tail));
  };
  if(media.cue?.type==='video'){
   const size=videoSize(media.cue.bytes,options),timing=videoTiming(size,options);
   m.videoGesture={at:now,from:envelope(m.videoGesture),peak:.6+.4*size,hold:timing.end+1.1+size,tail:timing.tail};
  }
  const videoSendEffectsGain=envelope(m.videoGesture),videoSendActive=!!(m.videoGesture&&now-m.videoGesture.at<m.videoGesture.hold+m.videoGesture.tail);
  if(!videoSendActive)m.videoGesture=null;
  const voice=data.chat_clues?.voice_note_evidence,last=voice?.last;
  const recording=!!(data.chat_clues?.usable&&voice?.schema==='voice-note-clues-v1'&&voice.state==='recording_like'&&
   last?.kind==='voice_note_recording_pulse'&&Number.isFinite(last.start_ms)&&Number.isFinite(last.emitted_ms)&&
   last.start_ms<=clock&&last.emitted_ms<=clock&&clock-last.start_ms<VOICE_NOTE_TIMEOUT_MS);
  if(!recording)m.recordingAt=null;
  else if(!Number.isFinite(m.recordingAt))m.recordingAt=now;
  // Start when recording is first accepted musically, not at a backdated cue.
  // Renewed recording pulses keep one rise; pause/source loss starts afresh.
  const recordingRise=this.instrument==='piano'?20:8;
  const recordingEffectsGain=recording?smooth((now-m.recordingAt)/recordingRise):0;
  const bin=data.bins?.at(-1),fresh=bin&&Number.isFinite(bin.t)&&bin.t<=clock&&clock-bin.t<=1500&&bin.state!=='unavailable';
  if(bin?.state==='unavailable')m.audio=m.video=-Infinity;
  for(const kind of ['audio','video'])if(fresh&&bin[kind]?.valid===true&&Number.isFinite(bin[kind].mbps)&&bin[kind].mbps>=0)m[kind]=Math.max(m[kind],bin.t);
  const audio=clock-m.audio<3000,video=clock-m.video<3000,call=audio||video;
  // The existing call-related protocol clue can arrive before either media
  // line. Begin colour here, without pretending that a media voice exists.
  const protocol=data.protocol_evidence;
  if(!protocol?.usable||protocol.error||m.setupEpoch!==protocol.epoch)m.setup=-Infinity;
  m.setupEpoch=protocol?.epoch;
  if(protocol?.usable&&!protocol.error)for(const event of protocol.recent||[]){
   if(event.hint==='call_related'&&typeof event.protocol==='string'&&event.protocol.split('.').at(-1)==='WhatsAppCall'&&
    Number.isFinite(event.t)&&event.t<=clock&&clock-event.t<=2000&&
    [event.up,event.down].every(n=>Number.isFinite(n)&&n>=0)&&event.up+event.down>0)m.setup=Math.max(m.setup??-Infinity,event.t);
  }
  const connecting=!call&&clock-m.setup<3000,filterActive=call||connecting;
  const callFilterGain=m.filterGoal===undefined?0:m.filterFrom+(m.filterGoal-m.filterFrom)*smooth((now-m.filterAt)/2);
  if(m.filterGoal!==Number(filterActive)){m.filterFrom=callFilterGain;m.filterGoal=Number(filterActive);m.filterAt=now;}
  return {track,identity:key,live:true,recording,recordingEffectsGain,videoSendEffectsGain,videoSendActive,call,connecting,callFilterGain,audio,video};
 }
}
