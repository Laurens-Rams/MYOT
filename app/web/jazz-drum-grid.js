const unit=x=>Math.max(0,Math.min(1,Number(x)||0));
// Swing both halves of each eighth-note pair. Subdividing those swung
// eighths keeps the sixteenths evenly spaced within each half; every voice
// (including kicks and packet replies) uses this same map.
export function drumGridBeat(step,genre,swing){
 const pos=((step%4)+4)%4,s=unit(swing);
 return step/4+(genre==='jazz'?[0,s/12,s/6,s/12][pos]:(pos%2?s*.055:0));
}
export function nextDrumGridStep(beat,genre,swing){
 let step=Math.floor(beat*4)-1;
 while(drumGridBeat(step,genre,swing)<beat-1e-9)step++;
 return step;
}
