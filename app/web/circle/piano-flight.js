// Preserve launch speed, then ease to a shorter outward reach without pulling
// settled grains back in. Only Piano changes; Synth keeps its original flight.
const PIANO_REACH=.7;
export function noteFlight(age,rate,instrument){
 const reach=instrument==='piano'?PIANO_REACH:1;
 return reach*(1-Math.exp(-Math.max(0,age)*rate/reach));
}
export const PIANO_FLIGHT_GLSL=`
float noteFlight(float age,float rate,float piano){
 float reach=mix(1.,${PIANO_REACH.toFixed(1)},piano);
 return reach*(1.-exp(-max(0.,age)*rate/reach));
}
`;
