import {neutralChordNotes} from './neutral-grains.js';

// Packet arrivals advance this contour; it has no clock or note queue of its own.
// Size sets the centre, while similar sizes walk through nearby chord tones.
export class NeutralGlassPhrase {
 reset(){this.last=null;}
 next(reply,{bytes,music,closeness,at}){
  const chord=neutralChordNotes(music,Math.min(2,Math.floor(closeness*3))).map(n=>n+12);
  const notes=[...new Set([...chord,...chord.map(n=>n+12)])].filter(n=>n<=96).sort((a,b)=>a-b);
  const key=notes.join(','),extra=Math.min(3,Math.floor(Math.log2(Math.max(1,bytes/8000))/2));
  const anchor=Math.min(notes.length-2,notes.indexOf(reply.note)+extra);
  const lo=Math.max(0,anchor-1),hi=Math.min(notes.length-1,anchor+2),previous=this.last;
  const continuing=previous&&previous.key===key&&at>=previous.at&&at-previous.at<=1.2;
  let index=anchor,direction=1;
  if(continuing){
   direction=anchor===previous.anchor?previous.direction:Math.sign(anchor-previous.anchor);
   if(anchor===previous.anchor)index=previous.index+direction;
   if(index>hi){direction=-1;index=hi-1;}
   if(index<lo){direction=1;index=lo+1;}
   index=Math.max(lo,Math.min(hi,index));
   // A size change can land on the last ornament. Move one chord tone instead.
   if(index===previous.index){
    if(index+direction>hi||index+direction<lo)direction=-direction;
    index+=direction;
   }
  }
  this.last={key,at,index,anchor,direction};
  const note=notes[index],lift=Math.max(0,Math.min(1,(note-reply.note)/12));
  // Different pitches overlap more fully than repeated samples: trim dense phrases.
  const density=continuing&&at-previous.at<.4?.86:1;
  return {...reply,note,gain:reply.gain*density*(1-.12*lift)};
 }
}
