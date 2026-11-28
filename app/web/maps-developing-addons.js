const unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));

// Activity is the same 0–100 Maps reading shown on the phone card. Musical
// memory survives short packet gaps; audible extras release independently.
export class DevelopingAddons {
 constructor(){this.reset();}
 reset(){this.activeSeconds=0;this.quietSeconds=0;this.voiceUntil=-Infinity;this.voiceOn=false;this.family='native';this.lastBar=null;this.lastPhrase=-Infinity;this.lastAddition=null;this.cycle=0;this.lastGrowl=-Infinity;this.lastNative=-Infinity;this.stage=0;this.energy=0;this.soloUntil=-Infinity;this.nextSolo=0;}
 update({dt,energy,beat,voice=false,search=false,enabled=true,suspended=false,options={}}){
  if(!enabled){this.reset();return;}
  const elapsed=Math.max(0,dt),span=Math.min(.2,elapsed);
  if(elapsed>1)this.reset(); // A suspended page earns no activity.
  this.energy=unit(energy);this.choice=options.additionChoice??0;this.progress=unit(this.activeSeconds/(options.tensionTime||8));this.variation=options.searchVariation??.8;
  if(!suspended){
   if(this.energy>0){this.quietSeconds=0;this.activeSeconds=Math.min(30,this.activeSeconds+span*(.65+.35*this.energy));}
   else{this.quietSeconds+=elapsed;if(this.quietSeconds+1e-8>=(options.resetAfter??2)){this.activeSeconds=0;this.stage=0;this.family='native';this.lastBar=null;this.lastPhrase=-Infinity;this.lastAddition=null;this.cycle=0;this.lastGrowl=-Infinity;this.lastNative=-Infinity;this.soloUntil=-Infinity;this.nextSolo=0;}}
  }
  this.stage=this.activeSeconds>=(options.variationAfter??4)?3:this.activeSeconds>=(options.percussionAfter??.75)?2:this.activeSeconds>0?1:0;
  if(voice)this.voiceUntil=Math.max(this.voiceUntil,beat+(this.voiceOn?4:8));
  this.voiceOn=voice;
  if(search)this.voiceUntil=-Infinity;
 }
 solo(beat,phase,options){
  return !!(options.machinedBreaks&&options.addMachined&&options.performanceLayers&&this.choice===0&&this.energy>0&&phase!=='build'&&phase!=='search'&&phase!=='drop'&&beat>=(this.soloFrom??Infinity)&&beat<this.soloUntil);
 }
 prepareSolo(beat,phase,options){
  if(!options.machinedBreaks||!options.addMachined||!options.performanceLayers||this.choice!==0||phase==='build'||phase==='search'||phase==='drop'||!this.energy)return;
  if(this.stage===3&&this.activeSeconds>=(options.variationAfter??4)+4&&beat>=this.nextSolo){
   const start=Math.ceil(beat/4)*4;this.soloUntil=start+4;this.nextSolo=start+32;this.soloFrom=start;
  }
 }
 nativeHit(event,beat,phase){
  if(this.isSolo||[1,3,4,5,6].includes(this.choice)||!this.energy||this.stage<2||beat<this.voiceUntil&&phase!=='drop')return false;
  if(this.stage>=3&&this.choice===7&&(this.family!=='native'||((beat%4)+4)%4<.25))return false; // Leave phrase entrances clear.
  if(this.choice===0&&this.family!=='native'&&((beat%4)+4)%4<.5)return false;
  const gap=this.stage<3?.5:this.energy>.7&&this.progress*this.variation>.65?.25:.5;
  if(beat-this.lastNative<gap-1e-8)return false;
  this.lastNative=beat;return true;
 }
 hits({phase,pos,bar,beat,energy,style=.5,bpm=125,options:o}){
  if(!o.developingAdds||phase==='build'||phase==='search')return [];
  const m=unit(energy),progress=unit(this.activeSeconds/o.tensionTime),hits=[];
  const solo=this.solo(beat,phase,o);
  const voice=beat<this.voiceUntil&&phase!=='drop';
  const sample=(name,velocity,length,amount,extra={})=>{if(amount>0){this.lastAddition={sample:name,beat};hits.push({type:'maps-sample',sample:name,velocity,length,amount,...(name==='machined'?{treatment:o.panningTreatment,treatmentDepth:o.panningTreatmentDepth}:{}),section:voice?'voice':'search',role:voice?'voice-search-detail':'developing-detail',...extra});}};
  if(voice){
   const cells=bar%2?[0,5,8,14]:[2,6,11,14];
   if(cells.includes(pos))sample(pos===14?'typeTick':'typeTap',pos===14?74:96,.12,o.typingLevel*.8,{brightness:.35+.2*progress,pan:pos%2?.18:-.18});
   if(pos===0&&bar%2===0&&o.performanceLayers)sample('tensionTop',90,0,o.typingLevel*o.typingTexture*.35,{phrase:true,beats:2,offsetBeats:(bar%8)*4,sourceBpm:125,tension:.25+progress*.3,responsive:false});
   return hits;
  }
  // A landing belongs to search, not activity escalation. Leave the kick and
  // bass exposed for two beats before one short percussion entrance.
  if(phase==='drop'&&bar===0){
   if(pos===8&&o.performanceLayers&&[3,7].includes(o.additionChoice))sample('carbon',96,0,o.searchLayer*o.searchVariation*.4,{phrase:true,beats:2,offsetBeats:0,sourceBpm:125,tension:.25,responsive:false,role:'drop-percussion-entrance'});
   return hits;
  }
  if(m<=0||this.stage===0)return hits;
  if(solo){this.family='machined';if(pos===0){this.lastPhrase=beat;sample('machined',104,0,o.additionLevel*(.7+.2*m),{phrase:true,beats:4,offsetBeats:(bar%4)*4,sourceBpm:125,tension:.2+.35*progress,movement:m,responsive:true,role:'machined-solo'});}return hits;}
  const key=phase+':'+bar;
  if(this.choice===0&&pos%4===0){
   const selected=[...(o.addCarbon&&o.performanceLayers?['carbon']:[]),...(o.addMachined&&o.performanceLayers?['machined']:[]),...(o.addDry?['dry']:[]),...(o.addGlitch?['glitch']:[])];
   // Earn the entrance by duration, then start on the next beat. A momentary
   // gap at a bar line must not defer the whole colour by another two bars.
   const earned=Math.max(0,this.activeSeconds-(o.variationAfter??4));
   this.family=this.stage<3||!o.searchVariation||!selected.length?'native':selected[Math.floor((earned*bpm/60)/8)%selected.length];
  }else if(this.choice!==0&&pos===0&&this.lastBar!==key){
   this.lastBar=key;
   const families=o.performanceLayers?['native','carbon','dry','machined','native','glitch']:['native','dry','native','glitch'];
   this.family=this.choice===7?(this.stage<3?'native':families[this.cycle++%families.length]):({3:'carbon',4:'machined',5:'dry',6:'glitch'})[this.choice]||'native';
  }
  // A first gesture gets only a low answer, on the next sixteenth. Later low
  // answers occupy offbeats, with one foreground percussion voice at a time.
  if([0,1,7].includes(this.choice)&&beat-this.lastGrowl>=(this.stage<2?2:4)&&(this.lastGrowl===-Infinity||pos===2||pos===10)){
   this.lastGrowl=beat;
   sample('growl',Math.round(68+24*m),.35+.4*m,o.bass*(this.stage<2?1:.6)*(phase==='drop'?.3:1),{responsive:true,brightness:Math.min(.8,o.tone+.1*progress),role:'activity-growl'});
  }
  if(o.panningTreatment&&o.addMachined&&o.performanceLayers&&this.choice===0&&this.stage===2&&pos%4===0&&beat-this.lastPhrase>=2){this.lastPhrase=beat;sample('machined',105,0,o.additionLevel*(.65+.35*m),{phrase:true,beats:2,offsetBeats:(bar%4)*4,sourceBpm:125,tension:progress,movement:m,responsive:true,role:'panning-colour'});}
  if(this.stage<(this.choice===7?3:2)||o.searchVariation<=0)return hits;
  const amount=(this.choice!==7?o.additionLevel:(phase==='drop'?o.searchLayer:o.performanceMix))*o.searchVariation*(this.choice===0?.65+.25*m:.25+.35*m);
  if(this.family==='carbon'||this.family==='machined'){
   if((this.choice===0?pos%4===0&&beat-this.lastPhrase>=4:pos===0)){this.lastPhrase=beat;sample(this.family,100,0,amount,{phrase:true,beats:this.choice===0?2:4,offsetBeats:(bar%4)*4,sourceBpm:125,tension:.2+.5*progress,movement:m,responsive:true,role:'developing-phrase'});}
  }else if(this.family==='dry'){
   const cells=style<.3?[3,6,10,15]:style>.7?[2,7,10,14]:[3,7,10,14];
   if(cells.slice(0,progress>.6?4:2).includes(pos))sample(Math.floor(bar/6)%2?'searchTom':'searchRim',pos>10?92:78,.16,amount,{responsive:true,movement:m,tension:progress,pan:pos%2?.2:-.2});
  }else if(this.family==='glitch'&&(this.choice===6||progress>.45)&&[7,14].includes(pos)){
   sample(`swan${bar%4}`,70,.12,this.choice!==7?o.additionLevel*.8:o.glitch*.45,{responsive:true,brightness:o.tone,role:'developing-glitch'});
  }
  return hits;
 }
}
