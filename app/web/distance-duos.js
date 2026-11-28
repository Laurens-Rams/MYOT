// Pitch keeps its two ranges; timbre blends across the whole distance span.
// A quiet layer remains at either end, with constant power through the middle.
const clamp=x=>Math.max(0,Math.min(1,x));
export function distanceDuo(position=.5){
 const p=clamp(position),mix=p*p*(3-2*p),floor=Math.asin(.22),angle=floor+mix*(Math.PI/2-2*floor);
 return {position:p,farPosition:clamp(p/.45),nearPosition:clamp((p-.55)/.45),farGain:Math.cos(angle),nearGain:Math.sin(angle)};
}
