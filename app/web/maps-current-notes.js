export const CURRENT_SCALE=[41,43,44,46,48,49,51,53,55,56];
export const CURRENT_CALL=[0,7,16,23],CURRENT_ANSWER=[9,11,14,15,25,27,30,31];
export const CURRENT_SEED={call:[44,51,44,51],answer:[56,56,56,51,56,51,56,56]};
// Hold the opening; let the actual model propose the phrase ending, not every hit.
export function generateCurrentPhrase(model,previous=CURRENT_SEED,gesture=[4,6,2,5],bpm=142,seed=1){
 const result={};
 for(const [role,steps] of [['call',CURRENT_CALL],['answer',CURRENT_ANSWER]]){
  let last=previous[role][0];
  result[role]=steps.map((step,i)=>{
   const held=i<Math.ceil(steps.length*.6),allowed=held?[previous[role][i]]:CURRENT_SCALE.filter(n=>Math.abs(n-last)<=7);
   model.overrideDeltaTime((i?step-steps[i-1]:4)*60/bpm/4);
   const note=model.nextFromKeyList(Math.max(0,Math.min(7,gesture[i%gesture.length]??4)),allowed.map(n=>n-21),held?0:.54,seed+i+(role==='answer'?10:0))+21;
   if(!allowed.includes(note))throw Error('Genie returned a note outside the low drum palette.');
   last=note;return note;
  });
 }
 return result;
}
