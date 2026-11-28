// Keep each overlapping phrase's own melodic memory. Background and Send notes
// must not become the typing line's "previous note" and pull it around.
export class PianoTypingLine {
 constructor(){this.lines=new Map();this.last=null;}
 keys(pitch,hit,now){
  for(const [id,line] of this.lines)if(now-line.at>5)this.lines.delete(id);
  const id=hit.layerId??hit.cue,line=this.lines.get(id);
  const palette=pitch.allowed,previous=line?.note??(now-(this.last?.at??-Infinity)<3?this.last.note:pitch.anchor);
  const centre=palette.reduce((a,n,i)=>Math.abs(n-previous)<Math.abs(palette[a]-previous)?i:a,0);
  // Adjacent chord/scale steps let Genie improvise a connected line. Distance
  // changes remap this centre immediately; no old register can hold it back.
  let keys=palette.filter((_,i)=>Math.abs(i-centre)<=1);
  if(hit.role==='accent'&&hit.tension>.4){const upper=keys.filter(n=>n>=palette[centre]);if(upper.length>1)keys=upper;}
  if(line?.repeats>=1&&keys.length>1)keys=keys.filter(n=>n!==line.note);
  return keys.length?keys:palette;
 }
 chord(hit){return this.lines.get(hit.layerId??hit.cue)?.notes||[];}
 played(hit,note,now,notes=[note],harmonyStep){
  if(!Number.isInteger(note))return;
  const id=hit.layerId??hit.cue,old=this.lines.get(id);
  const line={note,notes,harmonyStep,at:now,repeats:old?.note===note?(old.repeats||0)+1:0};
  this.lines.set(id,line);this.last=line;
 }
}
