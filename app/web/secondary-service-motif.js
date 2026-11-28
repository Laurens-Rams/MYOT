import {appOpeningPlan} from './app-opening-model.js';
import {neutralChordNotes} from './neutral-grains.js';
import {shapeTyping} from './piano-performance.js';

export function motifInstrument(label,graph){
 const piano=label==='WhatsApp';
 if(!piano&&label!=='Instagram')return null;
 const instrument=piano?'piano':'guitar',assignment=graph.studio.activity_map?.[piano?'text_send':'instagram_scroll'];
 const params=graph.nodes.find(n=>n.id===instrument)?.params;
 return assignment==='none'||params?.enabled===false||params?.volume===0?null:instrument;
}

export function contactMotifPlan(instrument,service,{music={},closeness=.5}){
 if(service==='WhatsApp'&&instrument==='piano'){
  const chord=neutralChordNotes(music,Math.max(0,Math.min(2,Math.floor(closeness*3))));
  const hits=[chord[0],chord[1],chord[0]].map(note=>({note,velocity:.65}));
  return shapeTyping(hits,{seconds:.44,cue:{at:0},context:{}},{typingTexture:'single',release:.1}).map(h=>({
   kind:'piano',note:h.note,delay:h.at,duration:h.duration,release:.14,gain:.19+h.accent*.13,pan:0}));
 }
 if(service==='Instagram'&&instrument==='guitar'){
  return appOpeningPlan('guitar',{music,closeness}).slice(0,3).map((h,i)=>({...h,
   delay:[0,.12,.25][i],duration:.14,release:.14,gain:[.07,.065,.051][i]}));
 }
 return [];
}
