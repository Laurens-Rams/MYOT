import {jazzSection} from './jazz-drum-sections.js';
// Performed on the current kit, on the shared musical grid. Each row is one
// bar of a four-bar feature: call, answer, development, then a resolving fill.
// These are drum phrases, not recordings and not a new melodic instrument.
const JAZZ_SOLO=[
 {36:[[0,78]],38:[[4,38],[12,42]],42:[[0,73],[2,52],[6,69],[12,63]],40:[[4,55],[10,58]],41:[[8,82],[14,63]],37:[[3,30],[11,32]]},
 {36:[[0,43]],38:[[4,39],[12,40]],42:[[0,68],[2,49],[8,75],[10,54],[14,68]],40:[[4,56],[6,43],[12,57]],41:[[7,55],[15,73]]},
 {36:[[0,48]],38:[[4,38],[12,40]],42:[[0,73],[2,50],[3,61],[8,76],[10,52],[11,64]],40:[[4,57],[12,60]],41:[[6,79],[14,82],[15,46]]},
 {36:[[0,50]],38:[[4,38]],42:[[0,68],[3,55],[6,73],[8,61],[10,72]],40:[[2,50],[4,58],[11,55]],41:[[12,79],[13,48],[14,85]],37:[[15,43]]}
];
const FUNK_SOLO=[
 {36:[[0,102],[8,70]],42:[[0,74],[3,53],[6,72],[10,64],[14,74]],40:[[7,54],[11,58]],41:[[4,96],[12,99]],37:[[15,40]]},
 {36:[[0,83]],42:[[0,70],[2,49],[5,66],[8,75],[10,54],[14,69]],40:[[3,51],[6,58],[11,55]],41:[[4,86],[12,91]],38:[[7,36],[15,40]]},
 {36:[[0,86],[8,69]],42:[[0,74],[2,50],[3,60],[7,67],[8,77],[10,53],[11,64],[15,70]],40:[[6,57],[14,62]],41:[[4,98],[12,103]]},
 {36:[[0,92]],42:[[0,72],[2,51],[6,76],[8,62],[10,70]],40:[[3,55],[7,59],[11,56]],41:[[4,92],[12,98],[13,48],[14,79]],37:[[15,43]]}
];
export const SOLO_PHRASES=['Tom entrance · big drum hits','High / low tom conversation','Rolling tom runs + snare accents','Across the kit · resolving fill'];
export function searchSoloHits(step,genre){
 if(step<0||step>=64)return [];
 const bar=Math.floor(step/16),pos=step%16,phrase=(genre==='funk'?FUNK_SOLO:JAZZ_SOLO)[bar],hits=[];
 for(const [note,pattern] of Object.entries(phrase))for(const [at,velocity] of pattern)if(at===pos)hits.push({note:Number(note),velocity,role:step===0&&Number(note)===36?'search-arrival':'search-solo'});
 if(step===0)hits.push({note:43,velocity:genre==='funk'?62:51,role:'search-arrival'});
 return hits;
}

const VOICE_BREAK=[
 {37:[[0,76],[3,46],[6,68],[10,73],[14,55]],38:[[4,51],[12,55]]},
 {37:[[0,73],[2,45],[7,66],[8,78],[10,49],[15,62]],38:[[4,50],[12,55]]},
 {37:[[3,71],[6,57],[11,76],[14,61]],38:[[0,57],[2,36],[4,53],[6,35],[8,59],[10,38],[12,55],[14,40]]},
 {37:[[0,77],[4,62],[8,79],[10,45],[12,66],[14,54]],38:[[2,44],[6,47],[10,42],[14,50],[15,32]]}
];
export function voiceBreakHits(step){
 if(step<0)return [];
 const phrase=VOICE_BREAK[Math.floor(step/16)%4],pos=step%16,hits=[];
 for(const [note,pattern] of Object.entries(phrase))for(const [at,velocity] of pattern)if(at===pos)hits.push({note:Number(note),velocity,role:'voice-rim-brush'});
 return hits;
}

export function jazzRhythmStage(energy,progress,variation=1){
 if(energy<=.08||variation<=.01)return 0;
 return progress*variation>.6?3:progress*variation>.25?2:1;
}
export const JAZZ_RHYTHM_NAMES=['Resting groove','Shifted ride + snare conversation','Flowing swing + answering snare','Trading drum parts'];
export const FUNK_RHYTHM_NAMES=['Resting groove','Broken hats + backbeat','Ghost-note pocket','Trading drum parts'];

export function activeRhythm(genre,stage,bar,section=0,sectionBar=bar){
 if(stage===0)return {};
 const turn=((bar%4)+4)%4;
 // At full development, trade foreground roles one bar at a time. Each
 // arrangement removes parts before bringing another forward.
 if(stage===3)return jazzSection(genre,section,sectionBar);
 if(genre==='jazz')return {
  cymbals:stage===1?[[0,4,6,8,12],[0,4,8,12,14],[0,4,6,8,12,14],[0,4,6,8,12]][turn]:[0,4,6,8,12,14],
  snare:(stage===1?[[2,10],[6,14],[4,10],[2,12]]:[[2,6,12],[4,10,14],[2,8,14],[6,10,12,14]])[turn],lead:41,packetNotes:[37,41]
 };
 return {
  cymbals:stage===1?[[0,2,4,7,8,10,12,15],[0,3,4,6,8,11,12,14],[0,2,4,6,8,11,12,15],[0,3,4,7,8,10,12,14]][turn]:
   [0,2,4,6,7,8,10,12,14,15],
  ghosts:(stage===1?[[3,11],[7,15],[3,10],[6,15]]:[[3,7,11],[2,10,15],[3,6,11],[3,10,15]])[turn]
 };
}
