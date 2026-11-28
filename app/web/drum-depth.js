import {gainCC} from './drum-expression.js';
const unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
// Dedicated addresses keep the new palette separate from the original kit's
// filter/BattleFX and the two existing close-bank fades.
export function drumDepthCC(near,params={},kit={}){
 const x=unit(near),proximity=x*x*(3-2*x),depth=unit(kit.expressive_reference_depth??.75);
 // The short kick keeps its foundation at every distance. The longer bass
 // retains a quiet far floor (20% amplitude, about -14 dB), reaching the
 // slider's full level close up. A zero slider still silences it everywhere.
 return [[116,gainCC(unit(params.close_low_kick??.55))],
  [117,gainCC(unit(params.close_low_bass??.70)*(.2+.8*proximity))],
  [118,Math.round(127*(1-depth*(1-proximity)))]];
}
// This is a mix trim, not a weak hit for distance emphasis to make loud again.
export const backingVelocity=(velocity,event)=>Math.round(velocity*unit(event.backingGain??1));
