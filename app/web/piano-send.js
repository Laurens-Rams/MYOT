import {estimateTextCharacters} from './text-length-estimate.js';
import {pitchAtFraction} from './piano-activity-pitch.js';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const SEND_GESTURES={rising:'Size-led · rolling into rising',blocks:'Strong block chords',cascade:'Rolling arpeggios'};

export function pianoSendSize(cue,options={}){
 // Use the very same frozen character estimate as the display. Uncalibrated
 // exchanges use a medium musical response, never a made-up character count.
 const characters=Object.hasOwn(cue,'characters')?cue.characters:
  cue.sourceKind==='send_candidate'?null:estimateTextCharacters(cue.bytes).characters;
 const known=Number.isFinite(characters)&&characters>=0;
 return {characters:known?characters:null,size:known?clamp(characters/(options.sendCharactersMax??100),0,1):.5};
}

// A bounded performance gesture, not a stored melody. Chord inversions and run
// pitches are chosen later, at each attack, in the CURRENT distance register.
export function pianoSendHits(context,cue,o){
 const {characters,size}=pianoSendSize(cue,o),gesture=o.sendGesture||'rising';
 const build=clamp(cue.momentum??0,0,1)*(o.sendRepeatBuild??.65);
 const strength=size+(1-size)*build,adaptive=gesture==='rising';
 const strikes=1+Math.round(strength**.85*((o.sendMaxChords??8)-1));
 const maxVoices=o.sendMaxVoices??8,fullness=o.sendFullness??1;
 const voices=clamp(Math.round((3+(maxVoices-3)*strength)*fullness),2,maxVoices);
 const reach=1+((o.sendReach??3)-1)*strength,speed=(o.sendSpeed??1)*(1+.32*build);
 const interval=(.43-.2*strength)/speed,hits=[];
 const base={cue:cue.id,kind:'send',group:'send',sendGesture:gesture,sendSize:size,sendStrength:strength,sendBuild:build,characters,registerReach:reach,preserveArticulation:true,strikeCount:strikes,
  note:context.anchor,velocity:clamp((.32+.2*strength)*(o.foreground??1)*(o.sendAccent??1.6)*(1+.18*build),.05,.92),accent:(.18+.45*strength+.25*build)*(o.expression??.75)};
 const chord=(at,index,final=false)=>{
  const count=final?voices:Math.max(2,Math.round(voices*(.65+.35*index/Math.max(1,strikes-1))));
  const position=strikes===1?.5:.12+.76*index/(strikes-1);
  const roll=gesture==='cascade'&&!final&&strength>0||adaptive&&(!final||strength<.35);
  if(roll){
   const spacing=Math.min((adaptive?.065-.035*strength:.035)/speed,interval/(count+1));
   for(let j=0;j<count;j++)hits.push({...base,at:at+j*spacing,sendRole:'rolled',strikeIndex:index,chordVoices:count,chordPosition:position,voiceIndex:j,
    duration:final?.45+.25*strength:.18+.12*strength,release:final?.85+.5*strength:.28,
    // Rolled voices overlap; keep the same per-chord gain as a block voicing.
    velocity:base.velocity*(final?.95:.85)/Math.sqrt(count)});
  }else hits.push({...base,at,sendRole:final?'resolve':'chord',strikeIndex:index,chordVoices:count,chordPosition:position,
   duration:final?.45+.25*strength:.18+.06*strength,release:final?.85+.5*strength:.2,velocity:base.velocity*(final?1:.88)});
 };
 if(strikes===1){chord(cue.at,0,true);return hits;}
 for(let i=0;i<strikes-1;i++)chord(cue.at+i*interval,i);
 let finalAt=cue.at+(strikes-1)*interval;
 if(gesture!=='blocks'&&strength>=.25&&(o.sendRun??1)>0){
  const mix=adaptive?.4+.6*clamp((strength-.25)/.75,0,1):1;
  const count=Math.round((4+10*strength)*(o.sendRun??1)*mix);
  for(let i=0;i<count;i++){
   const progress=i/Math.max(1,count-1);
   hits.push({...base,at:finalAt,sendRole:'run',runPosition:progress,
    duration:.13,release:.2,velocity:base.velocity*(.6+.17*progress),accent:.25+.2*strength});
   finalAt+=Math.max(.025,(adaptive?(.095-.025*strength)*(1-.35*progress*strength):.07)/speed);
  }
  finalAt+=.06;
 }
 chord(finalAt,strikes-1,true);
 return hits.sort((a,b)=>a.at-b.at);
}

export function pianoSendVoicing(pitch,hit){
 if(hit.sendRole==='run')return [pitchAtFraction(pitch.allowed,hit.runPosition)];
 const palette=pitch.chord,count=Math.min(hit.chordVoices,palette.length);
 const start=Math.round(clamp(hit.chordPosition??.5,0,1)*(palette.length-count));
 const notes=palette.slice(start,start+count);
 // A narrow distance/chord palette may contain fewer keys than the requested
 // fullness. Extra roll slots are rests, not repeated hits on its highest key.
 return hit.sendRole==='rolled'?(hit.voiceIndex<notes.length?[notes[hit.voiceIndex]]:[]):notes;
}

export class PianoSendLine {
 constructor(){this.lines=new Map();}
 notes(pitch,hit,now){
  for(const [id,line] of this.lines)if(now-line.at>8)this.lines.delete(id);
  const notes=pianoSendVoicing(pitch,hit);
  if(hit.sendRole!=='run'||!notes.length)return notes;
  const id=hit.layerId??hit.cue,previous=this.lines.get(id);
  // Fraction-to-key mapping can ask for 14 slots from only 5 chord tones.
  // Hold through repeated slots; each new pitch still follows today's distance.
  if(previous?.note===notes[0])return [];
  this.lines.set(id,{note:notes[0],at:now});return notes;
 }
}
