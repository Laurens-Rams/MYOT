import {voiceEffects,VOICE_EFFECT_DEFAULTS} from './voice-effects-settings.js';

// A voice-only, feed-forward texture: no feedback, new notes, or traffic events.
// All-zero amounts return the incoming sample exactly, including at zero latency.
const effectKeys=Object.keys(VOICE_EFFECT_DEFAULTS);
export class VoiceEffects {
 constructor(rate){
  this.rate=rate;this.buffer=new Float32Array(Math.ceil(rate*2));this.cursor=0;
  this.target=voiceEffects();this.current={...this.target};this.smooth=1-Math.exp(-1/(rate*.015));
  this.grains=[];this.nextGrain=0;this.seed=619;this.cell=null;this.repeat=null;
 }
 set(values,immediate=false){
  this.target=voiceEffects({...this.target,...values});
  if(immediate)this.current={...this.target};
 }
 random(){this.seed=(1664525*this.seed+1013904223)>>>0;return this.seed/4294967296;}
 read(at){
  if(at<0||at>=this.cursor-1||at<this.cursor-this.buffer.length+1)return 0;
  const a=Math.floor(at),mix=at-a,len=this.buffer.length;
  return this.buffer[a%len]*(1-mix)+this.buffer[(a+1)%len]*mix;
 }
 process(input,time,plan){
  const x=Number.isFinite(input)?input:0,p=this.current;
  for(const key of effectKeys){
   if(key==='intro_fx_slice')p[key]=this.target[key];
   else {p[key]+=(this.target[key]-p[key])*this.smooth;if(Math.abs(p[key]-this.target[key])<1e-7)p[key]=this.target[key];}
  }
  this.buffer[this.cursor%this.buffer.length]=x;
  const fade=Math.max(0,Math.min(1,time/.04,(plan.end-time)/.16));
  let value=x;
  if(p.intro_fx_grain>0){
   if(this.cursor>=this.nextGrain){
    const length=Math.round(p.intro_fx_grain_ms*this.rate/1000);
    // Delayed, gently detuned grains; a half-window overlap avoids hard chops.
    this.grains.push({start:this.cursor-length*(1.1+this.random()),age:0,length,rate:2**((this.random()-.5)*(2+8*p.intro_fx_grain)/12)});
    this.nextGrain=this.cursor+Math.max(1,Math.round(length/2));
   }
   let grain=0,weight=0;
   let remaining=0;
   for(const g of this.grains){const w=.5-.5*Math.cos(2*Math.PI*g.age/(g.length-1));grain+=this.read(g.start+g.age*g.rate)*w;weight+=w;g.age++;
    if(g.age<g.length)this.grains[remaining++]=g;
   }
   this.grains.length=remaining;
   const mix=.92*Math.sqrt(p.intro_fx_grain)*fade;
   value=value*(1-mix)+grain/Math.max(1,weight)*mix;
  }else{this.grains.length=0;this.nextGrain=this.cursor;}
  // Short captured syllables repeat on the existing beat, only on selected beats.
  const cell=Math.floor((time-plan.beatOrigin)/plan.beat);
  if(cell!==this.cell){
   this.cell=cell;this.repeat=null;
   const choice=((Math.imul(cell+17,1664525)+1013904223)>>>0)/4294967296;
   // Hash again to avoid a slowly changing run of identical choices.
   const chance=((Math.imul(Math.floor(choice*4294967296)^0x6d2b79f5,2246822519))>>>0)/4294967296;
   if(p.intro_fx_glitch>0&&chance<.4+.6*p.intro_fx_glitch){
    const length=Math.round(plan.beat*p.intro_fx_slice*this.rate);
    if(this.cursor>length)this.repeat={start:this.cursor-length-1,at:this.cursor,length,repeats:p.intro_fx_glitch>.65?4:3};
   }
  }
  if(this.repeat&&p.intro_fx_glitch>0){
   const r=this.repeat,age=this.cursor-r.at;
   if(age<r.length*r.repeats){
    const pos=age%r.length,edge=Math.min(1,pos/(this.rate*.004),(r.length-pos)/(this.rate*.004));
    const mix=.98*Math.sqrt(p.intro_fx_glitch)*edge*fade;
    value=value*(1-mix)+this.read(r.start+pos)*mix;
   }
  }
  if(p.intro_fx_warmth>0){
   const drive=1+19*p.intro_fx_warmth**1.4;
   const warm=Math.tanh(value*drive)/Math.sqrt(drive),mix=.9*Math.sqrt(p.intro_fx_warmth);
   value=value*(1-mix)+warm*mix;
  }
  if(p.intro_fx_echo>0){
   const echo=.72*this.read(this.cursor-this.rate*.15)+.28*this.read(this.cursor-this.rate*.3);
   const mix=.95*Math.sqrt(p.intro_fx_echo)*fade;
   value=(value+echo*mix)/(1+mix);
  }
  this.cursor++;
  return Number.isFinite(value)?value:0;
 }
}
