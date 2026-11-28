import {clamp,PAD_MAP} from './drum-patterns.js';

// Final orchestration applies after every optional generator. Increasing a level
// should not stack hat runs, snare fills and high toms on the same sixteenth.
export function focusDrums(events,{level=0,style=.5,snares=.35}={}){
 const jazz=style>.75,limits={1:snares<=0?0:snares<.65?2:3,2:level<2?4:8,3:2,4:level<4?2:3,5:2,6:0,7:0,8:8};
 const kept=[],counts={};
 for(const e of [...events].sort((a,b)=>b.priority-a.priority||b.velocity-a.velocity||a.beat-b.beat)){
  const voice=e.voice;if((counts[voice]||0)>=(limits[voice]??Infinity))continue;
  const family=voice===3?2:voice;
  if(voice!==0&&kept.some(k=>(k.voice===3?2:k.voice)===family&&Math.abs(k.beat-e.beat)<(voice===1?.65:[2,3,8].includes(voice)?.43:.16)))continue;
  const gain=voice===1?.5+.5*snares:[2,3,8].includes(voice)?(jazz?.83:.76):voice===5?.8:1;
  kept.push({...e,velocity:Math.round(e.velocity*gain)});counts[voice]=(counts[voice]||0)+1;
 }
 return kept.sort((a,b)=>a.beat-b.beat);
}

// Explicit, audible piano relationship in addition to the model suggestions.
// The original kick spine survives; only a small accompaniment lane is moved.
export function accompanyPiano(events,{piano,mode='off',amount=.7,level=0,style=.5,bar=0}={}){
 if(!['answer','shadow'].includes(mode)||!piano||amount<=0||level===0)return {events,answers:[]};
 const activity=Array.from({length:16},(_,i)=>Math.max(piano[i]?.[1]||0,piano[i+16]?.[1]||0));
 const hits=activity.map((strength,step)=>({strength,step})).filter(e=>e.strength>.12).sort((a,b)=>b.strength-a.strength||a.step-b.step);
 const targets=[],limit=Math.max(1,Math.round((mode==='shadow'?4:3)*clamp(amount)));
 for(const hit of hits){
  const step=(hit.step+(mode==='answer'?2:0))%16;
  if(mode==='answer'&&activity[step]>.2)continue;
  if(targets.some(e=>Math.abs(e.step-step)<2))continue;
  targets.push({step,strength:hit.strength});if(targets.length>=limit)break;
 }
 if(!targets.length)return {events,answers:[]};
 const voice=style>.65?5:4;
 const answers=targets.map(({step,strength})=>({beat:step/4,step,voice,note:PAD_MAP[voice],velocity:Math.round(42+amount*(14+strength*26)),priority:2.5,source:'piano-answer'}));
 const result=events.filter(e=>!(e.voice===voice&&e.source!=='anchor')&&!answers.some(a=>a.note===e.note&&Math.abs(a.beat-e.beat)<.18));
 // Reserve space at the piano's attacks instead of layering a second dense loop.
 return {events:[...result.filter(e=>!(e.priority<2&&e.voice!==0&&activity[Math.round(e.beat*4)%16]>.5&&amount>.4)),...answers].sort((a,b)=>a.beat-b.beat),answers};
}
