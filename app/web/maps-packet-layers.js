import {retimeEvents} from './drum-distance-tempo.js';
import {PanningCycle} from './maps-panning-cycle.js';
const unit=x=>Math.max(0,Math.min(1,Number(x)||0));

// The current phrase follows PanningRoll's shared progress. Older saved modes
// retain their window-based palette. Only fresh accepted packets start replies.
export class PacketLayers {
 constructor(){this.reset();}
 reset(){this.cycle=new PanningCycle();this.windowStart=null;this.windowNumber=0;this.lastActive=-Infinity;this.charge=0;this.family='percussion';this.queue=[];this.nextBeat=-Infinity;this.lastGrowl=-Infinity;this.lastColour=-Infinity;this.colourIndex=0;this.index=0;this.last=null;this.enabled=false;this.outputGain=0;this.clock=null;this.phraseUntil=-Infinity;this.phraseStage=0;}
 update({now,dt,energy,enabled,options:o}){
  if(!enabled){this.reset();return;}
  this.enabled=true;this.now=now;this.energy=unit(energy);this.window=o.packetWindow;this.threshold=Math.min(o.packetWindow,o.packetThreshold);
  if(o.phrasePanning){this.family='phrase';if(this.energy>.02)this.lastActive=now;return;}
  if(dt>1||o.curatedPanning&&now-this.lastActive>=o.resetAfter){this.windowStart=null;this.windowNumber=0;this.colourIndex=0;this.lastColour=-Infinity;this.last=null;this.charge=0;this.queue=[];}
  if(this.energy>.02)this.lastActive=now;
  if(this.windowStart!==null&&now-this.windowStart>=this.window){this.windowStart=null;this.charge=0;}
  if(this.windowStart===null&&this.energy>.02){this.windowStart=now;this.windowNumber++;if(this.windowNumber===2)this.colourIndex=0;}
  if(this.windowStart!==null)this.charge+=Math.min(.1,Math.max(0,dt))*this.energy;
  this.family=this.charge>=this.threshold&&o.addMachined&&o.performanceLayers?'machined':'percussion';
 }
 take(packets,{now,timing,options:o,gain,roll,music={}}){
  this.beat=timing.beat;
  if(!this.enabled||!(gain>0)){this.queue=[];this.phraseUntil=-Infinity;this.outputGain=0;return [];}
  retimeEvents(this.queue,this.clock,timing);
  if(this.clock&&this.clock.bpm!==timing.bpm)for(const h of this.queue){
   if(h.phrase||h.selectedMaps){h.length*=this.clock.bpm/timing.bpm;if(h.selectedMaps)h.rate=timing.bpm/(h.sourceBpm??142);}
  }
  this.clock={at:now,beat:timing.beat,bpm:timing.bpm};
  // Finish the musical handover before accepting new foreground details.
  if(roll.phase==='return'){this.queue=[];this.outputGain=0;return [];}
  const sec=60/timing.bpm,solo=roll.start!==null&&roll.release===null&&timing.beat>=roll.start;
  const hats=solo&&roll.hats!==null&&timing.beat>=roll.hats;
  const palette=solo?(hats?'hats':'solo'):this.family;
  if(o.phrasePanning&&o.panningReply<=0){this.queue=this.queue.filter(h=>h.rollingPan);this.phraseUntil=-Infinity;}
  this.outputGain=!solo&&(this.energy>.02||o.phrasePanning&&timing.beat<this.phraseUntil)?1:0;
  if(o.curatedPanning&&!o.phrasePanning&&this.energy<=.02)this.queue=[];
  // A pending percussion reply must not spill into a newly earned solo.
  this.queue=this.queue.filter(h=>solo?h.rollingPan&&h.at>=timing.timeFor(roll.hats??Infinity):!h.rollingPan);
  const packet=this.energy>.02?packets.reduce((best,p)=>!best||p.strength>best.strength?p:best,null):null;
  if(o.phrasePanning&&!solo)this.cycle.observe(packet,now,o.panningAlternates,timing.beat,o.panningColourBeats);
  if(o.phrasePanning&&!solo)this.outputGain*=1-.8*(roll.entryMix?.(timing.beat)??0);
  if(packet&&palette!=='solo'&&timing.beat>=this.nextBeat){
   const strength=unit(packet.strength);let first=Math.ceil((timing.beat+.02/sec)*4)/4;
   const up=packet.up>packet.down,index=this.index++,count=strength>.72?2:1;
   this.nextBeat=first+(palette==='machined'?1.5:strength>.72?.75:.5);
   const common={origin:'packet-layers',traffic:true,sourceId:packet.id,responsive:false,section:'search',packetLayer:!!o.curatedPanning&&!solo};
   const emit=(beats,event)=>this.queue.push({...common,at:timing.timeFor(first+beats),...event});
   if(palette==='hats'&&o.panningHat>0){
    for(let n=0;n<count;n++)emit(n*.25,{type:'maps-sample',sample:'aNoiseHat',cVoice:true,rollingPan:true,part:'pan-packet-hat',amount:o.curatedPanning?1:o.voiceReferenceLevel,velocity:Math.round((70+35*strength)*(n?.7:1)*gain),level:.42*Math.sqrt(o.panningHat)*(o.phrasePanning?Math.min(1,.45+.55*(timing.beat-roll.hats)/4):1),length:strength>.72&&n===0?.14:.07,rate:up?1.08:.94,hp:2500,lp:11000,fade:.002,pan:n?.12:-.12,role:'packet-hat'});
   }else if(o.phrasePanning&&!solo){
    const phrase=this.cycle.phrase(packet,{now,timing,options:o,gain,progress:unit(roll.progress/roll.buildBeats)});
    if(phrase){
     first=phrase.from;this.phraseStage=phrase.family==='body'?0:1;this.family=phrase.family;this.nextBeat=phrase.until;
     for(const {beat,...hit} of phrase.hits){emit(beat,hit);this.phraseUntil=Math.max(this.phraseUntil,first+beat+(hit.length+.08)/sec);}
    }
   }else if(o.curatedPanning&&!solo){
    // A packet selects ONE foreground answer. Longer phrases reserve their
    // duration plus a gap; the three chosen colours cannot pile up together.
    const colours=[...(this.windowNumber>=2&&o.packetChop>0?['chop']:[]),...(this.windowNumber>=2&&o.packetCut>0?['cut']:[]),...(o.packetGlitch>0?['glitch']:[])];
    const colour=strength>.4&&first-this.lastColour>=4&&colours.length?colours[this.colourIndex++%colours.length]:null;
    if(colour){
     this.lastColour=first;
     if(colour==='chop'){
      const notes=up?[53,56,60]:[60,56,53],cells=[0,.75,1.5];
      for(let n=0;n<notes.length;n++)emit(cells[n],{type:'maps-sample',panningChop:true,sample:'panChopHook',noteTarget:notes[n],amount:o.packetChop,velocity:Math.round((88+20*strength)*(n===1?.8:1)*gain),level:.17,length:.34,brightness:.8+.4*strength,pan:n%2?.18:-.18,role:'packet-chopped'});
      this.nextBeat=first+3;
     }else if(colour==='cut'){
      const beats=strength>.72?2:1;
      emit(0,{type:'maps-sample',selectedMaps:true,selectedGroup:'pan',sample:`selectedCut${index%4}`,offset:(up?0:2)*60/142,length:beats*sec,rate:timing.bpm/142,level:.95,amount:o.packetCut,velocity:Math.round((82+24*strength)*gain),role:'packet-cut'});
      this.nextBeat=first+beats+1;
     }else{
      emit(0,{type:'maps-sample',sample:`swan${index%4}`,amount:o.packetGlitch,velocity:Math.round((76+25*strength)*gain),length:.16+.16*strength,brightness:.55,movement:strength,role:'packet-swan'});
      this.nextBeat=first+1.5;
     }
    }else if(palette==='machined'&&o.additionLevel>0){
     const beats=strength>.72?1:.5;
     emit(0,{type:'maps-sample',sample:'machined',phrase:true,beats,length:beats*sec,offsetBeats:((up?index:7-index)%8+8)%8*2,sourceBpm:125,amount:o.additionLevel*(.65+.35*strength),velocity:Math.round((82+24*strength)*gain),tension:.25+.35*strength,movement:strength,role:'packet-machined'});
    }
   }else if(palette==='machined'&&o.additionLevel>0){
    const beats=strength>.72?1: .5;
    emit(0,{type:'maps-sample',sample:'machined',phrase:true,beats,length:beats*sec,offsetBeats:((up?index:7-index)%8+8)%8*2,sourceBpm:125,amount:o.additionLevel*(.65+.35*strength),velocity:Math.round((82+24*strength)*gain),tension:.25+.35*strength,movement:strength,role:'packet-machined'});
   }else if(palette==='percussion'&&o.upper>0){
    const notes=up?[125,121,124,122]:[124,126,125,121];
    for(let n=0;n<count;n++)emit(n*.5,{type:'reference',note:notes[(index+n)%notes.length],velocity:Math.round((68+37*strength)*(n?.72:1)*Math.sqrt(o.upper)*gain),length:.12,role:'packet-percussion'});
   }
   // Sparse low answers share the next kick, rather than creating a second
   // thump on an arbitrary sixteenth. Upper packet colours keep their timing.
   const lowBeat=Math.ceil(first-1e-8);
   if(!o.phrasePanning&&!solo&&lowBeat-this.lastGrowl>=4&&o.bass>0){
    this.lastGrowl=lowBeat;emit(lowBeat-first,{type:'maps-sample',sample:'growl',kickAligned:true,velocity:Math.round((64+24*strength)*gain),amount:o.bass*(palette==='machined'?.45:.7),length:.25+.18*strength,brightness:o.tone,role:'packet-growl'});
   }
   this.last={sourceId:packet.id,strength,palette,role:this.queue.find(h=>h.sourceId===packet.id&&h.role!=='packet-growl')?.role||'space',at:now};
  }
  const ready=this.queue.filter(h=>h.at<=now+.09&&h.at>=now-.025);this.queue=this.queue.filter(h=>h.at>now+.09);
  return ready;
 }
 status(){return {...this.cycle.status(this.beat??0),packetLayers:this.enabled,packetPhraseStage:this.phraseStage,packetLayerGain:this.outputGain,packetWindowNumber:this.windowNumber,packetLayerFamily:this.family,packetWindowProgress:unit(this.charge/this.threshold),packetWindowCharge:this.charge,packetWindowLeft:this.windowStart===null?0:Math.max(0,this.window-(this.now-this.windowStart)),packetLayerLast:this.last};}
}
