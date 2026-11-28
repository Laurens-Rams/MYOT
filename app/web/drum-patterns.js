// Musical policy around the real model. Genre is an authored constraint, not a
// label that GrooveTransformer was trained to understand.
import {styleFamily,styleTonePosition,styleWeights} from './drum-style.js';
export {stylePosition,styleName} from './drum-style.js';
export const LEVELS=['Pulse','Groove','Drive','Build / drop','Full groove','Variation','Peak'];
export const MAX_LEVEL=LEVELS.length-1;
export const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export function random(seed){let x=seed|0;return ()=>{x+=0x6D2B79F5;let t=Math.imul(x^x>>>15,1|x);t^=t+Math.imul(t^t>>>7,61|t);return ((t^t>>>14)>>>0)/4294967296;};}
export function closeDrive(near=.5,amount=1){const x=clamp((near-.5)*2)*clamp(amount);return x*x*(3-2*x);}

export class MovementLevel {
 constructor(){this.reset();}
 reset(){this.level=0;this.progress=0;this.required=2;this.window=1.5;this.gestures=[];this.armed=true;this.quietSince=null;this.burstStart=false;this.at=null;this.lastMotion=null;this.decayAt=null;this.lastTrigger=-Infinity;this.identity=null;this.sustainStart=null;this.lastStrong=null;this.lastSample=null;this.sustained=0;}
 update(frame,now,threshold=7,steps=2,window=1.5){
  this.tick(now);
  if(!frame?.fresh||!frame.rateFresh||!Number.isFinite(frame.controlRate)){this.sustainStart=null;this.sustained=0;return false;}
  if(frame.identity!==this.identity){this.reset();this.identity=frame.identity;}
  this.required=Math.round(clamp(steps,1,8));
  this.window=clamp(window,.5,8);
  if(frame.at===this.at)return false;
  this.at=frame.at;
  // Only new, closely spaced observations prove continuous movement. Brief
  // reversals may dip below threshold; a settled pause or missing input breaks it.
  if(this.lastSample===null||now-this.lastSample>.35)this.sustainStart=null;
  this.lastSample=now;
  const rate=frame.controlRate;
  if(rate>=threshold){
   if(this.sustainStart===null||this.lastStrong===null||now-this.lastStrong>.35)this.sustainStart=now;
   this.lastStrong=now;
  }else if(this.lastStrong===null||now-this.lastStrong>.22)this.sustainStart=null;
  this.sustained=this.sustainStart===null?0:clamp((now-this.sustainStart)/this.window);
  const quiet=now-(this.lastMotion??-Infinity);
  if(rate<=3){this.quietSince??=now;if(now-this.quietSince>=.2)this.armed=true;}
  else{if(this.quietSince!==null&&now-this.quietSince>=.2)this.armed=true;this.quietSince=null;this.lastMotion=now;this.decayAt=now+3;}
  const distinct=rate>=threshold&&this.armed&&now-this.lastTrigger>=.35;
  const continuous=rate>=threshold&&this.sustained>=1-1e-9;
  if(distinct||continuous){
   this.armed=false;this.lastTrigger=now;this.burstStart=quiet>=1.2;
   this.gestures=this.gestures.filter(at=>now-at<=this.window);
   if(distinct&&this.level<MAX_LEVEL)this.gestures.push(now);
   if(continuous||this.gestures.length>=this.required){
    this.level=Math.min(MAX_LEVEL,this.level+1);this.gestures=[];
    this.sustainStart=now;this.sustained=0;
   }
   this.progress=this.gestures.length;return true;
  }
  return false;
 }
 tick(now){
  if(this.lastSample!==null&&now-this.lastSample>.35){this.sustainStart=null;this.sustained=0;}
  this.gestures=this.gestures.filter(at=>now-at<=this.window);this.progress=this.gestures.length;
  if(this.decayAt!==null&&now>=this.decayAt){
   const count=1+Math.floor((now-this.decayAt)/3);
   this.level=Math.max(0,this.level-count);this.gestures=[];this.progress=0;this.decayAt+=count*3;
  }
  return this.level;
 }
}

// Nine model voices: kick, snare, closed/open hat, three toms, crash, ride.
// The live VRAC/reference palette uses eight contiguous pads C1–G1.
export const PAD_MAP=[36,41,38,39,40,37,42,43,39];
const anchors=[
 [[0,3,8,11],[4,12],[0,2,4,6,8,10,12,14],[14],[7],[],[],[],[]],
 [[0,4,8,12],[4,12],[2,6,10,14],[6,14],[],[],[],[0],[]],
 [[0,10],[3,10,15],[4,12],[],[11],[],[],[],[0,4,6,8,12,14]],
];
export function grooveInputDetails(onsets,{now,bpm,origin=0,style=.5,follow=.7,backbone='genre'}={}){
 const stepSeconds=60/bpm/4;
 const piano=Array.from({length:32},()=>[0,0,0]);let heard=0,lastAt=null;
 for(const onset of onsets){
  const q=(onset.at-origin)/stepSeconds,rounded=Math.round(q),age=(now-onset.at)/stepSeconds;
  if(onset.at>now+.025||age<0||age>=32)continue;
  const step=((rounded%32)+32)%32,velocity=clamp(onset.velocity);
  if(velocity>piano[step][1])piano[step]=[1,velocity,clamp(q-rounded,-.49,.49)];
  heard++;lastAt=Math.max(lastAt??-Infinity,onset.at);
 }
 const groove=piano.map((row,i)=>{
  const seed=backboneAnchor(i%16,0,style,0,3,backbone)+backboneAnchor(i%16,1,style,0,3,backbone)>.5?.75:0;
  if(!heard||follow===0)return seed?[1,seed,0]:[0,0,0];
  const a=row[1]*follow,b=seed*(1-follow);
  return Math.max(a,b)>0?[1,Math.max(a,b),a>=b?row[2]:0]:[0,0,0];
 });
 return {groove,piano,heard,lastAt,source:heard&&follow>0?'piano':'style seed',follow,bpm,origin,at:now,backbone};
}
export const grooveInput=(onsets,options)=>grooveInputDetails(onsets,options).groove;
export const VOICES=['Kick','Snare','Closed hat','Open hat','Low tom','Mid tom / stick','High tom','Crash','Ride'];
// Jazz comping is a four-bar conversation: a stable ride, sparse feathered
// kick, sidestick answers and a phrase-end brush fill. The model can vary it.
function jazzAnchor(step,voice,bar,level){
 const phase=((bar%4)+4)%4;
 const kicks=[[0,10],[0,7],[0,8],[0,11]][phase];
 const snare=[[7],[3,14],[6],[10,15]][phase];
 if(voice===0)return kicks.includes(step)?1:0;
 if(voice===1)return snare.includes(step)?1:0;
 if(voice===2)return [4,12].includes(step)?1:0;
 if(voice===5)return level>=2&&[[14],[10],[3,14],[6]][phase].includes(step)?.8:0;
 if(voice===8)return (level===1?[0,8]:[0,4,6,8,12,14]).includes(step)?1:0;
 return 0;
}
function backboneAnchor(step,voice,style,bar,level,backbone){
 const w=styleWeights(style),hit=steps=>steps.includes(step)?1:0;
 if(voice<2&&backbone==='steady')return hit(voice===0?[0,4,8,12]:[4,12]);
 if(voice<2&&backbone==='halftime')return hit(voice===0?[0,10]:[8]);
 if(voice<2&&backbone==='broken'){
  const kicks=[[0,3,7,10],[0,6,8,11],[0,7,10]],snares=[[4,12],[4,14],[6,14]];
  return ['funk','techno','jazz'].reduce((sum,key,i)=>sum+w[key]*hit((voice===0?kicks:snares)[i]),0);
 }
 return w.funk*hit(anchors[0][voice])+w.techno*hit(anchors[1][voice])+w.jazz*jazzAnchor(step,voice,bar,level);
}
export function composeBar({bar,level:stage,style,model,variation=.65,humanize=.55,seed=1,near=.5,distanceAmount=1,modelAmount=.65,modelThreshold=.5,pianoSpace=.75,fillAmount=.45,piano=null,continuous=false,backbone='genre'}){
 stage=Math.round(clamp(stage,0,MAX_LEVEL));
 const level=[0,1,3,4,5,5,5][stage];
 const family=styleFamily(style),jazz=family==='jazz',techno=family==='techno',feel=styleTonePosition(style),weights=styleWeights(style);
 const events=[],phase=((bar%8)+8)%8;
 const breakBar=!continuous&&level>=4&&phase===7,build=level>=4&&phase===6,drop=level>=4&&phase===0;
 const density=[0,.2,.4,.58,.72,.88][level],mix=clamp(modelAmount);
 const rng=random(seed+Math.floor(bar/8)*911+bar%4*37);
 const pianoActivity=Array.from({length:16},(_,s)=>Math.max(piano?.[s]?.[1]??0,piano?.[s+16]?.[1]??0));
 for(let step=0;step<16;step++)for(let voice=0;voice<9;voice++){
  // Draw once per cell even if later excluded, keeping A/B comparisons stable.
  const chance=rng();
  if(level===0&&(voice!==0||![0,8].includes(step)))continue;
  if(level===1&&![0,1,2,8].includes(voice))continue;
  if(level===2&&[6,7].includes(voice))continue;
  if(!jazz&&level===2&&voice===5)continue;
  if(breakBar&&step>=12&&voice!==0)continue;
  const index=(bar%2)*16+step,probability=model?.hits?.[index]?.[voice]??0;
  const anchor=backboneAnchor(step,voice,style,bar,level,backbone);
  const pulse=voice===0&&(step===0||(level>0&&(backbone==='genre'?weights.techno>.9&&step%4===0:anchor>.85))||(level===0&&step===8));
  if(voice===7&&!(drop&&step===0&&!jazz))continue;
  if(weights.jazz<.01&&voice===8)continue;
  if(style>=.99&&voice===3)continue;
  if(jazz&&voice===8&&step%2)continue;
  if(level===1&&voice===1&&backbone==='genre'&&step!==(jazz?7:12))continue;
  if(level<3&&voice>1&&step%2)continue;
  // Clear piano attacks reserve room for the melody; answers prefer its gaps.
  const overlap=pianoActivity[step],busy=pianoActivity.reduce((a,v)=>a+(v>0),0)/16;
  const room=voice!==0&&voice!==8?1-pianoSpace*overlap*.85*weights.jazz:1;
  const skeleton=anchor*.96*room;
  const confidence=probability>=modelThreshold?(probability-modelThreshold)/(1-modelThreshold+.001):0;
  const ornament=voice===0?.32:voice===1?.55:voice>=4&&voice<=6?.3:.48;
  const extra=confidence*density*variation*mix*ornament*room*(1-busy*pianoSpace*.6*weights.jazz);
  if(!pulse&&chance>skeleton+extra)continue;
  const source=pulse||chance<=skeleton?'anchor':'model';
  const swing=feel>.45&&step%4===2?(feel-.45)/.55*(1/6):0;
  const offset=(model?.offsets?.[index]?.[voice]??0)*humanize*.13*(.3+.7*feel)*mix;
  const predicted=model?.velocities?.[index]?.[voice]??.65;
  const velocity=.65+(predicted-.65)*mix;
  let vel=velocity*.5+(voice===0?.48:.25)+(drop&&step===0?.05:0);
  vel*=1-weights.jazz*(1-(voice===0?.78:voice===1?.67:voice===5?.76:voice===8?.78:.7));
  events.push({beat:clamp(step/4+swing+offset,0,3.96),step,voice,note:PAD_MAP[voice],velocity:Math.round(clamp(vel,.18,.91)*127),priority:pulse?3:anchor>.5?2:1,source});
 }
 // Sparse jazz answers happen at four-bar boundaries, electronic fills at two.
 if(level>=3&&fillAmount>0&&(jazz?phase%4===3:phase%2===1||build)){
  const count=Math.max(1,Math.round((jazz?2:build?2+level:level===5?5:2)*fillAmount/.45));
  for(let i=0;i<Math.min(jazz?3:8,count);i++){
   const beat=3+i/Math.min(jazz?3:8,count)*.9;
   if(jazz&&pianoActivity[Math.min(15,Math.round(beat*4))]>.4&&pianoSpace>.4)continue;
   const voice=(jazz?[5,1,4]:[4,0,1])[Math.floor(rng()*3)];
   events.push({beat,step:Math.round(beat*4),voice,note:PAD_MAP[voice],velocity:(jazz?43:55)+Math.round(rng()*18),priority:2,source:'fill'});
  }
 }
 // Higher stages develop a repeatable genre motif, rather than random density.
 if(stage>=5){
  const top=stage===6,phrase=bar%4;
  const add=(beat,voice,velocity)=>{
   const step=Math.min(15,Math.round(beat*4));
   if(jazz&&voice!==8&&voice!==0&&pianoActivity[step]>.4&&pianoSpace>.4)return;
   events.push({beat,step,voice,note:PAD_MAP[voice],velocity,priority:2.5,source:'variation'});
  };
  if(jazz){
   // Soft triplet comping answers; the ride and feathered kick stay legible.
   const answers=[[1.66,3.33],[.66,2.66],[1.33,3.66],[.66,2.33,3.66]][phrase];
   for(const [i,beat] of answers.entries())add(beat,[5,1,4][i%3],44+i*4);
   if(top){
    for(const beat of [1.33,3.33])add(beat,8,58);
    if(phrase===3&&fillAmount>0)for(const [i,beat] of [2.66,3,3.33,3.66].entries())add(beat,[5,4,6,1][i],49+i*3);
   }
  }else if(techno){
   // Straight kick, rolling tom answers and light sixteenth hats.
   for(const step of [3,6,10,14])add((step+(phrase%2?1:0))/4,[4,5,4,6][[3,6,10,14].indexOf(step)],70);
   for(const step of (top?[1,3,5,7,9,11,13,15]:[3,7,11,15]))add(step/4,2,top?68:60);
   if(top&&phrase===2)add(3.5,0,97);
   if(top&&build&&fillAmount>0)for(const beat of [3.125,3.375,3.625])add(beat,1,73);
  }else{
   // A syncopated pocket with ghost snares, open-hat answers and tom turnarounds.
   for(const beat of (phrase%2?[.75,2.75]:[1.75,2.5]))add(beat,1,49);
   add(phrase%2?2.75:1.5,0,91);add(phrase%2?3.5:1.5,3,69);
   if(top){
    for(const [i,beat] of [.75,2.25,3.75].entries())add(beat,[5,4,6][i],65+i*4);
    if(phrase===3&&fillAmount>0)for(const [i,beat] of [3,3.25,3.5,3.75].entries())add(beat,[1,4,5,0][i],69+i*4);
   }
  }
  // Leave a short phrase-ending breath before the downbeat returns. Preserve
  // the electronic quarter-note spine and the jazz ride so it stays playable.
  if(breakBar)for(let i=events.length-1;i>=0;i--){const e=events[i];if(e.beat>=2.75&&e.priority<3&&!(jazz&&e.voice===8))events.splice(i,1);}
 }
 const drive=closeDrive(near,distanceAmount);
 if(level>0&&drive>.2)events.push({beat:jazz?3.66:3.5,voice:0,note:36,velocity:jazz?69:84,priority:2,source:'distance'});
 if(level>1&&drive>.55)for(const beat of [1.75,3.75])events.push({beat,voice:jazz?5:2,note:jazz?37:38,velocity:jazz?53:72,priority:2,source:'distance'});
 const cap=(stage>=5?(jazz?[28,34]:[44,52])[stage-5]:(jazz?[2,7,12,15,18,22]:[2,9,14,21,28,36])[level])+(level>0?Math.ceil(drive*3):0);
 const ranked=events.sort((a,b)=>b.priority-a.priority).slice(0,cap),seen=new Set();
 return ranked.sort((a,b)=>a.beat-b.beat).filter(e=>{const key=`${e.note}:${Math.round(e.beat*24)}`;if(seen.has(key))return false;seen.add(key);return true;});
}
