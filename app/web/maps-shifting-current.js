import {CURRENT_SEED,CURRENT_CALL,CURRENT_ANSWER} from './maps-current-notes.js';
import {requestCurrentPhrase} from './maps-current-genie.js';
const unit=x=>Math.max(0,Math.min(1,Number(x)||0));
const bankFor=bpm=>[130,132,142,144].reduce((a,b)=>Math.abs(b-bpm)<Math.abs(a-bpm)?b:a,142);
let serial=0;
export class ShiftingCurrent {
 constructor({generate=requestCurrentPhrase}={}){this.generate=generate;this.key='current-'+(++serial);this.epoch=0;this.clear();}
 clear(){this.epoch++;this.dropStart=null;this.dropEnd=null;this.hatStart=null;this.anchor=null;this.next=null;this.energy=0;this.progress=0;this.activeSeconds=0;this.gain=0;this.phrase={call:[...CURRENT_SEED.call],answer:[...CURRENT_SEED.answer]};this.pending=null;this.requested=-1;this.revision=0;this.genie='selected phrase';this.gestures=[];this.accents=new Map();this.accentBar=-Infinity;this.panEnd=null;this.lastTyped=null;}
 owns(beat){return this.dropStart!==null&&beat>=this.dropStart&&beat<this.dropEnd;}
 mix(beat){return this.dropStart===null||beat<this.dropStart?0:beat<this.dropEnd?1:1-unit((beat-this.dropEnd)/(.6*this.bpm/60));}
 startDrop(beat,beats,source){this.dropStart=beat;this.dropEnd=beat+beats;this.source=source;this.anchor=beat;this.next=null;this.pending=null;this.requested=-1;this.epoch++;}
 update({now,timing,o,roll,typedDrop=null,blocked=false,energy=0,packets=[]}){
  const {beat,bpm}=timing,dt=Math.min(.1,Math.max(0,now-(this.now??now)));this.now=now;this.bpm=bpm;this.beat=beat;this.release=false;
  if(!o.shiftingCurrent||o.shiftingCurrentLevel<=0||blocked){
   const was=this.anchor!==null;this.clear();this.release=was;return;
  }
  this.energy=unit(energy);
  if(this.dropEnd!==null&&beat>=this.dropEnd+.6*bpm/60){this.dropStart=null;this.dropEnd=null;this.anchor=null;this.hatStart=null;this.gain=0;this.activeSeconds=0;this.accents.clear();}
  if(typedDrop!==null&&typedDrop!==this.lastTyped){this.lastTyped=typedDrop;this.startDrop(typedDrop,o.dropBeats,'search');}
  // Quiet panning returns to the idle groove; only an explicit search lands a drop.
  if(this.dropStart===null&&roll.start!==null&&roll.hats!==null&&beat>=roll.hats-.25&&roll.end===null){
   if(this.hatStart!==roll.hats){this.hatStart=roll.hats;this.anchor=roll.hats;this.next=null;this.requested=-1;}
  }else if(this.dropStart===null&&!roll.owns(beat)&&this.hatStart!==null){this.hatStart=null;this.anchor=null;this.next=null;this.accents.clear();this.release=true;}
  const active=this.anchor!==null&&beat>=this.anchor;
  if(active&&energy>.02)this.activeSeconds=Math.min(20,this.activeSeconds+dt*(.55+.45*energy));
  this.progress=unit(this.activeSeconds/6);
  const target=this.owns(beat)?(.72+.28*Math.sqrt(this.energy)):active&&this.dropStart===null&&energy>.02?Math.sqrt(this.energy)*(.12+.88*this.progress):0;
  this.gain+=(target-this.gain)*(1-Math.exp(-dt/(target>this.gain?.5:.12)));
  if(this.dropEnd!==null&&beat>=this.dropEnd)this.gain=this.mix(beat)*.72;
  for(const e of packets){
   this.gestures.push(Math.max(0,Math.min(7,Math.round(Math.log2(1+e.up+e.down)/2)+(e.down>e.up?1:-1))));if(this.gestures.length>12)this.gestures.shift();
   if(!active||this.energy<=.02||e.strength<.3)continue;
   const step=Math.max(this.next??-Infinity,Math.ceil((timing.beat+(e.at-now)*bpm/60)*4));
   const old=this.accents.get(step);if(!old||old.strength<e.strength)this.accents.set(step,{...e});
  }
  if(active&&this.energy>.02){
   const cycle=Math.floor((beat-this.anchor)/16);
   if(cycle!==this.requested){
    this.requested=cycle;const epoch=this.epoch;this.genie='generating';
    Promise.resolve(this.generate(this.key,this.phrase,this.gestures.length?this.gestures:[4,6,2,5],bpm)).then(phrase=>{
     if(epoch!==this.epoch)return;
     if(phrase){this.pending=phrase;this.genie='ready';}else this.genie='repeating selected phrase';
    }).catch(()=>{if(epoch===this.epoch)this.genie='repeating selected phrase';});
   }
  }
 }
 take(now,timing,o,packetGain,pulseGain){
  const out=[],sec=60/timing.bpm;
  if(this.release)out.push({type:'maps-current-release',at:now,velocity:1,length:.18});
  if(this.anchor===null)return out;
  this.next=Math.max(this.next??-Infinity,Math.ceil((timing.beat-.025/sec)*4),Math.round(this.anchor*4));
  while(timing.timeFor(this.next/4)<=now+.09){
   const n=this.next++,beat=n/4,at=timing.timeFor(beat),local=n-Math.round(this.anchor*4),pos=((local%32)+32)%32,bar=Math.floor(local/16),drop=this.owns(beat),tail=this.dropEnd!==null&&beat===this.dropEnd;
   if(this.dropEnd!==null&&beat>this.dropEnd)continue;
   if(local>0&&local%64===0&&this.pending&&this.activeSeconds>=2){this.phrase=this.pending;this.pending=null;this.revision++;}
   const phase=this.revision%3;
   const emit=extra=>out.push({type:'maps-sample',currentVoice:true,origin:'shifting-current',section:'shifting-current',at,velocity:110*packetGain,amount:o.shiftingCurrentLevel,beat,anchor:this.anchor,responsive:false,...extra});
   if((drop||tail)&&local%16===0&&pulseGain>0)emit({currentDrum:true,sample:`aCleanPulse${bankFor(timing.bpm)}`,part:'current-pulse',level:.72*Math.max(.8,pulseGain),length:tail?.625:4*sec,rate:timing.bpm/bankFor(timing.bpm),hp:20,lp:18000,fade:.001,role:tail?'current-return-tail':'current-drop-pulse'});
   if(tail)continue;
   if(drop){
    if([2,6,10,14].includes(local%16)){
     emit({currentDrum:true,sample:'aNoiseHat',level:.36,length:.18,hp:2500,lp:11000,role:'current-hat'});
     emit({currentDrum:true,sample:'current:bass',level:.8*(local%16===2?1:.78),length:.19,role:'current-low-bass'});
    }
    if([4,12].includes(local%16))emit({currentDrum:true,sample:'searchSnare',level:.16,length:.14,hp:230,lp:6000,role:'current-snare'});
    if(local===0)emit({currentDrum:true,sample:'searchOpen',level:.24,length:.3,hp:2700,lp:11000,role:'current-open'});
    if(bar>=1&&this.energy>.25&&this.progress>.3&&local%16===0&&bar%4!==3)emit({currentDrum:true,sample:'machined',level:.1*(.7+.3*this.energy),length:4*sec,rate:timing.bpm/120,offset:bar%2*2,hp:1400,lp:5000,role:'current-machined'});
   }
   const gain=drop?1:this.gain;
   if(gain<.008||!drop&&this.energy<=.02)continue;
   if(pos===0)emit({sample:`current:pad-${phase}`,level:1,length:8*sec,role:'current-pad'});
   const ci=CURRENT_CALL.indexOf(pos),ai=CURRENT_ANSWER.indexOf(pos),accent=this.accents.get(n);
   if(ci>=0)emit({sample:`current:call-${phase}-${this.phrase.call[ci]}`,noteTarget:this.phrase.call[ci],level:(.78+.33*this.energy)*(accent?1.2:1),length:1.65*sec,role:'current-call',colour:this.energy});
   if(ai>=0&&(drop||this.progress>.35||ai%2===0)){
    emit({sample:`current:answer-${this.phrase.answer[ai]}`,noteTarget:this.phrase.answer[ai],level:(.75+.4*this.energy)*(accent?1.2:1),length:.5*sec,role:'current-answer',colour:this.energy});
    emit({sample:`current:grain-${phase}-${ai}`,level:1,length:.35*sec,role:'current-grain',colour:this.energy});
   }
   if(accent&&this.accentBar!==Math.floor(beat/4)){
    this.accentBar=Math.floor(beat/4);
    if(ci<0&&ai<0)emit({sample:`current:answer-${this.phrase.answer[n%8]}`,noteTarget:this.phrase.answer[n%8],level:.7+.4*accent.strength,length:.55*sec,role:'current-packet-accent',sourceId:accent.id,colour:1});
   }
   for(const step of this.accents.keys())if(step<=n)this.accents.delete(step);
  }
  return out;
 }
 status(){return {currentMix:this.mix(this.beat),currentGain:this.gain,currentStage:this.owns(this.beat)?'drop':this.dropStart!==null?'landing':this.hatStart!==null?'hats':'off',currentStart:this.dropStart,currentEnd:this.dropEnd,currentProgress:this.progress,currentRevision:this.revision,currentGenie:this.genie};}
}
