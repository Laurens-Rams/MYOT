import {BowedEngine} from './bowed-engine.js';
import {ReedEngine} from './reed-engine.js';
// Both voices remain layered throughout the distance range. Smooth rapid
// position changes too, without slowing note attacks or clearing their tails.
export class BowedReedEngine {
 constructor(rate=48000){this.rate=rate;this.bows=new BowedEngine(rate);this.reeds=new ReedEngine(rate);this.reset();}
 load(bank){this.bows.load(bank);}
 reset(){this.bows.reset();this.reeds.reset();this.near=this.far=0;this.nearTarget=this.farTarget=0;this.hitCount=0;}
 set(data){
  if(data.reset)this.reset();
  this.nearTarget=data.nearGain??1;this.farTarget=(data.farGain??0)*(data.reed_level??1);
  this.bows.set(data);
  const reed={...data,note:data.reedNote};
  for(const key of ['brightness','body','breath','attack','decay','echo','feedback','width'])if(Number.isFinite(data['reed_'+key]))reed[key]=data['reed_'+key];
  this.reeds.set(reed);this.hitCount=this.bows.hitCount+this.reeds.hitCount;
 }
 process(left,right=left){
  if(this.a?.length!==left.length){this.a=new Float32Array(left.length);this.b=new Float32Array(left.length);}
  this.bows.process(left,right);this.reeds.process(this.a,this.b);
  const smooth=1-Math.exp(-1/(.12*this.rate));
  for(let i=0;i<left.length;i++){
   this.near+=(this.nearTarget-this.near)*smooth;this.far+=(this.farTarget-this.far)*smooth;
   const l=left[i]*this.near+this.a[i]*this.far,r=right[i]*this.near+this.b[i]*this.far;
   left[i]=l;right[i]=r;
  }
 }
}
