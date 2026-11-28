import {kitSettings} from './traffic-kit.js';

const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const finite=(v,f)=>Number.isFinite(v)?v:f;
const velocity=v=>Math.round(clamp(v,1,120));
const pads={kick:36,snare:37,hat:38};
const defaults={probability_idle_beats:2,probability_idle_skip:.2,probability_variation:.35,
 probability_hold_bars:2,probability_lock:false,probability_seed:1701,
 probability_pulse_gain:1,probability_accent_gain:.85};
const settings=params=>({...defaults,...kitSettings(params)});
const mod=(n,d)=>((n%d)+d)%d;

// A draw belongs to a rhythm position, not to the level or the call order.
// Raising traffic therefore adds possibilities without rerolling existing hits.
function draw(seed,epoch,phraseBar,voice,slot){
 let n=(seed|0)^Math.imul(epoch+1,0x9e3779b1)^Math.imul(phraseBar+1,0x85ebca6b)
  ^Math.imul(voice+1,0xc2b2ae35)^Math.imul(slot+1,0x27d4eb2d);
 n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);
 return ((n^(n>>>16))>>>0)/4294967296;
}

// Quiet is only a sparse kick. Traffic opens a fixed grid, with backbeats on
// 2/4 and eighth-note hats; there is no timing jitter or free-running fill.
export function probabilityBar(bar,level,timing,params={}){
 const p=settings(params),events=[],l=clamp(Math.floor(finite(level,0)),0,4);
 const hold=Math.max(1,Math.round(finite(p.probability_hold_bars,2)));
 const phraseBar=mod(bar,Math.min(2,hold)),epoch=p.probability_lock?0:Math.floor(bar/hold);
 const variation=clamp(finite(p.probability_variation,.35));
 const seed=finite(p.probability_seed,1701),idle=Math.round(clamp(finite(p.probability_idle_beats,2),1,8));
 const skip=clamp(finite(p.probability_idle_skip,.2)),pulseGain=Math.max(0,finite(p.probability_pulse_gain,1));
 const included=(voice,slot,chance,rank)=>chance>0&&(chance>=1||
  (1-variation)*rank+variation*draw(seed,epoch,phraseBar,voice,slot)<chance);
 const add=(voice,beat,attack)=>{
  const gain=pulseGain*Math.max(0,finite(p[voice+'_gain'],0));
  if(gain>0)events.push({type:'note',note:pads[voice],at:timing.timeFor(bar*4+beat),
   velocity:velocity(attack*gain),foundation:true});
 };
 for(let slot=0;slot<8;slot++){
  const beat=slot/2,absolute=bar*4+beat;
  const idleSlot=Number.isInteger(absolute)&&(mod(absolute,idle)===0||mod(absolute,8)===0);
  // Every second bar retains a downbeat even with maximum skipping.
  // Skipping is an independent quiet control. A low variation setting must
  // not accidentally turn its requested 20% skips into a guaranteed hit.
  const quietEpoch=variation===0?0:epoch;
  const quietKick=idleSlot&&(mod(absolute,8)===0||p.probability_lock&&hold===1&&beat===0||
   draw(seed,quietEpoch,phraseBar,0,slot)<1-skip);
  const kickChance=slot===0||slot===4?[0,1,1,1,1][l]:slot===2||slot===6?[0,0,0,0,.9][l]:
   slot===3?[0,0,.42,.72,.82][l]:slot===7?[0,0,.32,.65,.75][l]:0;
  if(quietKick||included(0,slot,kickChance,[0,.83,.62,.48,0,.87,.68,.56][slot]))
   add('kick',beat,(slot%2?94:112)+(l===4?6:0));
  if((slot===2||slot===6)&&included(1,slot,[0,.5,.8,1,1][l],slot===2?.28:.38))
   add('snare',beat,[0,66,76,86,100][l]);
  const hatChance=slot%2?[0,.5,.78,1,1][l]:[0,0,.2,.6,1][l];
  if(included(2,slot,hatChance,[.65,.22,.72,.38,.55,.31,.68,.45][slot]))
   add('hat',beat,(slot%2?42:30)+l*5);
 }
 return events.sort((a,b)=>a.at-b.at);
}

// A separate response keeps the quiet pulse but makes the accepted pocket
// audible on the first traffic level. Its syncopation is never a chance draw.
export function responsiveBar(bar,level,timing,params={}){
 const p=settings(params),l=clamp(Math.floor(finite(level,0)),0,4);
 const events=probabilityBar(bar,0,timing,p);
 if(!l)return events;
 const pulseGain=Math.max(0,finite(p.probability_pulse_gain,1));
 const add=(voice,beat,attack)=>{
  const gain=pulseGain*Math.max(0,finite(p[voice+'_gain'],0));if(!gain)return;
  const at=timing.timeFor(bar*4+beat),note=pads[voice],v=velocity(attack*gain);
  const existing=events.find(h=>h.note===note&&h.at===at);
  if(existing)existing.velocity=Math.max(existing.velocity,v);
  else events.push({type:'note',note,at,velocity:v,foundation:true});
 };
 for(const [beat,attack] of [[0,112],[1.5,90],[2.5,104]])add('kick',beat,attack+(l===4?6:0));
 for(const beat of [1,3])add('snare',beat,[0,72,80,88,100][l]);
 for(const beat of [.5,1.5,2.5,3.5])add('hat',beat,42+l*4);
 if(l>=2){add('kick',3.5,90+(l===4?6:0));for(const beat of [0,2])add('hat',beat,30+l*3);}
 if(l>=3)for(const beat of [1,3])add('hat',beat,30+l*3);
 // At the top, the regular pulse becomes firm again under the syncopation.
 if(l===4)for(const beat of [1,2,3])add('kick',beat,112);
 return events.sort((a,b)=>a.at-b.at);
}

// The entire normalized amount selects one pitch across the whole span. It
// never restarts at a strength band or flips with direction/phrase position.
function tomPalette(p,music){
 const root=mod(Number.isInteger(music.root)?music.root:0,12);
 const base=Math.round(clamp(finite(p.tom_base,48),48,84))+root;
 const span=Math.round(clamp(finite(p.tom_span,12),0,36));
 const scale=/major/.test(music.scale||'')?[0,2,4,7,9]:[0,3,5,7,10];
 return Array.from({length:span+1},(_,i)=>i).filter(i=>scale.includes(i%12)&&base+i<=95).map(i=>base+i);
}
export function tomPitch(strength,p,music){const notes=tomPalette(p,music);return notes[Math.round(strength*(notes.length-1))];}

// One quick hat acknowledges the traffic. The tom and any stronger kit
// answer land on main beats; a backbeat never shifts away from beats 2/4.
export function probabilityAnswer(direction,strength,params={},startBeat=0,music={}){
 const p=settings(params),s=clamp(finite(strength,0));
 const strong=s>=p.answer_fill_threshold,medium=s>=.3;
 if(!s||!['up','down'].includes(direction))return {hits:[],beats:0,strong:false,label:'No burst'};
 const start=finite(startBeat,0),main=Math.ceil(start-1e-9),hits=[];
 const gain=Math.max(0,finite(p.probability_accent_gain,.85))*Math.max(0,finite(p[direction+'_gain'],0));
 const add=(voice,beat,attack)=>{
  const volume=gain*Math.max(0,finite(p[voice+'_gain'],0));if(!volume)return;
  hits.push({type:voice==='tom'?'tone':'note',note:voice==='tom'?tomPitch(s,p,music):pads[voice],
   velocity:velocity(attack*volume),length:voice==='tom'?p.tom_tail*(.65+.35*s):.1,
   kitVoice:voice,offset:Math.max(0,beat-start),cue:true,traffic:true,answer:true,layered:true});
 };
 add('hat',start,64+38*s);
 add('tom',main,82+28*s);
 if(medium||strong)add(mod(main,2)===0?'kick':'snare',main,90+28*s);
 if(strong)add(mod(main+1,2)===0?'kick':'snare',main+1,86+28*s);
 return {hits,beats:hits.length?Math.max(...hits.map(h=>h.offset))+.5:0,strong,
  label:strong?'Tom + beat answer':medium?'Tom + accent':'Traffic tom'};
}

// Burst amount chooses both the register and a bounded two/three/four-note
// group. Adjacent palette notes move at eighths, reflecting at the range edge;
// this is a repeatable traffic phrase, not a roll or a random melodic fill.
export function responsiveAnswer(direction,strength,params={},startBeat=0,music={},earliestTomBeat=startBeat){
 const p=settings(params),s=clamp(finite(strength,0));
 const strong=s>=p.answer_fill_threshold,medium=s>=.3;
 if(!s||!['up','down'].includes(direction))return {hits:[],beats:0,strong:false,label:'No burst'};
 const start=finite(startBeat,0),main=Math.ceil(Math.max(start,finite(earliestTomBeat,start))-1e-9),hits=[];
 const gain=Math.max(0,finite(p.probability_accent_gain,.85))*Math.max(0,finite(p[direction+'_gain'],0));
 const add=(voice,beat,attack,note=pads[voice])=>{
  const volume=gain*Math.max(0,finite(p[voice+'_gain'],0));if(!volume)return;
  hits.push({type:voice==='tom'?'tone':'note',note,velocity:velocity(attack*volume),
   length:voice==='tom'?p.tom_tail*(.65+.35*s):.1,kitVoice:voice,
   offset:Math.max(0,beat-start),cue:true,traffic:true,answer:true,layered:true});
 };
 add('hat',start,64+38*s);
 const notes=tomPalette(p,music),count=strong?4:medium?3:2;
 let index=Math.round(s*(notes.length-1)),step=direction==='up'?1:-1;
 for(let i=0;i<count;i++){
  add('tom',main+i*.5,(86+28*s)*[1,.94,.88,.92][i],notes[index]);
  if(notes.length>1){if(index+step<0||index+step>=notes.length)step=-step;index+=step;}
 }
 if(medium||strong)add(mod(main,2)===0?'kick':'snare',main,92+26*s);
 if(strong)add(mod(main+1,2)===0?'kick':'snare',main+1,88+26*s);
 return {hits,beats:hits.length?Math.max(...hits.map(h=>h.offset))+.5:0,strong,
  label:strong?'Four-note tom phrase':medium?'Three-note tom phrase':'Tom pair'};
}
