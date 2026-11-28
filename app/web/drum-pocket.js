import {kitSettings} from './traffic-kit.js';

const pads={kick:36,snare:37,hat:38};
const velocity=v=>Math.max(1,Math.min(120,Math.round(v)));

// One stable pocket, not a different precomposed bar each time. Traffic earns
// the extra density; the quiet foundation already has a backbeat and space.
export function pocketBar(bar,level,timing,params={}){
 const p=kitSettings(params),events=[];
 const add=(voice,beat,attack)=>{
  const gain=p[voice+'_gain']*(voice==='kick'?p.combined_pulse_gain:1);
  if(gain>0)events.push({type:'note',note:pads[voice],at:timing.timeFor(bar*4+beat),velocity:velocity(attack*gain),foundation:true});
 };
 for(const [beat,attack] of [[0,112],[1.5,90],[2.5,104]])add('kick',beat,attack);
 for(const beat of [1,3])add('snare',beat,level>=2?78:64);
 for(const beat of [.5,1.5,2.5,3.5])add('hat',beat,level>=2?52:42);
 if(level>=1)for(const beat of [0,2])add('hat',beat,30);
 if(level>=2){add('kick',3.5,88);for(const beat of [1,3])add('hat',beat,30);}
 if(level>=3)for(const beat of [.75,2.75])add('hat',beat,30);
 if(level>=4)for(const beat of [.75,2.75])add('snare',beat,36);
 return events.sort((a,b)=>a.at-b.at);
}

// Choose strokes from the bar's existing grammar, not a phrase rotated to an
// arbitrary arrival. All replies use eighths; no toms, rolls or loose timing.
export function pocketAnswer(direction,strength,params={},startBeat=0){
 const p=kitSettings(params),strong=strength>=p.answer_fill_threshold;
 const count=strong?4:strength>=.3?2:1;
 const down=['kick','hat','snare','kick','kick','hat','snare','kick'];
 const up=['hat','hat','snare','hat','hat','hat','snare','hat'];
 const hits=[];
 for(let i=0;i<count;i++){
  const offset=i*.5,slot=((Math.round((startBeat+offset)*2)%8)+8)%8;
  const voice=(direction==='up'?up:down)[slot];
  const gain=p.combined_accent_gain*p[direction+'_gain']*p[voice+'_gain'];
  if(gain<=0)continue;
  const attack=(voice==='hat'?82+25*strength:96+22*strength)*(i===0?1:.92);
  hits.push({type:'note',note:pads[voice],velocity:velocity(attack*gain),length:.1,
   kitVoice:voice,offset,cue:true,traffic:true,answer:true,layered:true});
 }
 return {hits,beats:count*.5,strong,label:strong?'Funk answer':count===2?'Two accents':'Pocket accent'};
}
