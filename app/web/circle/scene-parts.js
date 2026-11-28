import {cubicPoint,clamp} from './scene-geometry.js';
// Fixed groups retain the existing evidence positions. These switches only
// choose how their surfaces are drawn; they never alter traffic or note events.
export const particleParts=Object.freeze([
 ['particlesBlue','Blue received bursts'],['particlesWhite','White sent bursts'],
 ['particlesLinks','App connection lines'],['particlesCalls','Call audio and video'],
 ['particlesVoice','Voice-note waveforms'],['particlesLeaders','Cue pointers'],
 ['particlesLabels','App, activity and server labels'],['particlesCentre','Centre number'],
 ['particlesIndicator','Moving indicator and ring'],['particlesRings','Piano circles']
]);
export function partForOp(op){
 if(op.type==='curve')return 2;
 if(Number.isInteger(op.group))return op.group;
 return ({0:0,4:3,5:1,6:5,'-6':8})[op.z]??5;
}
export function triangleArea(p,i){
 const ax=p[i+3]-p[i],ay=p[i+4]-p[i+1],az=p[i+5]-p[i+2],bx=p[i+6]-p[i],by=p[i+7]-p[i+1],bz=p[i+8]-p[i+2];
 return Math.hypot(ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx)/2;
}
// Long, slender connections need more coverage; short, broad ribbons keep
// their existing density. Use circle-space length, independent of zoom.
export function connectionParticleBoost({curve,widths}){
 let length=0,last=curve[0];
 for(let i=1;i<=16;i++){const p=cubicPoint(curve,i/16);length+=Math.hypot(p.x-last.x,p.y-last.y);last=p;}
 const smooth=x=>{const t=clamp(x);return t*t*(3-2*t);},width=Math.max(.1,(widths[0]+widths[1])/2);
 return 1+.5*smooth((length-180)/180)*smooth((length/width-18)/18);
}
export function advanceParts(current,visuals,elapsed,reduce=false){
 const step=reduce?1:Math.min(1,elapsed/600);
 return particleParts.map(([key],i)=>{if(i===3)return 0;const mix=({0:visuals.blueGrainMix,1:visuals.whiteGrainMix,8:visuals.indicatorGrainMix})[i],target=Number.isFinite(mix)?Math.max(0,Math.min(1,mix)):visuals[key]&&(key!=='particlesLinks'||(visuals.connectionParticleAmount??1)>0)?1:0,v=current[i]??0;return target>v?Math.min(target,v+step):Math.max(target,v-step);});
}
