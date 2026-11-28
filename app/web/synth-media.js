import {pianoPhotoSize} from './piano-photo.js';
import {videoSize} from './piano-video.js';
import {pianoSendSize} from './piano-send.js';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

// A finite cue-earned melody: data size changes count, pace and contour reach.
// Pitches are resolved in the current distance/chord window at every attack.
function phrase(context,cue,o,kind,size){
 const build=clamp(cue.momentum??0,0,1)*(o.sendRepeatBuild??.65),strength=size+(1-size)*build;
 const max=clamp(o.sendMaxChords??5,1,15),count=kind==='send'?Math.round(3+strength*(Math.max(3,max)-3)):
  kind==='photo'?Math.round(8+6*size):Math.round(16+12*size);
 const speed=clamp(o.sendSpeed??1,.7,1.5)*(1+.2*build),spread=kind==='photo'?(o.photoSpread??1):1;
 const seed=Math.floor(Math.log2(1+(cue.bytes||0)/64)),hits=[];let at=cue.at;
 for(let i=0;i<count;i++){
  const progress=i/Math.max(1,count-1),cycle=i%4;
  // Repeated anchor, departure and return; byte-derived rotation varies the
  // middle replies. Larger transfers lift successive peaks rather than stack.
  const home=.12+.2*strength,departure=.4+.45*strength;
  const position=i===count-1?.3:cycle===0?home:cycle===1?departure:cycle===2?.25+.15*(seed%3):.55+.2*strength;
  const melodicPosition=kind==='video'?clamp(position*.65+progress*.35,0,1):position;
  const gap=(kind==='send'?.235-.055*strength:kind==='photo'?.20-.045*size:.165-.055*size*progress)*spread/speed*(cycle===3?1.2:1);
  hits.push({at,cue:cue.id,note:context.anchor,bytes:cue.bytes,kind,group:kind,chordNote:true,pitchFraction:melodicPosition,
   synthPhrase:true,synthResonant:true,synthMedia:kind!=='send',synthSize:strength,synthBrightness:kind==='send'?.12+.13*strength:kind==='photo'?.25+.1*size:.35+.1*size,
   sendStrength:strength,sendBuild:build,strikeCount:count,chordVoices:1,registerReach:1.5,preserveArticulation:true,
   velocity:clamp((kind==='send'?.48+.18*strength:.72+.16*size)*(o.foreground??1)*(cycle===0?1:.78)*clamp((o.sendAccent??1.6)/1.6,.5,1.4),.05,.95),
   duration:gap*.82,release:kind==='video'?.28:.20});
  at+=gap;
 }
 return hits;
}
export function synthSendHits(context,cue,o){return phrase(context,cue,o,'send',pianoSendSize(cue,o).size);}
export function synthPhotoHits(context,cue,o){return phrase(context,cue,o,'photo',pianoPhotoSize(cue).size);}
export function synthVideoHits(context,cue,o){return phrase(context,cue,o,'video',videoSize(cue.bytes,o));}

export function synthPerformanceHit(hit){
 if(hit.activityPart!=='recording')return hit;
 if(hit.kind==='recordingBass')return {...hit,synthRecording:true,chordNote:true,duetOffsets:[0,10,22],
  velocity:Math.min(.85,hit.velocity*1.9),duration:Math.max(.45,hit.duration),release:.65,synthBrightness:.16};
 if(hit.kind==='recordingMelody')return {...hit,synthRecording:true,synthResonant:true,synthSize:.55,
  // Keep the original distance-paced duet clock; its upper line now speaks
  // clearly without needing extra packet arrivals while recording is held.
  velocity:Math.min(.9,hit.velocity*1.65),duration:Math.max(.2,hit.duration),release:.3,synthBrightness:.2};
 return hit;
}
export function synthActionColour(hit){
 if(hit.group==='whatsapp-send')return .12+.13*(hit.sendStrength??.5);
 return hit.synthMedia||hit.synthRecording?hit.synthBrightness:0;
}
