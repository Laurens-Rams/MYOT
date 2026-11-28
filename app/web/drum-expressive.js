// Expressive burst mode: independent tuning, bounded density, repeatable phrases.
import {originalLevel,referenceLevelBar} from './drum-reference-levels.js';
import {fullGrooveBar} from './drum-expressive-pattern.js';
import {FocusedToms} from './drum-focused-bursts.js';
import {kitSettings} from './traffic-kit.js';
import {upperGroove,upperAccent,upperNames} from './drum-expressive-upper.js';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export function expressiveSettings(params={}){
 const k=kitSettings(params),p=Object.fromEntries(Object.entries(k).filter(([key])=>key.startsWith('expressive_')).map(([key,value])=>[key.slice(11),value]));
 return {...p,retrigger_ms:p.spacing_ms,level_minimum:Math.max(384,p.minimum),combined_build_s:p.build_s,combined_max_level:p.max_level,
  memory_s:p.memory_s,tom_base:k.tom_base,tom_span:12,down_gain:k.down_gain,up_gain:k.up_gain};
}
export const labels=['Steady kick','Pocket','Full groove','Driving answer','Breaks and accents',...upperNames];

export function pulseFillGain(near=0,level=0){
  const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
  const approach=smooth(((Number.isFinite(near)?near:0)-.15)/.75);
  const activity=smooth((Number.isFinite(level)?level:0)/4);
  return 1-(1-approach)*(1-activity);
}

function quietPulse(bar,timing,params){
  const p=kitSettings(params),gain=Math.max(0,p.probability_pulse_gain)*Math.max(0,p.kick_gain);
  if(!gain)return [];
  // Cap the strongest kick first so a boosted saved gain cannot flatten
  // all four accents against the velocity ceiling.
  const peak=clamp(112*gain,1,120);
  // Keep the clock positions ready. Intervening kicks gain strength from
  // the current proximity/level immediately before dispatch, not per bar.
  return [112,88,102,92].map((attack,beat)=>({type:'note',note:36,kitVoice:'kick',bar,beat,
    at:timing.timeFor(bar*4+beat),velocity:Math.round(clamp(peak*attack/112,1,120)),length:.14,foundation:true,pulseFill:beat%2===1}));
}

export function grooveBar(bar,level,timing,params={}){
  if(!level)return quietPulse(bar,timing,params);
  const earned=level;level=originalLevel(level,params);
  const p=expressiveSettings(params),phase=((bar%4)+4)%4, beatSeconds=60/timing.bpm;
  let notes=fullGrooveBar(bar,timing.bpm).filter(e=>e.type==='note');
  // Level 2 already delivers the liked phrase after a stronger burst. Levels
  // 3/4 develop that accepted rhythmic direction instead of hiding it at peak.
  if(level===1)notes=notes.filter(e=>e.kitVoice==='kick'?[0,1.5,2.5].includes(e.beat):e.kitVoice==='snare'?[1,3].includes(e.beat):e.kitVoice==='hat'&&e.beat%1===.5);
  const add=(voice,note,beat,velocity,length=.065)=>notes.push({type:'note',kitVoice:voice,note,beat,bar,velocity,length,at:(bar*4+beat)*beatSeconds});
  if(level>=3){
    for(const beat of phase%2?[.25,1.25,2.25]:[.25,1.25])
      if(!notes.some(e=>[38,39].includes(e.note)&&e.beat===beat))add('hat',38,beat,phase%2?64:55);
    if(phase===1){notes=notes.filter(e=>!(e.note===36&&e.beat===1.5));add('kick',36,1.75,94,.10);}
    if(phase===2){const hat=notes.find(e=>e.note===38&&e.beat===2.5);Object.assign(hat,{note:39,kitVoice:'openhat',length:.12,velocity:93});}
  }
  if(level>=4){
    for(const beat of [.75,1.75,2.75,3.75])
      if(!notes.some(e=>[38,39].includes(e.note)&&e.beat===beat))add('hat',38,beat,59);
    if(phase===3){
      // The last beat turns around once every four bars, then resolves.
      notes=notes.filter(e=>!(e.kitVoice==='rim'||[38,39].includes(e.note)&&e.beat>=3.25));
      add('snare',37,3.25,62,.075);add('hat',38,3.5,97);add('snare',37,3.75,81,.075);
    }
  }
  // The two-beat anchor continues into the authored groove. Fill the empty
  // quarter positions as proximity or traffic rises, retaining syncopation.
  for(const [beat,attack] of [[1,88],[2,102],[3,92]])if(!notes.some(e=>e.note===36&&e.beat===beat)){
    add('kick',36,beat,attack,.14);Object.assign(notes.at(-1),{pulseAdded:true,pulseFill:beat%2===1});
  }
  notes=upperGroove(notes,bar,level,p.contrast);
  for(const e of notes){
    const lean=(e.kitVoice==='hat'||e.kitVoice==='openhat')&&Math.round(e.beat*4)%2?.010:0;
    e.at=timing.timeFor(bar*4+e.beat)+lean;e.foundation=true;
    if(level===1)e.velocity=Math.round(e.velocity*.87);
    e.velocity=Math.round(clamp(e.velocity*p.groove_gain,0,120));
  }
  return referenceLevelBar(bar,earned,timing,params,notes.filter(e=>e.velocity>0).sort((a,b)=>a.at-b.at||a.note-b.note));
}

// Phrase completion: immediate colours remain short; backing groove
// lasts through the current bar plus the chosen 1/2 beat tail. It then drops
// one level per bar. Short return retains the earlier quick release.
export class PhraseLevel {
  constructor(now=0){this.started=now;this.clear();}
  get musicalLevel(){return this.level;}
  clear(){this.cursor=0;this.level=0;this.credit=0;this.lastBurst=-Infinity;this.untilBeat=-Infinity;this.lastBeat=null;this.base=1;this.sustained=0;this.progress=0;this.required=0;this.window=0;this.active=true;}
  update(sample,now,timing,beats=2,params={}){
    const p=expressiveSettings(params),lowerCap=Math.min(4,p.combined_max_level),fullBuild=p.combined_build_s+Math.max(0,p.combined_max_level-4)*p.upper_step_s;
    if(this.identity!==undefined&&sample?.identity!==this.identity){this.clear();this.started=now;}
    this.identity=sample?.identity;
    if(this.lastBeat!==null&&timing.beat<this.lastBeat-.1){this.clear();this.started=now;}
    this.lastBeat=timing.beat;
    if(!sample||sample.fresh===false||sample.signalHeld||sample.signalExpired){this.clear();this.started=now;return false;}
    if(now-this.lastBurst>p.memory_s){this.credit=0;this.base=1;}
    for(const e of sample.events||[]){
      if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
      if(!valid(e,now,this.started)||e.up+e.down<p.level_minimum)continue;
      const gap=e.at-this.lastBurst;
      if(gap<0)continue;
      if(gap>p.memory_s)this.credit=0;
      else this.credit=Math.min(fullBuild,this.credit+Math.min(1.2,gap));
      this.lastBurst=e.at;this.base=Math.max(this.base,e.up+e.down>=5000?2:1);
      const lower=this.base+Math.floor((this.credit+1e-8)/p.combined_build_s*(lowerCap-this.base));
      const earned=Math.min(p.combined_max_level,this.credit<p.combined_build_s?lower:lowerCap+Math.floor((this.credit-p.combined_build_s+1e-8)/p.upper_step_s));
      this.level=Math.max(this.level,earned);
      const eventBeat=timing.beat+(e.at-now)*timing.bpm/60;
      this.untilBeat=(p.release==='short'?Math.ceil((eventBeat+.1*timing.bpm/60)*4)/4:Math.ceil(eventBeat/4)*4)+(beats===1?1:2);
    }
    // A two-bar ceiling after last meaningful traffic avoids a long unattended
    // high-level loop. Ordinary signal expiration/mute cancels immediately.
    if(timing.beat>=this.untilBeat&&this.level){if(p.release==='short')this.level=0;else if(this.level>4)this.level=4;else this.level--;this.untilBeat+=4;}
    if(now-this.lastBurst>8*60/timing.bpm)this.level=0;
    this.sustained=this.credit;this.progress=this.credit;this.required=fullBuild;this.window=beats===1?1:2;this.active=true;return false;
  }
}
function valid(e,now,started){return Number.isFinite(e.at)&&e.at>=started&&e.at<=now+.02&&now-e.at<=.35&&Number.isFinite(e.up)&&Number.isFinite(e.down)&&e.up>=0&&e.down>=0;}

export class BurstColours {
  constructor(now=0){this.started=now;this.reset();}
  reset(){this.cursor=0;this.queue=[];this.history=[];this.index=0;this.bandIndex={strong:0,medium:0,light:0};this.lastHit=-Infinity;this.lastVoice={};this.latest={up:0,down:0};this.recent=[];}
  take(sample,now,timing,params={},music={},policy={}){
    if(kitSettings(params).expressive_palette==='focused')return (this.focused??=new FocusedToms(this.started)).take(sample,now,timing,params,music);
    const p=expressiveSettings(params),key=JSON.stringify([p,music.root,music.scale]);
    if(this.key!==undefined&&key!==this.key||this.identity!==undefined&&sample?.identity!==this.identity){this.reset();this.started=now;}
    this.key=key;this.identity=sample?.identity;this.simulation=!!sample?.simulation;
    if(!sample?.identity||sample.fresh===false||sample.signalHeld||sample.signalExpired){this.queue=[];return [];}
    for(const e of sample.events||[]){
      if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
      if(!valid(e,now,this.started))continue;
      for(const d of ['up','down'])if(e[d])this.latest[d]=e[d];
      const choices=['down','up'].map(direction=>({direction,bytes:e[direction],strength:clamp(e[direction]/p[direction==='down'?'reference':'up_reference'])**p.curve})).filter(x=>x.bytes>=p.minimum&&p[x.direction+'_gain']>0);
      choices.sort((a,b)=>b.strength-a.strength);const chosen=choices[0];if(!chosen)continue;
      const at=(Number.isFinite(e.capturedAt)?e.capturedAt:e.at)+.22;
      const record={id:e.id,capturedAt:e.capturedAt??e.at,at:e.at,scheduledAt:at,...chosen,outcome:e.up+e.down>=p.level_minimum?'space kept · builds groove':'space kept',voice:null,notes:[]};this.history.push(record);
      this.recent=this.recent.filter(t=>t>e.at-1);this.recent.push(e.at);
      const density=clamp((this.recent.length-4)/12),spacing=(p.retrigger_ms+(Math.max(p.retrigger_ms,p.dense_spacing_ms)-p.retrigger_ms)*density)/1000;
      if(at<now-.025){record.outcome='late';continue;}
      if(at-this.lastHit<Math.max(.14,spacing)-1e-8)continue;
      const band=chosen.strength>=.58?'strong':chosen.strength>=.18?'medium':'light';
      const sequence=band==='strong'?['bell','tom','bell','snare','bell','openhat','tom','snare']:band==='medium'?['bell','hat','tom','bell','snare','hat','rim','tom']:['hat','rim','hat','hat'];
      let voice=sequence[this.bandIndex[band]%sequence.length];
      const gaps={bell:.60,tom:.48,snare:.36,rim:.24,openhat:.36,hat:.14};
      if(at-(this.lastVoice[voice]??-Infinity)<gaps[voice]-1e-8)voice='hat';
      const gain=p[voice==='openhat'?'hat_gain':voice==='rim'?'snare_gain':voice+'_gain']??1;
      if(gain*p.accent_gain<=0){record.outcome='muted';continue;}
      const strength=chosen.strength;
      const pitchIndex=this.index%4;
      const scale=/major/.test(music.scale||'')?[0,2,4,7,9]:[0,3,5,7,10],root=Number.isInteger(music.root)?clamp(music.root,0,11):0;
      const note=voice==='bell'?clamp(p.tom_base+12+root+scale[[3,1,3,4][pitchIndex]],48,95):voice==='tom'?clamp(p.tom_base+root+scale[[0,3,1,2][pitchIndex]],36,95):{hat:38,openhat:39,snare:37,rim:43}[voice];
      const attack=voice==='bell'?68+26*strength:voice==='tom'?72+22*strength:voice==='snare'?70+22*strength:46+20*p.presence+28*strength;
      let hit={type:voice==='tom'?'tone':voice==='bell'?'bell':'note',kitVoice:voice,note,at,
        velocity:Math.round(clamp(attack*gain*p.accent_gain*p[chosen.direction+'_gain']*(1-.12*density),1,110)),
        length:voice==='tom'?p.tom_tail:voice==='bell'?.25:voice==='openhat'?.12:.065,
        cue:true,traffic:true,sourceId:e.id,capturedAt:record.capturedAt,direction:chosen.direction};
      hit=upperAccent(hit,Math.floor(clamp(policy.level??0,0,8)),Math.floor((timing.beat+(e.at-now)*timing.bpm/60)/4),this.index,p);
      this.queue.push({hit,record});this.lastHit=at;this.lastVoice[voice]=at;this.index++;this.bandIndex[band]++;
      record.voice=hit.kitVoice;record.outcome='queued';
    }
    this.history=this.history.slice(-256);
    const ready=this.queue.filter(x=>x.hit.at<=now+.09);this.queue=this.queue.filter(x=>x.hit.at>now+.09);
    return ready.flatMap(({hit,record})=>{if(hit.at<now-.025){record.outcome='late';return [];}record.outcome='scheduled';record.notes.push({voice:hit.kitVoice,note:hit.note,velocity:hit.velocity,at:hit.at,...(hit.colour?{colour:hit.colour}:{})});return [hit];});
  }
  status(now){return this.focused?this.focused.status(now):{simulation:this.simulation,latest:this.latest,history:this.history.filter(e=>now-e.at<10),now};}
}

export function makeSpace(backing,accents){
  // Each colour removes only close ornaments. Downbeat/backbeat anchors stay.
  let notes=backing.map(e=>({...e})).filter(e=>!accents.some(a=>Math.abs(e.at-a.at)<.09&&
    ([38,39,43].includes(e.note)||e.note===37&&e.velocity<90)));
  const result=[];
  for(const a of accents){
    const same=notes.find(e=>e.type===a.type&&e.note===a.note&&Math.abs(e.at-a.at)<.09);
    if(same){same.velocity=Math.max(same.velocity,a.velocity);same.sourceId=a.sourceId;same.accentMerged=true;}
    else result.push(a);
  }
  return [...notes,...result].sort((a,b)=>a.at-b.at||a.note-b.note);
}

export function bellSamples(sampleRate=48000){
 const out=new Float32Array(Math.round(sampleRate*.36)),frequency=261.626;
 for(let i=0;i<out.length;i++){
  const t=i/sampleRate,attack=Math.min(1,t/.003),end=clamp((.36-t)/.04);
  out[i]=.42*attack*end*(Math.sin(2*Math.PI*frequency*t)*Math.exp(-t/ .085)+.28*Math.sin(2*Math.PI*frequency*2.76*t)*Math.exp(-t/.035)+.1*Math.sin(2*Math.PI*frequency*4.07*t)*Math.exp(-t/.018));
 }
 return out;
}
