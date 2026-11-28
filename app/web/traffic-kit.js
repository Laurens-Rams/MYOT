import {retimeEvents} from './drum-distance-tempo.js';
import {PACKET_DRUM_DEFAULTS} from './packet-drum-settings.js';
import {VOICE_PATTERN_DEFAULTS} from './voice-pattern.js';
import {VOICE_EFFECT_DEFAULTS} from './voice-effects-settings.js';
// Deterministic event mapping. No phrase counter, generative model or random draw.
export const KIT_DEFAULTS={...PACKET_DRUM_DEFAULTS,expressive_progression:'original',expressive_reference_gain:1,expressive_reference_width:1,expressive_reference_backing:.28,expressive_reference_depth:.75,expressive_palette:'colours',expressive_upper_step_s:2,expressive_colour:.85,expressive_contrast:.75,expressive_build_s:7,expressive_max_level:4,expressive_minimum:128,expressive_reference:16000,expressive_up_reference:6000,expressive_curve:0.8,expressive_spacing_ms:180,expressive_dense_spacing_ms:320,expressive_presence:0.75,expressive_accent_gain:0.95,expressive_groove_gain:1,expressive_bell_gain:0.8,expressive_tom_gain:0.72,expressive_hat_gain:0.9,expressive_snare_gain:0.85,expressive_tom_tail:0.18,expressive_memory_s:3,expressive_release:"phrase",
 engine:'legacy',timing:'sixteenth',minimum:128,reference:24000,up_reference:8000,curve:.7,retrigger_ms:160,
 down_gain:1,up_gain:.8,kick_gain:1,snare_gain:.85,hat_gain:.65,tom_gain:.7,bass_gain:.18,
 combined_build_s:12,combined_max_level:4,combined_accent_gain:.7,combined_pulse_gain:1,
 combined_response:'mapped',answer_fill_threshold:.65,answer_gap_beats:2,
 probability_idle_beats:2,probability_idle_skip:.2,probability_variation:.35,probability_hold_bars:2,
 probability_lock:false,probability_seed:1701,probability_pulse_gain:1,probability_accent_gain:.85,
 ...VOICE_EFFECT_DEFAULTS,...VOICE_PATTERN_DEFAULTS,
 intro_layer_auto:false,intro_layer_engine:'vrac',intro_reveal_beats:12,intro_reveal_pitch:0,intro_reveal_uncertainty:.7,intro_reveal_spacing:.5,intro_reveal_fragment:.58,intro_reveal_space:.18,
 intro_mode:'layer',intro_layer_drumify:0,intro_layer_pitch:0,intro_pattern:[96,96,98,96,97,96,98,96],intro_repeat_start:4,intro_repeat_end:.25,intro_speed_start:.2,intro_speed_end:.85,
 intro_sample_start:0,intro_sample_end:.5,intro_sample_from:.15,intro_sample_until:.75,
 intro_pitch_start:1,intro_pitch_end:-2,intro_morph_from:.2,intro_morph_until:.85,
 intro_beat_from:.12,intro_beat_until:.65,intro_velocity:90,intro_gate:.9,
 intro_enabled:false,intro_beats:8,intro_gain:.55,intro_seed:1,intro_morph:true,intro_drumify_start:0,intro_drumify_end:1,intro_kick_focus:.85,
 tom_base:48,tom_span:12,tom_tail:.32,bass_tail:.28,down_map:['rim','tom','snare','kick'],up_map:['hat','tom','clap','openhat']};
export const KIT_VOICES={off:'Silent',kick:'Kick',snare:'Snare',clap:'Clap',hat:'Closed hat',openhat:'Open hat',rim:'Rim',lowtom:'Kit low percussion',tom:'Tuned tom',bass:'Deep bass'};
export const kitSettings=p=>({...KIT_DEFAULTS,...p});
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const pad={kick:36,snare:37,clap:41,hat:38,openhat:39,rim:43,lowtom:40};
export const noteName=n=>['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][n%12]+(Math.floor(n/12)-1);
export function kitMapping(direction,bytes,params={},music={}){
 const p=kitSettings(params);if(!Number.isFinite(bytes)||bytes<p.minimum||!['down','up'].includes(direction))return null;
 const strength=clamp((bytes-p.minimum)/((direction==='up'?p.up_reference:p.reference)-p.minimum))**p.curve;
 const band=Math.min(3,Math.floor(strength*4)),voice=p[direction+'_map'][band];
 const group=voice==='kick'?'kick':['hat','openhat'].includes(voice)?'hat':['tom','lowtom'].includes(voice)?'tom':voice==='bass'?'bass':'snare';
 const gain=p[group+'_gain']*p[direction+'_gain'];
 if(voice==='off'||gain<=0)return {voice,strength,band,hits:[]};
 const root=Number.isInteger(music.root)?music.root:0;
 const scale=/major/.test(music.scale||'')?[0,2,4,7,9]:[0,3,5,7,10];
 const pitches=Array.from({length:25},(_,i)=>i).filter(i=>i<=p.tom_span&&scale.includes(i%12));
 const local=clamp(strength*4-band),degree=pitches[Math.min(pitches.length-1,Math.floor(local*pitches.length))];
 const note=voice==='tom'?Math.min(95,p.tom_base+root+degree):voice==='bass'?12+root:pad[voice];
 const velocity=Math.round(clamp((voice==='kick'?84+30*strength:50+45*strength)*gain,1,120));
 const hits=[{type:voice==='tom'?'tone':voice==='bass'?'bass':'note',note,velocity,length:voice==='tom'?p.tom_tail:voice==='bass'?p.bass_tail:.12,kitVoice:voice}];
 // Only a strong received group earns the optional quiet bass body.
 if(direction==='down'&&strength>=.85&&voice!=='bass'&&p.bass_gain>0)hits.push({type:'bass',note:12+root,velocity:Math.round(clamp(100*p.bass_gain*p.down_gain,1,100)),length:p.bass_tail,kitVoice:'bass'});
 return {voice,strength,band,hits};
}
export class TrafficKit {
 constructor(now=0){this.started=now;this.reset();}
 reset(){this.cursor=0;this.queue=new Map();this.lastPlayed=new Map();this.slotCounts=new Map();this.history=[];this.lastHit=-Infinity;this.latest={up:0,down:0};}
 take(sample,now,timing,params={},music={},policy={}){
  const p=kitSettings(params),key=JSON.stringify([p,music.root,music.scale,policy]);
  if(this.key!==key||sample&&this.identity!==sample.identity){const edited=this.key!=null&&this.key!==key;this.reset();if(edited)this.started=now;this.key=key;this.identity=sample?.identity;}
  if(!sample){this.queue.clear();return [];}
  if(this.timing&&(Math.abs(timing.beat-(this.timing.beat+(now-this.timing.at)*this.timing.bpm/60))>.1))this.queue.clear();
  retimeEvents(this.queue.values(),this.timing,timing);
  this.timing={bpm:timing.bpm,beat:timing.beat,at:now};this.simulation=!!sample.simulation;
  for(const e of sample.events||[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||!Number.isFinite(e.up)||!Number.isFinite(e.down)||e.up<0||e.down<0)continue;
   for(const direction of ['down','up']){
    const bytes=e[direction];if(!bytes)continue;this.latest[direction]=bytes;
    const mapped=kitMapping(direction,bytes,p,music);
    const entry={id:e.id,at:e.at,direction,bytes,strength:mapped?.strength||0,voice:mapped?.voice||'off',notes:[],outcome:mapped?.hits.length?'queued':'below threshold / muted'};
    this.history.push(entry);if(!mapped?.hits.length)continue;
    const div=p.timing==='eighth'?2:4,eventBeat=timing.beat+(e.at-now)*timing.bpm/60;
    const at=p.timing==='arrival'?e.at+.1:timing.timeFor(Math.ceil((eventBeat+.1*timing.bpm/60)*div-1e-9)/div);
    if(at<now-.025){entry.outcome='late · skipped';continue;}
    for(const source of mapped.hits){
     const gain=policy.combined?p.combined_accent_gain:1;if(gain<=0){entry.outcome='muted';continue;}
     const hit={...source,velocity:Math.max(1,Math.min(120,Math.round(source.velocity*gain)))};
     const hitAt=policy.combined&&['kick','bass'].includes(hit.kitVoice)?timing.timeFor(Math.ceil(eventBeat+.1*timing.bpm/60-1e-9)):at;
     const qkey=`${Math.round(hitAt*1000)}:${hit.type}:${hit.note}`,prev=this.queue.get(qkey);
     if(prev&&prev.hit.velocity>=hit.velocity){entry.outcome='merged';continue;}
     if(prev)prev.entry.outcome='merged';
     this.queue.set(qkey,{hit,at:hitAt,entry});
    }
   }
  }
  this.history=this.history.filter(e=>now-e.at<10).slice(-96);
  for(const slot of this.slotCounts.keys())if(slot<1000*(now-.1))this.slotCounts.delete(slot);
  const result=[],slotCounts=this.slotCounts,ready=[...this.queue.entries()].filter(([,e])=>e.at<=now+.09).sort((a,b)=>a[1].at-b[1].at||b[1].hit.velocity-a[1].hit.velocity);
  for(const [key,{hit,at,entry}] of ready){
   this.queue.delete(key);
   const family=hit.kitVoice==='tom'?'tom':hit.kitVoice==='bass'?'bass':['hat','openhat'].includes(hit.kitVoice)?'hat':hit.kitVoice;
   const gap=family==='bass'?Math.max(.4,p.retrigger_ms/1000):Math.max(policy.combined?.22:0,p.retrigger_ms/1000);
   const slot=Math.round(at*1000),count=slotCounts.get(slot)||0;
   if(at<now-.025||at-(this.lastPlayed.get(family)??-Infinity)<gap-1e-9||family!=='bass'&&count>=(policy.combined?1:2)){if(entry.outcome!=='scheduled')entry.outcome='rate limited';continue;}
   if(family!=='bass')slotCounts.set(slot,count+1);
   this.lastPlayed.set(family,at);entry.outcome='scheduled';entry.notes.push({voice:hit.kitVoice,note:hit.note,velocity:hit.velocity});
   this.lastHit=at;result.push({...hit,at,cue:true,traffic:true});
  }
  return result;
 }
 status(now){return {simulation:this.simulation,latest:this.latest,history:this.history.filter(e=>now-e.at<10),now};}
}
