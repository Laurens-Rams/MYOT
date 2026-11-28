// Independent, repeatable seeds: random placement without a lattice or spiral.
export function grainRandom(n){n=Math.imul((n>>>0)^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);return ((n^(n>>>16))>>>0)/4294967296;}
export function backgroundSeed(i){
 const phase=grainRandom(i*7+17),r=Math.sqrt(grainRandom(i*7+23)),a=Math.PI/2-phase*Math.PI*2;
 return {x:Math.cos(a)*r,y:Math.sin(a)*r,phase,seed:grainRandom(i*7+31)};
}
// Smooth random destinations per grain, not a shared oscillating wave. The
// interpolation has zero velocity at each destination, so it cannot jump.
export const GRAIN_MOTION_GLSL=`
float grainHash(float x){return fract(sin(x*127.1+311.7)*43758.5453);}
float grainWalk(float clock,float seed){float t=clock+seed*97.,k=floor(t),f=fract(t);f=f*f*f*(f*(f*6.-15.)+10.);return mix(grainHash(k+seed*451.),grainHash(k+1.+seed*451.),f)*2.-1.;}
vec3 grainDrift(float clock,float seed){return vec3(grainWalk(clock*.23,seed),grainWalk(clock*.19,seed+3.17),grainWalk(clock*.17,seed+8.31));}
`;
