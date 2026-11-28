const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{const t=clamp(x);return t*t*(3-2*t);};
const bankFor=bpm=>[130,132,142,144].reduce((a,b)=>Math.abs(b-bpm)<Math.abs(a-bpm)?b:a,142);
export const ROLL_FADE_BEATS=1,ROLL_QUIET_SECONDS=.2,ROLL_RETURN_SECONDS=.45;
// One low foundation at a time: leave the native kick's body clear until the
// recorded roll takes over. The same curve gives it back during the return.
export const panningRollHighpass=mix=>20+340*(1-clamp(mix));
// Sound releases independently of musical memory. A pause earns no progress;
// resuming re-enters on the current clock, never replays missed packets/hits.
export class PanningRoll {
 constructor(){this.clear();}
 clear(){this.progress=0;this.activeProgress=0;this.episodes=0;this.episodeActive=0;this.episodeCounted=false;this.audibleEntry=null;this.silent=false;this.soloProgress=0;this.lastActive=-Infinity;this.start=null;this.hats=null;this.end=null;this.release=null;this.releaseMix=0;this.next=null;this.phase='off';this.returnBeats=null;this.smoothReturn=false;this.buildBeats=8;this.hatBeats=12;}
 update({now,beat,bpm,dt,energy,enabled,blocked,silent=false,options={}}){
  this.bpm=bpm;this.releaseEvent=null;
  if(!enabled||blocked){
   const sounding=!['off','idle'].includes(this.phase);this.clear();
   if(sounding)this.releaseEvent={seconds:.18};
   return;
  }
  const layered=!!options.layeredPanning,hold=layered?options.rollGap:ROLL_QUIET_SECONDS,memory=layered?Math.max(hold+.25,options.rollMemory):Infinity;
  this.phrase=layered&&!!options.phrasePanning;this.hatBeats=this.phrase?4:12;this.entryBeats=this.phrase?8:ROLL_FADE_BEATS;this.silent=silent;
  this.buildBeats=layered?(options.rollBuildBeats??24):8;
  this.hold=hold;this.memory=memory;this.now=now;
  const active=energy>.02,elapsed=Math.min(.1,Math.max(0,dt));
  // Expire before accepting a new gesture so returning after a long silence
  // cannot revive an old hats stage. Ordinary gesture gaps retain progress.
  if(layered&&now-this.lastActive>=memory){
   this.progress=0;this.activeProgress=0;this.episodes=0;this.episodeActive=0;this.episodeCounted=false;this.soloProgress=0;this.audibleEntry=null;
  }
  // Meter gaps shorter than 650 ms belong to one traffic episode. A single
  // download cannot become six gestures just because the meter flickers.
  if(this.phrase&&now-this.lastActive>=.65){this.episodeActive=0;this.episodeCounted=false;}
  if(active)this.lastActive=now;
  if(this.release!==null){
   if(beat<this.release+(this.returnBeats??ROLL_RETURN_SECONDS*bpm/60))return;
   const finishedSmooth=this.smoothReturn;
   this.start=this.hats=this.end=this.release=this.next=null;this.phase='idle';
   this.smoothReturn=false;this.returnBeats=null;
   if(finishedSmooth){this.releaseEvent={seconds:.02};return;}
  }
  if(active){
   if(this.phrase){
    this.episodeActive+=elapsed;
    if(!this.episodeCounted&&this.episodeActive>=.12){this.episodes=Math.min(6,this.episodes+1);this.episodeCounted=true;}
    this.activeProgress=Math.min(this.buildBeats,this.activeProgress+elapsed*bpm/60*(.8+.2*clamp(energy)));
    this.progress=Math.min(this.buildBeats,Math.max(this.activeProgress,this.episodes*this.buildBeats/6));
    if(!silent)this.audibleEntry??=beat;
   }else this.progress=Math.min(this.buildBeats,this.progress+elapsed*bpm/60*(.55+.45*clamp(energy)));
   if(!layered&&this.start!==null&&beat>=this.start)this.soloProgress=Math.min(12,this.soloProgress+elapsed*bpm/60);
   if(this.phase==='off'||this.phase==='idle')this.phase='background';
  }
  // The opening credits activity only: no queued notes, handover, solo clock
  // or hats. Fresh activity after the opening starts the audible response.
  if(silent)return;
  if(this.phase==='off'||this.phase==='idle')return;
  if(now-this.lastActive>=hold){
   if(this.phrase){
    // No loop has sounded yet: retain the earned activity, not a queued solo.
    if(this.start===null||beat<this.start-this.entryBeats){
     this.start=this.hats=this.next=null;this.phase='idle';return;
    }
    // Fade immediately, landing on the existing half-time kick grid. Never
    // wait another complete bar or start a second kick underneath the roll.
    const end=Math.ceil((beat+.5)/2)*2;
    this.releaseMix=this.mix(beat);this.release=beat;this.returnBeats=end-beat;
    this.end=end;this.smoothReturn=true;this.phase='return';return;
   }
   this.smoothReturn=layered||this.start!==null&&beat>=this.start;
   if(this.start!==null&&beat<this.start){this.start=null;this.hats=null;}
   // Mirror the entrance: only the final beat before a bar fades. Keep the
   // normal kick out until that bar, rather than mixing two low rhythms.
   const end=this.smoothReturn?Math.ceil((beat+ROLL_FADE_BEATS+.25)/4)*4:beat;
   const from=this.smoothReturn?end-ROLL_FADE_BEATS:beat;
   this.releaseMix=this.mix(from);this.release=from;this.returnBeats=this.smoothReturn?ROLL_FADE_BEATS:null;
   this.end=end;this.phase='return';
   if(!this.smoothReturn)this.releaseEvent={seconds:ROLL_RETURN_SECONDS};return;
  }
  if(this.start===null&&this.progress>=this.buildBeats&&(!this.phrase||active)){
   // Give the original recording two bars to arrive; the low foundation
   // changes over the final two beats on the same clock.
   this.start=Math.ceil(Math.max(beat+this.entryBeats+.25,this.phrase?(this.audibleEntry??beat)+2.5:0)/4)*4;
   // Every entrance gets a whole bass-only bar, including quick resumptions.
   this.hats=this.start+(this.phrase?this.hatBeats:Math.max(0,this.hatBeats-this.soloProgress));
   // Hats remain on the same offbeat grid after a pause.
   this.hats=Math.ceil(this.hats/4)*4;
  }
  // Once the solo has begun, its musical bars run through allowed gaps.
  // Silence before the entrance never earns buildup, and long quiet releases.
  if(layered&&this.start!==null&&beat>=this.start)this.soloProgress=Math.min(this.hatBeats,this.soloProgress+elapsed*bpm/60);
  if(this.start!==null&&beat>=this.start-this.entryBeats)this.phase=beat<this.start?'blending':beat>=this.hats?'hats':'solo';
 }
 entryMix(beat){return this.start===null?0:smooth((beat-(this.start-(this.entryBeats??1)))/(this.entryBeats??1));}
 mix(beat){
  if(this.release!==null)return this.releaseMix*(1-smooth((beat-this.release)/(this.returnBeats??ROLL_RETURN_SECONDS*this.bpm/60)));
  const beats=this.phrase?2:ROLL_FADE_BEATS;
  return this.start===null?0:smooth((beat-(this.start-beats))/beats);
 }
 gain(beat){return ['off','idle'].includes(this.phase)?0:this.smoothReturn&&this.release!==null?1-smooth((beat-this.release)/this.returnBeats):1;}
 // The entrance retains the outgoing kick. On return, let the recorded loop
 // finish its final beat before admitting the next regular kick attack.
 owns(beat){return this.start!==null&&(beat>=this.start-1e-8||this.phrase&&beat>this.start-2+1e-8)&&(this.release===null||this.smoothReturn&&beat<this.end-1e-8);}
 take(now,timing,options,gain,pulse){
  const out=[],sec=60/timing.bpm,bank=bankFor(timing.bpm),start=this.start,recorded=!!options.phrasePanning,pulseSample=`${recorded?'aPulse':'aCleanPulse'}${bank}`;
  if(this.releaseEvent)out.push({type:'maps-pan-release',at:now,velocity:1,length:this.releaseEvent.seconds});
  if(this.silent||['off','idle'].includes(this.phase)||!(pulse>0)||this.release!==null&&!this.smoothReturn)return out;
  this.next=Math.max(this.next??-Infinity,Math.ceil((timing.beat-.025/sec)*4));
  while(timing.timeFor(this.next/4)<=now+.09){
   const beat=this.next++/4,at=timing.timeFor(beat),step=((Math.round(beat*4)%16)+16)%16;
   if(this.smoothReturn&&beat>=this.end-1e-8)continue;
   const solo=start!==null&&beat>=start;
   const emit=extra=>out.push({type:'maps-sample',cVoice:true,rollingPan:true,amount:options.curatedPanning?1:options.voiceReferenceLevel,velocity:110*gain,at,section:'panning-roll',responsive:false,origin:'panning-roll',...extra});
   const pulseLevel=.72*(options.curatedPanning?options.rollingLevel:1)*Math.max(.8,pulse);
   // Loop the same clock-aligned source for the two-bar entrance. One
   // source and one envelope avoid a level jump halfway through the fade.
   const entry=this.entryBeats??ROLL_FADE_BEATS;
   if(start!==null&&beat===start-entry)emit({sample:pulseSample,directRecording:recorded,part:'pan-handover',level:pulseLevel,length:entry*sec,offset:((4-entry)%4+4)%4*60/bank,...(entry>4?{loopSeconds:4*60/bank}:{}),rate:timing.bpm/bank,hp:20,lp:18000,fade:.008,rollFade:entry*sec,rollFadeFrom:0,role:'pan-handover'});
   if(solo&&step===0)emit({sample:pulseSample,directRecording:recorded,part:'pan-pulse',level:pulseLevel,length:4*sec,rate:timing.bpm/bank,hp:20,lp:18000,fade:recorded?.001:.008,role:'pan-solo-pulse'});
   if(!this.phrase&&solo&&beat>=this.hats&&[2,6,10,14].includes(step))emit({sample:'aNoiseHat',part:'pan-hat',level:.36*(options.layeredPanning?Math.sqrt(options.panningHat):1)*(step===6||step===14?1:.88)*smooth((beat-this.hats)/4),length:.18,rate:1,hp:2500,lp:11000,fade:.002,role:'pan-offbeat-hat'});
  }
  return out;
 }
 status(beat){const quiet=Math.max(0,(this.now??0)-this.lastActive);return {rollingPanPhase:this.phase,rollingPanMix:this.mix(beat),rollingPanGain:this.gain(beat),rollingPanStart:this.start,rollingPanProgress:clamp(this.progress/this.buildBeats),rollingPanEpisodes:this.episodes,rollingPanOpening:this.silent,rollingPanSoloProgress:this.soloProgress/this.hatBeats,rollingPanEnd:this.end,rollingPanReturnLeft:this.smoothReturn?Math.max(0,(this.end-beat)*60/this.bpm):0,rollingPanHoldLeft:Number.isFinite(quiet)?Math.max(0,(this.hold??0)-quiet):0,rollingPanMemoryLeft:Number.isFinite(this.memory)&&Number.isFinite(quiet)&&this.progress>0?Math.max(0,this.memory-quiet):0};}
}
