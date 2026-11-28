// The actual A audition's pitch-preserved recorded pulse, paced by the live clock.
const bankFor=bpm=>[130,132,142,144].reduce((a,b)=>Math.abs(b-bpm)<Math.abs(a-bpm)?b:a,132);
export function takeAVoice(v,now,timing,options,gain,pulse,movement){
 const bpm=timing.bpm,sec=60/bpm,bank=bankFor(bpm),start=timing.timeFor(v.started),out=[],tailSeconds=.6;
 if(!Number.isFinite(start)||now>=timing.timeFor(v.until)||v.releaseAt!==null&&!['Voice phrase finished','Preview finished'].includes(v.reason))return out;
 const emit=(at,extra)=>out.push({type:'maps-sample',cVoice:true,amount:options.voiceReferenceLevel,velocity:110*gain,at,voiceBpm:bpm,section:'voice-a',responsive:false,origin:'voice-reference',...extra});
 // One cleaned pulse stays unchanged throughout. Hats are isolated one-shots,
 // never the mixed excerpt that also contains an unwanted pitched sound.
 v.next=Math.max(v.next,Math.ceil((now-.025-start)/sec*4));
 while(start+v.next*sec/4<=now+.09){
  const n=v.next++,beat=n/4,at=start+beat*sec,bar=Math.floor(n/16),step=n%16,total=options.voiceBeats||16;
  if(at<start||beat>total)continue;
  if(beat===total){
   // An overlapping tail lets the old and new kicks exchange gain on the same
   // beat; stopping the last bar here would remove the return's first kick.
   if(pulse>0)emit(at,{sample:`aCleanPulse${bank}`,part:'a-tail',voiceTail:true,level:.72*Math.max(.8,pulse),length:tailSeconds+.025,rate:bpm/bank,hp:20,lp:18000,fade:.001,role:'a-return-overlap'});
   continue;
  }
  const soloBars=Math.max(1,Math.floor(total/8)),solo=bar<soloBars;
  if(step===0&&pulse>0)emit(at,{sample:`aCleanPulse${bank}`,part:'a-body',level:.72*Math.max(.8,pulse),length:4*sec,rate:bpm/bank,hp:20,lp:18000,fade:.001,role:'a-recorded-pulse'});
  if(!solo&&[2,6,10,14].includes(step))emit(at,{sample:'aNoiseHat',part:'a-hat',level:.36*(step===6||step===14?1:.88),length:.18,rate:1,hp:2500,lp:11000,fade:.002,role:'a-offbeat-hat'});
 }
 return out;
}
