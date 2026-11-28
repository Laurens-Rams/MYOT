// Longer arrangements use the same acoustic kit. Each gives one hand a
// foreground role while the feet keep time; later sections remove voices.
const RIDE=[0,4,6,8,12,14];
const COMP=[[2,10],[6,12],[2,8,14],[6,10,14]];
const hit=(at,note,velocity)=>({at,note,velocity});
export const JAZZ_SECTION_NAMES=['Brush shuffle · snare & high tom','Rim shuffle · tight hats','Tom solo · ride out','Snare rolls · half-time ride','Cymbal break · open space','Across the kit · broken drums','Double-time ride · full return'];
export function jazzJourney(seconds,duration,bpm){
 const beat=60/bpm,total=Math.max(8*beat,Math.min(20,Number(duration)||20));
 const steps=total>=28*beat?16:4,quantum=steps/4*beat;
 const cycle=Math.floor(seconds/total),within=seconds-cycle*total;
 return {section:cycle*7+Math.min(6,Math.floor(within/((total-quantum)/6))),boundarySteps:steps,total};
}

export function jazzSection(genre,section=0,bar=0){
 const theme=section%JAZZ_SECTION_NAMES.length,lap=Math.floor(section/JAZZ_SECTION_NAMES.length);
 const b=((bar+lap*2)%4+4)%4,turn=((bar%8)+8)%8,ride=genre==='jazz'?39:38;
 const base={label:`${JAZZ_SECTION_NAMES[theme]} · section ${section+1}`,cymbals:RIDE,cymbalNote:ride,snare:COMP[b],ghosts:COMP[b],lead:41,packetNotes:[37,41],handLevel:1.35,cymbalLevel:1};
 // The first pan replaces the ride with a brush shuffle. The signature is
 // a change of orchestration, not just quiet notes beneath the same loop.
 if(theme===0)return {...base,cymbalNote:38,cymbalLevel:1.25,cymbals:[0,2,4,6,8,10,12,14],snare:[[4,12],[4,10,12],[2,4,12],[4,12,14]][b],ghosts:COMP[b],packetNotes:[42,41,37],hits:b%2?[hit(2,42,75),hit(14,42,67)]:[hit(6,42,82),hit(14,42,64)]};
 if(theme===1)return {...base,cymbalNote:38,cymbalLevel:1.05,cymbals:[0,3,4,6,8,11,12,14,15],snare:[[2,6,10,14],[0,6,10,15],[2,7,10,14],[0,6,11,14]][b],ghosts:COMP[b],lead:37,handLevel:1.75,packetNotes:[37,38,37]};
 if(theme===2)return {...base,cymbals:[],snare:[],ghosts:[],packetNotes:[42,40,41],hits:[
  [hit(0,42,82),hit(2,42,58),hit(6,40,76),hit(8,42,87),hit(10,42,62),hit(14,41,80)],
  [hit(0,40,74),hit(4,42,83),hit(6,42,59),hit(10,40,78),hit(12,41,84)],
  [hit(0,42,84),hit(3,40,68),hit(6,42,76),hit(8,42,87),hit(11,40,71),hit(14,41,82)],
  [hit(0,42,79),hit(4,40,72),hit(6,41,80),hit(10,42,84),hit(14,41,88)]
 ][b]};
 if(theme===3)return {...base,cymbalLevel:.75,cymbals:[0,8],snare:[],ghosts:[],packetNotes:[41,37,41],hits:[
  [hit(2,41,65),hit(3,41,43),hit(4,41,85),hit(10,41,67),hit(11,41,45),hit(12,41,89)],
  [hit(4,41,86),hit(6,37,67),hit(10,41,66),hit(12,41,89),hit(14,41,68),hit(15,41,46)],
  [hit(2,37,68),hit(4,41,88),hit(6,41,61),hit(7,41,43),hit(8,41,83),hit(14,37,72)],
  [hit(4,41,84),hit(10,41,61),hit(12,41,88),hit(13,41,47),hit(14,41,78),hit(15,41,53)]
 ][b]};
 if(theme===4)return {...base,cymbals:b%2?[0,8,14]:[0,8],cymbalLevel:1.22,snare:b%2?[6,12]:[10],ghosts:b%2?[6,12]:[10],lead:37,handLevel:1.65,packetNotes:[39,43,37],hits:bar===0?[hit(0,43,75)]:[]};
 if(theme===5&&turn%2===1)return {...base,cymbalNote:38,cymbals:[0,2,6,8,10,14],snare:[4,12],ghosts:COMP[b],packetNotes:[42,41,40],hits:[hit(7,42,78),hit(15,40,72)]};
 if(theme===5)return {...base,cymbals:[],snare:[],ghosts:[],packetNotes:[41,42,40],hits:[
  [hit(0,41,87),hit(2,42,75),hit(6,40,73),hit(8,41,89),hit(10,42,77),hit(14,41,83),hit(15,42,60)],
  [hit(0,42,84),hit(3,40,71),hit(6,41,86),hit(8,42,81),hit(10,41,61),hit(12,40,76),hit(14,41,88)],
  [hit(0,40,78),hit(2,42,83),hit(6,41,87),hit(8,42,77),hit(10,40,69),hit(12,41,86),hit(14,42,80)],
  [hit(0,41,86),hit(2,42,73),hit(6,40,76),hit(8,41,91),hit(10,42,72),hit(12,41,85),hit(14,41,91)]
 ][b]};
 return {...base,cymbals:[0,2,4,6,8,10,12,14],snare:[[2,6,12],[4,10,14],[2,8,14],[6,10,12,14]][b],ghosts:COMP[b],cymbalLevel:1.12,handLevel:1.5,packetNotes:[42,41,43],hits:bar===0?[hit(0,43,79)]:b===3?[hit(15,42,79)]:[]};
}
