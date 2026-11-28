import {scaledPayload} from './burst-slots.js';

// A soft shoulder keeps large arrivals distinct beyond the former size ceiling.
// It uses each burst's retained app range, so old marks do not drift with time.
export function blueBurstStrength(bytes,metric,service,ceiling){
 if(metric==='count')return .25;
 const level=Math.log2(1+scaledPayload(bytes*4,service,ceiling)/256)/Math.log2(1025);
 return level<=1?level*.6:.6+.4*(1-Math.exp(-1.8*(level-1)));
}
const colour=(a,b,t)=>'#'+a.map((v,i)=>Math.round(v+(b[i]-v)*t).toString(16).padStart(2,'0')).join('');
export function blueBurstColours(bytes,metric,service,ceiling){
 const strength=Math.round(blueBurstStrength(bytes,metric,service,ceiling)*24)/24;
 const body=[19,61,194].map((v,i)=>Math.round(v+([42,111,255][i]-v)*strength));
 return {body:colour(body,body,0),tip:colour(body,[133,195,255],.06)};
}
