import {GUITAR_DEFAULTS,clamp,planScroll,guitarDistancePalette,guitarPalette} from './guitar-model.js';
import {SCALE_NOTES} from './piano-scales.js';

const MODES={solo:{rhythm:.28,lead:1,answer:.8},heavy:{rhythm:1.25,lead:.65,answer:.45},layered:{rhythm:.85,lead:.9,answer:1}};
// Role level belongs after the amp: it must control loudness, not saturation.
export function performanceRoleMix(role,params,entry=1){
 const p={...GUITAR_DEFAULTS,...params},mode=MODES[p.performance_mode];
 return mode&&p[role+'_enabled']?p[role+'_level']*mode[role]*entry:0;
}
export function performanceEntry(role,seconds,params){
 const p={...GUITAR_DEFAULTS,...params},x=clamp((seconds-p[role+'_after'])/1.4);
 return x*x*(3-2*x);
}
// Two-bar motifs, with space at their ends. The second bar answers the first.
const MOTIFS=[
 [[0,0,2],[3,2,1],[4,4,3],[8,3,2],[10,2,2],[12,0,4],[16,2,2],[18,4,1],[20,5,2],[23,4,1],[24,3,2],[26,2,2],[28,0,4]],
 [[0,4,3],[4,2,2],[6,3,2],[8,4,4],[14,2,1],[16,0,2],[19,2,1],[20,4,2],[22,5,2],[24,4,5]],
 [[0,0,1],[2,2,1],[4,3,3],[8,4,2],[11,3,1],[12,2,3],[16,0,3],[20,-1,2],[23,0,1],[24,2,2],[26,4,2],[28,3,4]],
 [[0,4,4],[6,3,2],[8,2,2],[12,0,3],[16,0,2],[18,2,2],[20,3,2],[24,4,6]],
];
const pct=n=>((n%12)+12)%12;
function nearest(pool,n){return pool.reduce((a,b)=>Math.abs(b-n)<Math.abs(a-n)?b:a,pool[0]);}
export function performancePalette(params,music,distance,harmony,index=0){
 const p={...GUITAR_DEFAULTS,...params},shift=({down_two:-24,down_one:-12})[p.octave_shift]||0;
 const strings=p.wide_distance?guitarDistancePalette(music,distance,p,index,harmony):guitarPalette(music,distance,p,index,harmony).map(n=>n+shift);
 const scale=SCALE_NOTES[music.scale]||SCALE_NOTES.major,root=Number(music.root)||0;
 const pool=Array.from({length:97},(_,i)=>i+12).filter(n=>scale.includes(pct(n-root)));
 const chord=pool.filter(n=>(harmony?.tones||[strings[0]%12,strings[2]%12,strings[4]%12]).includes(n%12));
 const low=strings[0],top=strings.at(-1),anchor=nearest(chord,Math.min(96,Math.max(low+12,top-5)));
 const lead=pool.filter(n=>n>=Math.max(12,anchor-5)&&n<=Math.min(108,anchor+p.lead_range));
 return {strings,pool,chord,low,anchor,lead:lead.length?lead:[anchor]};
}
export function performanceStage(seconds,p){
 const names=[];if(p.rhythm_enabled&&seconds>=p.rhythm_after)names.push('Rhythm');
 if(p.lead_enabled&&seconds>=p.lead_after)names.push('Lead');
 if(p.answer_enabled&&seconds>=p.answer_after)names.push('Harmony');
 return names.length?names.join(' + '):'Direct strikes';
}
export function performanceStep(step,seconds,strength,params,music,distance=.5,harmony=null){
 const p={...GUITAR_DEFAULTS,...params},mode=MODES[p.performance_mode];if(!mode)return [];
 const beat=60/clamp(music.bpm||120,20,200),sixteenth=beat/4,build=clamp(seconds/Math.max(.25,p.full_after)),bar=Math.floor(step/16),slot=step%16;
 const palette=performancePalette(p,music,distance,harmony,bar),{pool,chord,low,lead,anchor}=palette;
 const hits=[],density=clamp(p.phrase_density*.65+build*.35),swing=step%2?sixteenth*p.phrase_swing:0;
 const push=(role,note,duration,gain,extra={})=>hits.push({layer:role,role,note:clamp(Math.round(note),12,108),duration:Math.max(.025,duration),gain:gain*(.65+.35*strength),entry:performanceEntry(role,seconds,p),delay:swing,...extra});
 if(p.rhythm_enabled&&seconds>=p.rhythm_after&&p.rhythm_level>0){
  const heavy=p.performance_mode==='heavy',accents=heavy?[0,3,6,8,10,14]:[0,6,8,14];
  const hit=accents.includes(slot)||(density>.55&&slot%2===0)||(heavy&&density>.82&&[7,11,15].includes(slot));
  if(hit){
   const root=nearest(chord,low+(bar%4===3&&slot>=12?5:0));
   const open=slot===0&&bar%2===0||slot===8&&build>.6;
   const duration=open?beat*(.7+.8*(1-p.rhythm_mute)):sixteenth*(.4+1.5*(1-p.rhythm_mute));
   const gain=(open?.6:.48);
   push('rhythm',root,duration,gain,{muted:!open,drive:p.rhythm_drive});
   if(open){const fifth=nearest(chord,root+7);if(fifth!==root)push('rhythm',fifth,duration,gain*.6,{muted:false,drive:p.rhythm_drive,delay:swing+.012});}
  }
 }
 // The motif stays recognisable across repetitions; later phrases add turns,
 // occasional fast runs, bends and sustained resolutions instead of random notes.
 const variation=Math.floor(bar/4*p.phrase_variation*1.8)%4,position=step%32;
 let phrase=MOTIFS[variation].find(e=>e[0]===position);
 if(density>.78&&bar%4===3&&slot>=8&&slot<=13)phrase=[position,13-slot,1];
 if(p.performance_mode==='heavy'&&slot%4!==0&&density<.8)phrase=null;
 if(phrase&&p.lead_enabled&&seconds>=p.lead_after&&p.lead_level>0){
  const [,degree,steps]=phrase,anchorIndex=lead.indexOf(nearest(lead,anchor));
  const high=build>.7&&bar%4>=2?2:0,raw=lead[clamp(anchorIndex+degree+high,0,lead.length-1)];
  const stable=slot%8===0,note=stable?nearest(chord,raw):raw;
  const long=steps>=3,duration=Math.min(8,long?p.lead_sustain*steps/4:steps*sixteenth*(.82+p.lead_legato*.26));
  const bend=long&&slot%4===0?p.lead_bend*(p.performance_mode==='heavy'?1:.65+.35*build):0;
  push('lead',note,duration,(long?.7:.6),{drive:p.lead_drive,bend,vibrato:long?p.lead_vibrato:0,legato:!stable&&p.lead_legato>.35,slide:!stable?p.lead_legato*.65:0});
  if(p.answer_enabled&&seconds>=p.answer_after&&p.answer_level>0&&(position>=16||build>.95&&slot%8===0)){
   const at=pool.indexOf(note),h=pool[clamp(at+(bar%4===3?-2:2),0,pool.length-1)];
   push('answer',stable?nearest(chord,h):h,duration*.92,.48,{drive:p.lead_drive*.75,bend,vibrato:long?p.lead_vibrato*.8:0});
  }
 }else if(p.answer_enabled&&seconds>=p.answer_after&&p.answer_level>0&&[14,30].includes(position)){
  push('answer',nearest(chord,anchor+7),sixteenth*1.6,.4,{drive:p.lead_drive*.75,vibrato:p.lead_vibrato});
 }
 return hits;
}
export class GuitarPerformance {
 constructor(){this.reset();}
 reset(){this.last=-Infinity;this.seconds=0;this.strength=0;this.lastTick=-Infinity;this.nextStep=null;this.mode=null;this.bpm=null;this.count=0;this.originStep=null;}
 strike(strength,now,params){
  const p={...GUITAR_DEFAULTS,...params};if(strength<p.min_strength||now-this.last<.065)return false;
  if(now<this.last||now-this.last>p.gap_s+p.reset_s){this.seconds=0;this.nextStep=null;this.count=0;this.originStep=null;}
  if(now-this.last<=p.gap_s)this.seconds=Math.min(120,this.seconds+Math.min(p.gap_s,now-this.last));
  this.strength=Math.max(strength,this.strength*.92);this.last=now;this.count++;return true;
 }
 state(now,params){
  const p={...GUITAR_DEFAULTS,...params};if(now-this.last>p.gap_s+p.reset_s){this.seconds=0;this.strength=0;}
  return {active:now-this.last<=p.gap_s,seconds:this.seconds,strength:this.strength,stage:performanceStage(this.seconds,p),build:clamp(this.seconds/p.full_after)};
 }
 advance(now,params,music,distance,harmony=null){
  const p={...GUITAR_DEFAULTS,...params},state=this.state(now,p),bpm=clamp(music.bpm||120,20,200),unit=60/bpm/4;
  const transport=music.transport,stepAt=t=>transport?(transport.beat+(t-transport.at)*bpm/60)*4:t/unit,timeFor=step=>transport?transport.at+(step/4-transport.beat)*60/bpm:step*unit;
  if(this.mode!==p.performance_mode||!transport&&this.bpm!==bpm||now<this.lastTick||now-this.lastTick>.3)this.nextStep=null;
  this.mode=p.performance_mode;this.bpm=bpm;this.lastTick=now;
  if(!state.active||!MODES[p.performance_mode]){this.nextStep=null;return [];}
  if(this.nextStep===null)this.nextStep=Math.ceil(stepAt(now-.001));
  if(this.originStep===null)this.originStep=Math.floor(this.nextStep/16)*16;
  const out=[];
  // Only 45 ms ahead; never queue past the activity lease or catch up stale bars.
  while(timeFor(this.nextStep)<=Math.min(now+.045,this.last+p.gap_s)){
   const step=this.nextStep++,at=timeFor(step);
   if(at<now-.03)continue;
   for(const h of performanceStep(step-this.originStep,this.seconds,this.strength,p,music,distance,harmony))out.push({...h,at:Math.max(now,at)+h.delay,delay:0});
  }
  return out;
 }
}
export function directPerformancePlan(strength,index,p,music,distance,expression){
 const plan=planScroll(strength,index,p,music,distance,expression);
 if(p.performance_mode==='off')return plan;
 // Preserve a tactile accent, leaving space for the developing arrangement.
 plan.hits=plan.hits.filter(h=>h.layer==='main').slice(0,expression.build>.6?2:1).map(h=>({...h,gain:h.gain*p.pick_level*(1-.55*expression.build),durationScale:Math.min(h.durationScale||1,.65)}));
 return plan;
}
