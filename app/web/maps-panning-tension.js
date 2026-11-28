const unit=x=>Math.max(0,Math.min(1,x));
export class PanningTension {
 constructor(){this.regular=0;this.search=0;}
 update(energy,dt,phase,seconds=12){
  const activity=unit((energy-.18)/.65),rise=Math.max(4,seconds);
  for(const key of ['regular','search']){
   if(phase===key&&activity>0)this[key]=unit(this[key]+Math.min(dt,.2)*activity/rise);
   else this[key]=Math.max(0,this[key]-Math.min(dt,.2)/5);
  }
 }
}

// Whole performance phrases preserve the pack's internal timing and timbre.
// These are not reconstructed one-shot patterns or inferred phone actions.
export function performancePhrases({phase,pos,bar,energy,tension,options}){
 const hits=[],add=(sample,beats,amount,offsetBeats)=>hits.push({sample,phrase:true,beats,amount,offsetBeats,sourceBpm:125,velocity:100,length:0,section:phase,tension,movement:energy,role:'performance',origin:'perkons-performance'});
 if(phase==='typing'){
  if(!options.typingPhrase||options.typingLevel<=0||pos!==0)return hits;
  if(options.typingPhrase===1){add('tensionTop',4,options.typingLevel*.38,(bar%8)*4);add('tensionSynth',4,options.typingLevel*.6*options.typingEdge,(bar%8)*4);}
  else add('machined',4,options.typingLevel*.85,(bar%4)*4);
  return hits;
 }
 if(!options.performanceLayers||options.performanceMix<=0||energy<.18)return hits;
 if(phase==='search'&&(!options.searchStyle||options.searchMotion===0))return hits;
 const amount=options.performanceMix;
 if(phase==='regular'&&pos===0&&tension>.04)add('machined',4,amount*(.2+.7*tension),(bar%4)*4);
 if(phase==='search'){
  if(pos===0)add('carbon',4,amount*(.45+.5*tension),(bar%4)*4);
  if(tension>.5&&pos===8&&bar%2)add('machined',2,amount*.45,((bar+1)%4)*4+2);
 }
 // At sustained high tension, a short reply changes the phrase ending.
 if(tension>.8&&pos===14&&bar%2)add(phase==='search'?'carbon':'machined',.5,amount*.3,((bar+2)%4)*4+3);
 return hits;
}
