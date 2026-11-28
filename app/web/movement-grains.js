// Shared by WebGL and Canvas; these effects are display-only.
export const PHONE_COOL=[0,130,252];
export const PHONE_FAST=[255,35,45];
export const PHONE_COLOUR_STOPS=[
 [0,PHONE_COOL],[.18,[0,230,255]],[.42,[255,210,35]],[.68,[255,105,12]],[1,PHONE_FAST],
];
const unit=value=>Number.isFinite(value)?Math.max(0,Math.min(1,value)):0;
export function phoneGrainColour(heat,keyMix=0,keyColour=PHONE_COOL){
 const h=unit(heat),m=unit(keyMix);
 const next=PHONE_COLOUR_STOPS.findIndex(([at])=>at>=h),index=Math.max(1,next);
 const [a,low]=PHONE_COLOUR_STOPS[index-1],[b,high]=PHONE_COLOUR_STOPS[index],t=(h-a)/(b-a);
 return low.map((v,i)=>Math.round((v+(high[i]-v)*t)*(1-m)+keyColour[i]*m));
}
export function phoneGrainLight(light,point){return Math.min(1,light*(1+.35*Math.sqrt(unit(point.heat))*(1-unit(point.renderKeyMix))));}
// Generate the shader ramp from the same stops as Canvas and the HTML meter.
export function phoneColourShader(){
 const vec=rgb=>`vec3(${rgb.map(c=>(c/255).toFixed(8)).join(',')})`;
 return `vec3 phoneColour(float h){${PHONE_COLOUR_STOPS.slice(1).map(([b,high],i)=>{
  const [a,low]=PHONE_COLOUR_STOPS[i];return `if(h<=${b.toFixed(2)})return mix(${vec(low)},${vec(high)},clamp((h-${a.toFixed(2)})/${(b-a).toFixed(2)},0.,1.));`;
 }).join('')}return ${vec(PHONE_FAST)};}`;
}
export function phoneGrainScale(point){return 1+.7*unit(point.heat)*(1-unit(point.renderKeyMix));}
