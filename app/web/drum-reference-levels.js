import {referenceBar} from './drum-reference-rhythm.js';

export const referenceProgression=p=>p?.combined_response==='expressive'&&p?.expressive_progression==='reference';
export const referenceLabels=['Steady kick','Pocket','Full groove','Driving answer','Breaks and accents','Half-time exchange','Original peak / breath','Original beat + moving percussion','Moving percussion + quiet backbeat'];
export const originalLevel=(level,p)=>referenceProgression(p)?level===5?6:level>=6?8:level:level;

export function referenceLevelBar(bar,level,timing,p,original){
 if(!referenceProgression(p)||level<7)return original;
 const gain=p.expressive_reference_gain??1,width=p.expressive_reference_width??1;
 const moving=referenceBar(bar,{width}).filter(e=>level===8||e.note!==120).map(e=>({...e,bar,
  velocity:Math.round(e.velocity*gain*(level===7?.82:1)),at:timing.timeFor(bar*4+e.beat),foundation:true
 })).filter(e=>e.velocity>0).map(e=>({...e,velocity:Math.min(120,e.velocity)}));
 if(level===8){
  const gain=p.expressive_reference_backing??.28;
  // A small, regular anchor underneath the broken phrase. Apply its gain
  // after proximity emphasis in the session so close distance cannot undo it.
  const anchor=gain>0?[[36,0,92],[36,1,72],[36,2,84],[36,3,72],[37,1,78],[37,3,82]].map(([note,beat,velocity])=>({
   type:'note',note,beat,bar,velocity,kitVoice:note===36?'kick':'snare',length:note===36?.14:.09,
   at:timing.timeFor(bar*4+beat),foundation:true,backingGain:gain
  })):[];
  return [...anchor,...moving].sort((a,b)=>a.at-b.at||a.note-b.note);
 }
 // Keep the old kick/backbeat. Replace its small percussion and soften hats
 // so the new upper voices have space; the new low drum enters only at 8.
 const backing=original.filter(e=>![40,42,43].includes(e.note)).map(e=>[38,39].includes(e.note)?{...e,velocity:Math.round(e.velocity*.35)}:e);
 return [...backing,...moving].sort((a,b)=>a.at-b.at||a.note-b.note);
}

// Commit a new kit at the next bar, before the scheduler's 90 ms horizon.
// A fast build still gets one complete mixed bar before the new kit leads.
export class ReferenceLevelHandover {
 constructor(){this.level=0;this.previous=0;this.bar=null;this.at=-Infinity;this.quantized=false;}
 update(earned,timing,now){
  const bar=Math.floor((timing.beat+.15*timing.bpm/60)/4),old=this.level;
  const high=old>=7||earned>=7;
  if(!high||bar!==this.bar){
   this.previous=old;this.level=high&&old<7&&earned>=7?7:earned;
   this.quantized=high;this.at=high?timing.timeFor(bar*4):now;
  }
  this.bar=bar;
  return {changed:old!==this.level,at:this.at,quantized:this.quantized};
 }
 levelAt(at){return this.quantized&&at<this.at-1e-7?this.previous:this.level;}
 levelForBar(bar,fallback){return this.quantized&&bar<this.bar?this.previous:fallback;}
}

// The traffic ledger still consumes each group while the fixed phrase owns the
// percussion lane. Its monitor must not report a discarded tom as a played hit.
export function discardReferenceBurst(engine,hit,now){
 const record=engine?.status(now)?.history.find(e=>e.id===hit.sourceId);
 if(record){
  record.notes=record.notes.filter(n=>n.note!==hit.note||Math.abs((n.at??hit.at)-hit.at)>.001);
  if(!record.notes.length){record.voice=null;record.outcome='percussion phrase · no extra tom';}
 }
 return false;
}
