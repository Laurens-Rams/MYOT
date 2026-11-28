import {composeBar,clamp,PAD_MAP,random} from './drum-patterns.js';
import {LAB_DEFAULTS,METHODS,methodOn} from './drum-lab-config.js';
import {linkedSound,planGestures,linkedTone} from './drum-gestures.js';
import {styleFamily as family} from './drum-style.js';
const copy=events=>events.map(e=>({...e}));
const smooth=x=>x*x*(3-2*x);
const voiceFor=(style,rng)=>{const v=family(style)==='jazz'?[1,4,5]:[1,2,4,5];return v[Math.floor(rng()*v.length)];};
export function available(p,level){return METHODS.filter(m=>methodOn(p,m.id)&&level>=(p.method_start??3)).map(m=>m.id);}
export class DrumLab {
 constructor(){this.memories=new Map();this.cache=new Map();this.soundPlans=new Map();this.lastPhrase='groove';this.lastPeriod=null;}
 reset(){this.memories.clear();this.cache.clear();this.soundPlans.clear();this.lastPeriod=null;this.lastPhrase='groove';}
 compose(options,params={},harmony={root:9}){
  const p={...LAB_DEFAULTS,...params},active=available(p,options.level),base=composeBar(options);
  if(!active.length)return {events:base,bass:[],controls:[],decisions:[],active,phrase:'Original groove'};
  const key=JSON.stringify([options, p,harmony]);
  if(this.cache.has(key)){const result=this.cache.get(key);if(result.sound)this.soundPlans.set(options.bar,result.sound);return result;}
  const rng=random((p.lab_seed+options.seed+options.bar*7919)>>>0),level=options.level,style=options.style,jazz=family(style)==='jazz';
  // Rhythm methods keep the pulse through fills. Tone/bass alone preserve the beat.
  const rhythmic=active.some(id=>['sampling','evolution','phrases','euclidean','chop'].includes(id));
  const linked=linkedSound(p,level),rhythmLevel=linked?Math.min(3,level):level;
  const foundation=composeBar({...options,level:rhythmLevel,continuous:options.continuous||rhythmic||linked});
  let events=copy(foundation);const decisions=[],controls=[],bass=[];
  const add=(beat,voice,source,velocity=66)=>{
   beat=clamp(beat,0,3.96);
   if(jazz&&voice!==0&&options.piano?.[Math.min(31,(options.bar%2)*16+Math.round(beat*4))]?.[1]>.45)return false;
   if(events.some(e=>e.note===PAD_MAP[voice]&&Math.abs(e.beat-beat)<.055))return false;
   events.push({beat,step:Math.min(15,Math.round(beat*4)),voice,note:PAD_MAP[voice],velocity:Math.round(clamp(velocity*(jazz?.72:1),20,105)),priority:1.5,source});return true;
  };
  if(active.includes('sampling')&&(options.modelAmount??.65)>0){
   const candidates=[];
   for(let s=0;s<16;s++)for(let v=1;v<9;v++){
    if(v===7||(jazz&&[2,3,7].includes(v)))continue;
    const score=options.model?.hits?.[(options.bar%2)*16+s]?.[v]||0;
    if(score<.08)continue;
    const weight=Math.pow(score,1/p.sampling_temperature);
    candidates.push({s,v,rank:Math.log(Math.max(1e-8,rng()))/weight});
   }
   candidates.sort((a,b)=>b.rank-a.rank);let count=0;
   for(const {s,v} of candidates){if(count>=Math.round((1+level)*p.sampling_amount*(options.modelAmount??.65)))break;if(add(s/4,v,'ai-choice',48+25*(options.model?.velocities?.[(options.bar%2)*16+s]?.[v]||.6)))count++;}
   decisions.push(`AI alternatives: ${count} extra suggestions selected`);
  }
  if(active.includes('evolution')){
   const slot=options.bar%p.evolution_length,id=`${family(style)}:${slot}:${level}`,period=Math.floor(options.bar/p.evolution_every);
   const old=this.memories.get(id),ornaments=events.filter(e=>e.voice!==0&&e.source!=='anchor');
   let motif=old?copy(old.events):copy(ornaments);
   if(!motif.length){const voice=voiceFor(style,rng);motif=[{beat:2.75,voice,note:PAD_MAP[voice],velocity:jazz?42:64,priority:1.5,source:'evolution'}];}
   let changed=0;
   if(old&&!p.evolution_hold&&old.period!==period){
    for(const e of motif)if(rng()<p.evolution_amount*(.4+level/6)){
     const step=jazz?1/3:.25;e.beat=(e.beat+(rng()<.5?-step:step)+4)%4;
     if(rng()<.35){e.voice=voiceFor(style,rng);e.note=PAD_MAP[e.voice];}
     e.source='evolution';changed++;
    }
   }
   this.memories.set(id,{events:copy(motif),period});
   events=events.filter(e=>e.voice===0||e.source==='anchor');
   for(const e of motif)add(e.beat,e.voice,'evolution',e.velocity/(jazz?.72:1));
   decisions.push(`Loop memory: ${p.evolution_hold?'held':changed?changed+' changes':'repeated'} · ${p.evolution_length} bars`);
  }
  if(active.includes('tone'))decisions.push(linked?`Linked sound: rhythm level ${rhythmLevel}, sound intensity ${level}`:'Sound movement: slow independent drift');
  let phrase='Groove';
  if(active.includes('phrases')){
   const period=Math.floor(options.bar/p.phrases_every);
   if(period!==this.lastPeriod){const r=rng(),a=p.phrases_amount;this.lastPhrase=r<a*(this.lastPhrase==='roll'?.3:.6)?'roll':r<a+.2?'answer':'groove';this.lastPeriod=period;}
   phrase={groove:'Developing groove',answer:'Percussion answer',roll:'Rolling phrase'}[this.lastPhrase];
   const n=this.lastPhrase==='groove'?0:Math.round((this.lastPhrase==='roll'?3:2)+level/3);
   for(let i=0;i<n;i++)add(2+(i/n)*1.8,voiceFor(style,rng),'phrase',jazz?56:72);
   decisions.push(`Phrase choice: ${phrase.toLowerCase()}`);
  }
  if(active.includes('euclidean')){
   const steps=p.euclidean_steps,pulses=Math.min(steps-1,Math.max(1,Math.round(p.euclidean_pulses*(.55+level*.075)))),rotation=Math.floor(options.bar/2)*p.euclidean_rotation;
   for(let s=0;s<16;s++)if((((options.bar*16+s+rotation)%steps)*pulses)%steps<pulses)add(s/4,[4,5,6][s%3],'cycle',40+p.euclidean_amount*45);
   decisions.push(`Rotating rhythm: ${pulses} accents / ${steps} steps`);
  }
  const sound=linked?{...planGestures(events,{bar:options.bar,style,seed:p.lab_seed+options.seed,every:p.tone_every}),bar:options.bar,kicks:events.filter(e=>e.voice===0).map(e=>e.beat),rhythmLevel}:null;
  if(active.includes('chop')&&(!linked||level>=3)&&rng()<p.chop_amount*(.5+level/6)){
   const candidates=sound?.gestures.filter(g=>g.beat>=1&&g.beat<=3.5&&g.source==='percussion')||[];
   const beat=linked?(candidates.at(-1)?.beat??sound?.gestures.find(g=>g.beat>=2)?.beat??2):(jazz?3:([1,2,3][Math.floor(rng()*3)])),voice=voiceFor(style,rng);
   if(sound)sound.gestures.push({beat,duration:p.chop_length+.25,strength:1,source:'chop'});
   if(p.chop_mode!=='audio')for(let i=0;i<Math.min(8,Math.ceil(p.chop_length*p.chop_grid));i++)add(beat+i/p.chop_grid,voice,'roll',65-i*2);
   if(p.chop_mode!=='notes'){
    controls.push({beat,cc:85,value:p.chop_grid===8?127:p.chop_grid===6?64:0},{beat,cc:86,value:Math.round(127*p.chop_wet)},{beat,cc:84,value:127},{beat:Math.min(3.97,beat+p.chop_length),cc:84,value:0});
   }
   decisions.push(`Chop: ${p.chop_mode} · ${p.chop_length} beat${linked?' · filter and tail follow this burst':''}`);
  }
  if(active.includes('bass')&&p.bass_amount>0){
   const pc=((Math.round(harmony.root??9)%12)+12)%12;
   const steps=p.bass_pattern==='kick'?events.filter(e=>e.voice===0).map(e=>e.beat).filter((_,i)=>i%2===0):p.bass_pattern==='offbeat'?[.5,2.5]:[1.75,3.25];
   const near=clamp((options.near??.5)/.45),gain=p.bass_amount*near;
   for(const [i,beat] of steps.slice(0,4).entries())if(gain>0)bass.push({beat,type:'bass',note:12+pc,velocity:Math.round(clamp(gain*100*(jazz?.65:1),1,85)),length:p.bass_length,voice:9,source:'bass',pitchSource:harmony.source||'key'});
   decisions.push(`Bass: ${harmony.source||'selected key'} · ${bass.length} notes`);
  }
  // Keep original activity as a floor after transformations; never remove the pulse.
  const target=foundation;
  for(const e of target)if(events.length<target.length)add(e.beat,e.voice,e.source,e.velocity/(jazz?.72:1));
  events.sort((a,b)=>b.priority-a.priority||a.beat-b.beat);events=events.slice(0,jazz?52:72).sort((a,b)=>a.beat-b.beat);
  if(sound){this.soundPlans.set(options.bar,sound);if(this.soundPlans.size>4)this.soundPlans.delete(this.soundPlans.keys().next().value);phrase=sound.profile;}
  const result={events,bass,controls,decisions,active,phrase,sound};this.cache.set(key,result);if(this.cache.size>32)this.cache.delete(this.cache.keys().next().value);return result;
 }
 tone(beat,level,style,params,expression,shakeBeat){
  const p={...LAB_DEFAULTS,...params},active=p.auto_sound!==false&&available(p,level).includes('tone'),cc=expression.cc.map(x=>[...x]);
  if(!active)return {cc,drive:0,amount:0};
  if(linkedSound(p,level))return linkedTone(beat,level,style,p,expression,this.soundPlans.get(Math.floor(beat/4)),shakeBeat);
  const period=beat/(p.tone_every*4),n=Math.floor(period),f=smooth(period-n),sample=k=>random(p.lab_seed+k*997)()*2-1;
  const walk=sample(n)*(1-f)+sample(n+1)*f,strength=(.25+level*.125)*clamp(expression.distance/.45);
  for(const [control,depth,span] of [[74,p.tone_filter,12],[71,p.tone_resonance,9],[76,p.tone_length,12],[75,p.tone_echo,10]]){
   const item=cc.find(x=>x[0]===control);if(item)item[1]=Math.round(clamp(item[1]+walk*strength*depth*span,0,127));
  }
  return {cc,drive:Math.round(127*p.tone_drive*strength*(.6+.4*walk)),amount:walk*strength};
 }
}
