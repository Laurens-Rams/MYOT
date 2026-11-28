const unit=x=>Math.max(0,Math.min(1,x||0));
// One foreground percussion path, with a bounded reply after each real episode.
export class SelectedPanning {
 constructor(){this.reset();}
 reset(){this.active=0;this.episode=0;this.lastActive=-Infinity;this.armed=false;this.fill=null;this.next=null;this.nextPlayBar=-Infinity;this.fillNext=0;this.stage=0;this.sounding=false;this.quiet=true;this.cooldown=-Infinity;this.releases=[];}
 update({now,beat,bpm,dt,energy,enabled,returnEnabled,blocked,solo,soloFrom=null,soloUntil=null}){
  this.releases=[];this.bpm=bpm;this.energy=unit(energy);this.enabled=enabled;this.solo=solo;this.soloFrom=soloFrom;this.soloUntil=soloUntil;
  if(blocked||!enabled&&!returnEnabled){
   const sounding=this.sounding,fill=this.fill!==null;this.reset();
   if(sounding)this.releases.push({group:'pan',seconds:.15});if(fill)this.releases.push({group:'fill',seconds:.08});return;
  }
  if(!enabled&&this.sounding){this.releases.push({group:'pan',seconds:.15});this.sounding=false;}
  if(!returnEnabled&&this.fill!==null){this.fill=null;this.releases.push({group:'fill',seconds:.08});}
  const active=this.energy>.02,d=Math.min(.1,Math.max(0,dt));
  if(active){
   this.lastActive=now;this.quiet=false;this.episode+=d*bpm/60;
   if(enabled)this.active=Math.min(30,this.active+d*(.65+.35*this.energy));
   if(this.episode>=2)this.armed=true;
   if(this.fill!==null){this.fill=null;this.releases.push({group:'fill',seconds:.08});}
  }else if(now-this.lastActive>=.35&&!this.quiet){
   this.quiet=true;
   if(this.sounding){this.releases.push({group:'pan',seconds:.20});this.sounding=false;}
   if(returnEnabled&&this.armed&&beat>=this.cooldown){this.fill=Math.ceil(beat+.30*bpm/60);this.fillNext=0;this.cooldown=this.fill+6;}
   this.episode=0;this.armed=false;
  }
  this.stage=enabled?(this.active>=8?2:this.active>=4?1:0):0;
  if(solo&&this.sounding){this.releases.push({group:'pan',seconds:.2});this.sounding=false;}
  if(this.fill!==null&&beat>=this.fill+2)this.fill=null;
 }
 ownsFill(beat){return this.fill!==null&&beat>=this.fill&&beat<this.fill+2;}
 foreground(beat){const solo=this.soloFrom!==null&&this.soloUntil!==null?beat>=this.soloFrom&&beat<this.soloUntil:this.solo;return this.enabled&&this.stage>0&&!this.quiet&&!solo&&!this.ownsFill(beat);}
 take(now,timing,o,gain,pulse){
  const out=this.releases.map(r=>({type:'maps-selected-release',at:now,velocity:1,length:r.seconds,group:r.group}));this.releases=[];
  const sec=60/timing.bpm;
  if(this.fill!==null){
   this.fillNext=Math.max(this.fillNext,Math.ceil((timing.beat-this.fill-.025/sec)*4));
   while(this.fillNext<8&&timing.timeFor(this.fill+this.fillNext/4)<=now+.09){
    const step=this.fillNext++,at=timing.timeFor(this.fill+step/4);if(step<0)continue;
    if(step===0)out.push({type:'maps-sample',selectedMaps:true,selectedGroup:'fill',sample:'selectedBroken3',offset:2*60/142,length:2*sec,rate:timing.bpm/142,level:.85,amount:o.selectedPanningLevel,at,velocity:110*gain,origin:'selected-fill',role:'broken-return-percussion'});
    if([0,3,6,7].includes(step)&&pulse>0)out.push({type:'note',note:36,kitVoice:'kick',at,velocity:Math.round((step===0?112:step===7?66:84)*gain*pulse),length:.16,preserveAccent:true,origin:'selected-fill',role:'broken-return-kick'});
   }
  }
  this.next=Math.max(this.next??-Infinity,Math.ceil((timing.beat-.025/sec)/4));
  while(timing.timeFor(this.next*4)<=now+.09){
   const bar=this.next++,beat=bar*4,at=timing.timeFor(beat);
   if(!this.foreground(beat)||o.selectedPanningLevel<=0)continue;
   // A full bar alternates with room for the existing packet accents.
   if(bar<this.nextPlayBar)continue;
   this.sounding=true;this.nextPlayBar=bar+2;
   const family=this.stage===2?'Cut':'Broken',variant=Math.floor(bar/2)%4;
   out.push({type:'maps-sample',selectedMaps:true,selectedGroup:'pan',sample:`selected${family}${variant}`,at,length:4*sec,rate:timing.bpm/142,level:(this.stage===2?.95:.82)*(.70+.30*this.energy),amount:o.selectedPanningLevel,velocity:110*gain,origin:'selected-panning',role:this.stage===2?'panning-cut-ratchet':'panning-broken-details'});
  }
  return out;
 }
 status(beat){return {selectedPanStage:this.stage,selectedPanSeconds:this.active,selectedPanActive:this.foreground(beat),selectedPanFill:this.ownsFill(beat),selectedPanFillStart:this.fill};}
}

export function takeLunarVoice(v,now,timing,o,gain,pulse){
 const out=[],sec=60/timing.bpm,start=timing.timeFor(v.started),end=timing.timeFor(Math.min(v.until,v.deadline));
 if(!Number.isFinite(start)||now>=end||v.releaseAt!==null)return out;
 v.next=Math.max(v.next,Math.ceil((now-.025-start)/sec*4));
 while(start+v.next*sec/4<=now+.09){
  const n=v.next++,at=start+n*sec/4,bar=Math.floor(n/16),step=n%16;if(at<start||at>=end)continue;
  if(step===0)out.push({type:'maps-sample',selectedMaps:true,selectedGroup:'voice',sample:`selectedLunar${bar%4}`,at,length:Math.min(4*sec,end-at),rate:timing.bpm/142,amount:o.voiceReferenceLevel,level:.94,trebleDb:-4.5,velocity:110*gain,origin:'voice-reference',role:'lunar-microphone-phrase'});
  if(step%4===0&&pulse>0)out.push({type:'note',note:36,kitVoice:'kick',at,length:.22,velocity:Math.round([120,110,117,112][step/4]*gain*Math.max(.8,pulse)),preserveAccent:true,voiceCore:true,origin:'voice-reference',role:'lunar-native-kick'});
 }
 return out;
}
