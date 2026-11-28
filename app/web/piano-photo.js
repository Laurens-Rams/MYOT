import {actionHits} from './whatsapp-phrases.js';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

// The Synth adapter keeps its existing, lighter foreground bloom.
export function photoBloomHits(context,cue,options){
 const notes=actionHits(context,cue,options);
 return notes.map((hit,i)=>{
  const position=i/Math.max(1,notes.length-1),arch=Math.sin(Math.PI*position),last=i===notes.length-1;
  return {...hit,photoChord:true,photoPosition:position,chordVoices:last?4:3,registerReach:2,
   preserveArticulation:true,duration:last?.95:.65,release:last?2.3:1.7,
   velocity:clamp((.62+.12*arch+(last?.06:0))*(options.foreground??1),.05,.92),
   accent:.18+(.18+.18*arch)*(options.expression??.75)};
 });
}

export function pianoPhotoSize(cue){
 const bytes=Number.isFinite(cue.bytes)&&cue.bytes>0?cue.bytes:null;
 // A musical transfer-size range, not a reconstruction of the image file.
 // Log spacing leaves small uploads expressive without huge ones running away.
 return {bytes,size:bytes===null?.5:clamp(Math.log2(bytes/16000)/Math.log2(4000000/16000),0,1)};
}

export function pianoPhotoHits(context,cue,o){
 const {bytes,size}=pianoPhotoSize(cue),spread=clamp(o.photoSpread??1,.3,1.7);
 const waves=3+Math.round(2*size),rollVoices=4+Math.round(5*size);
 const voices=clamp(Math.round((o.sendMaxVoices??8)*(o.sendFullness??1))+1+Math.round(3*size),6,15);
 // Larger uploads bring chord openings up to 20% closer. Fit their extra roll
 // keys into that gap, leaving the chord attack and the next opening clear.
 const gap=Math.max(.84*spread,.8)*(1-.2*size);
 const spacing=Math.min(Math.max(.04,.065*spread),(gap-.22-.1)/(rollVoices-1));
 // Even the smallest photo starts above the strongest single text Send at
 // these settings, including its repeat buildup. Keep the user's master level.
 const foreground=o.foreground??1;
 const sendCeiling=clamp(.52*foreground*(o.sendAccent??1.6)*(1+.18*(o.sendRepeatBuild??.65)),.05,.92);
 const velocity=clamp(sendCeiling*(1.08+.06*size)+.025*foreground,.06,.98);
 const base={cue:cue.id,kind:'photo',group:'photo',note:context.anchor,photoChord:true,photoSize:size,photoBytes:bytes,
  registerReach:1.6+1.4*size,preserveArticulation:true,photoWeight:1.8+.2*size,accent:clamp(.65+.2*size+.15*(o.expression??.75),0,1)};
 const hits=[];
 for(let i=0;i<waves;i++){
  const position=i/(waves-1),at=cue.at+i*gap,final=i===waves-1;
  hits.push({...base,at,photoRole:final?'resolve':'chord',photoPosition:position,chordVoices:voices,
   duration:final?1.1+.3*size:.65+.2*size,release:final?2.3:1.7,velocity});
  if(final)continue;
  // Let the chord speak first, then unfold its current harmony upward. Each
  // key is resolved at attack time; narrow palettes leave extra slots silent.
  for(let j=0;j<rollVoices;j++)hits.push({...base,at:at+.22+j*spacing,photoRole:'roll',photoPosition:position,
   chordVoices:rollVoices,voiceIndex:j,duration:.25+.12*size,release:.65+.2*size,
   velocity:velocity*1.35*(.76+.18*j/(rollVoices-1))/Math.sqrt(rollVoices)});
 }
 return hits.sort((a,b)=>a.at-b.at);
}

export function pianoPhotoVoicing(pitch,hit){
 const chord=pitch.chord,count=Math.min(hit.chordVoices,chord.length);
 const first=Math.round(clamp(hit.photoPosition??.5,0,1)*(chord.length-count));
 const notes=chord.slice(first,first+count);
 return hit.photoRole==='roll'?(hit.voiceIndex<notes.length?[notes[hit.voiceIndex]]:[]):notes;
}
