export const ratios = {'3:4':[3,4],'4:5':[4,5],'5:7':[5,7],'7:8':[7,8],'9:11':[9,11]};
export function cycleEvents(cycle,{ratio='3:4',distance=.5,contrast=.5,register='deep',octave=0}={}) {
 const counts=ratios[ratio]||ratios['3:4'];
 const low=[33,40,36,41,33,40,35,40],high=[57,64,60,59,65,64,60,57];
 return counts.flatMap((count,lane)=>Array.from({length:count},(_,i)=>{
  const p=i/count;
  const weak=i!==0&&((i+cycle+lane)%4===2);
  // Keep the two cycles intact; distance reveals weaker notes instead of continually resetting phase.
  if(weak&&distance<.3)return null;
  if(cycle%4===3&&p>1-.7*contrast)return null;
  return {phase:p,lane,note:(lane?high:low)[(i+Math.floor(cycle/2)*2)%8]+(register==='high'?(lane?24:36):0)+12*octave,velocity:Math.round((lane?59:76)+(i===0?9:0)+distance*12),length:register==='high'?.10:(lane?.32:.48),accent:i===0};
 }).filter(Boolean)).sort((a,b)=>a.phase-b.phase||a.lane-b.lane);
}

export const cycleSeconds=({bpm,cycleBeats=4})=>60*cycleBeats/bpm;
