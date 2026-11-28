import {VoiceEffects} from './voice-effects-dsp.js';
import {PullSampler} from './string-sampler.js';
import {voiceAnchor,revealPhase,retimeReveal} from './voice-reveal-plan.js';

// One normalized Hann window serves every grain length from the first attack.
const windowSteps=2048,hann=new Float32Array(windowSteps+1);
for(let i=0;i<=windowSteps;i++)hann[i]=.5-.5*Math.cos(2*Math.PI*i/windowSteps);

// String's phase-matched, windowed grains, with a continuous speech passage
// between the wandering texture and the clocked syllables. String is unchanged.
class VoiceRevealProcessor extends PullSampler {
 constructor(){
  super({prepareStringProfile:false});this.active=false;this.seed=739;this.pitchSmooth=1-Math.exp(-1/(sampleRate*.015));
  this.port.onmessage=({data})=>{
   if(data.dispose){this.disposed=true;this.grains.length=0;this.sample=null;this.port.close();return;}
   if(Number.isFinite(data.leaseMs))this.leaseFrames=data.leaseMs*sampleRate/1000;
   if(data.stop){this.active=false;this.grains=[];}
   if(data.sample&&data.plan){
    this.sample=data.sample;this.plan=data.plan;this.startAt=data.startAt;this.grains=[];this.seed=739;
    this.effects=new VoiceEffects(sampleRate);this.effects.set(data.effects||{},true);
    this.pitchTake=data.pitchTake||[];this.pitchIndex=0;this.automating=this.pitchTake.length>0;
    this.recording=!!data.recordPitch;this.recordedPoints=0;
    if(this.recording)this.port.postMessage({pitchPoint:[0,12*Math.log2(this.plan.rate)]});
    this.bend=1;this.targetBend=1;this.pitchEdited=false;this.speechOffset=0;this.speechDone=false;
    this.anchor=Number.isInteger(data.anchor)?data.anchor:voiceAnchor(this.sample,sampleRate,this.plan.fragment);this.nextAt=0;this.hit=0;this.bridge=false;this.active=true;
   }
   if(data.effects)this.effects?.set(data.effects);
   if(this.active&&Number.isFinite(data.pitch)){
    this.automating=false;const pitch=Math.max(-12,Math.min(12,data.pitch));
    if(this.recording&&this.recordedPoints<4095){
     const at=Math.max(0,currentFrame/sampleRate-this.startAt);
     if(at<Math.min(this.plan.end,600)){this.port.postMessage({pitchPoint:[at,pitch]});this.recordedPoints++;}
    }
    this.changePitch(pitch);
   }
  };
 }
 changePitch(pitch){
  const target=2**(pitch/12)/this.plan.rate;
  if(target!==this.targetBend){this.targetBend=target;this.pitchEdited=true;}
 }
 random(){this.seed=(1664525*this.seed+1013904223)>>>0;return this.seed/4294967296;}
 alignBent(start,rate){
  const previous=this.grains.at(-1),bend=this.bend;
  if(!previous||bend===1&&!previous.pitchOffset)return this.align(start,rate);
  const originalStart=previous.start,originalRate=previous.rate;
  // PullSampler alignment sees the current cursor and speed, without moving it.
  previous.start+=previous.pitchOffset+previous.age*originalRate*(1-bend);previous.rate*=bend;
  const aligned=this.align(start,rate*bend);
  previous.start=originalStart;previous.rate=originalRate;return aligned;
 }
 add(start,seconds,rate,gain=1){
  const size=Math.max(64,Math.round(seconds*sampleRate/32)*32),max=Math.max(0,this.sample.length-size*rate*this.bend);
  start=Math.max(0,Math.min(max,this.alignBent(Math.max(0,Math.min(max,start)),rate)));
  this.grains.push({start,age:0,rate,size,windowScale:windowSteps/(size-1),edge:0,gain,pitchOffset:0});
 }
 addVoice(position,seconds,gain){
  const rate=this.plan.rate,size=Math.max(64,Math.round(Math.min(seconds,this.sample.length/(sampleRate*rate*this.bend))*sampleRate));
  // Short edges retain consonants and the body of the syllable. No random seek
  // or phase alignment: these are recognisable excerpts of the same recording.
  const edge=Math.min(size/3,sampleRate*.012);
  const max=Math.max(0,this.sample.length-size*rate*this.bend-2),start=Math.min(max,position*this.sample.length);
  this.grains.push({start,age:0,rate,size,windowScale:0,edge,gain,pitchOffset:0});
 }
 process(_inputs,outputs){
  if(this.disposed)return false;
  const output=outputs[0];if(!output?.length)return true;
  const frames=output[0].length;this.leaseFrames-=frames;
  if(!this.active||this.leaseFrames<=0){for(const channel of output)channel.fill(0);this.grains.length=0;return true;}
  const p=this.plan,n=this.sample.length;let peak=0;
  for(let i=0;i<frames;i++){
   const time=(currentFrame+i)/sampleRate-this.startAt;
   while(this.automating&&this.pitchIndex<this.pitchTake.length&&time+1e-9>=this.pitchTake[this.pitchIndex][0]){
    this.changePitch(this.pitchTake[this.pitchIndex++][1]);
   }
   this.bend+=(this.targetBend-this.bend)*this.pitchSmooth;
   const total=n*(p.repeats||1);
   const speechPos=Math.max(0,time-p.clearAt)*sampleRate*p.rate+this.speechOffset;
   if(!this.speechDone){
    if(this.pitchEdited){
     if(time>=p.clearAt&&speechPos>=total){retimeReveal(p,time);this.speechDone=true;}
     else if(i===0)retimeReveal(p,Math.max(time,p.clearAt)+Math.max(0,total-speechPos)/(sampleRate*p.rate*this.bend));
    }else if(time>=p.clearEnd)this.speechDone=true;
   }
   let value=0;
   if(time>=0&&time<p.end){
    if(p.style!=='dj'&&time<p.clearAt&&time>=this.nextAt){
     const progress=time/p.clearAt,uncertain=p.uncertainty*(1-progress)**1.5;
     const size=.045+.14*progress,rate=p.rate*2**((this.random()-.5)*3*uncertain/12);
     const scan=(.15+.5*progress)*n,jitter=(this.random()-.5)*n*.48*uncertain;
     this.add(scan+jitter,size,rate,.72+.28*progress);
     this.nextAt=time+size*(.34+.85*uncertain)*( .85+.3*this.random()*uncertain);
    }
    if(p.style!=='quick'&&p.style!=='dj'&&time>=p.clearEnd-.08&&!this.bridge){
     this.bridge=true;this.add(this.anchor,Math.min(.4,p.rhythmAt-p.clearEnd+.22),p.rate,.35);
    }
    if(p.style==='dj'){
     if(this.hit<p.hits.length&&time>=p.hits[this.hit].at){const hit=p.hits[this.hit++];this.addVoice(hit.position,hit.seconds,hit.gain);}
    }else if(this.hit<p.hits.length&&time>=p.hits[this.hit]){
     this.add(this.anchor,Math.min(.22,p.beat*.4),p.rate,this.hit%2?.64:.88);this.hit++;
    }
    let grains=0,weight=0;
    let remaining=0;
    for(const grain of this.grains){
     const age=grain.age;
     let w;
     if(grain.edge)w=Math.min(1,age/grain.edge,(grain.size-1-age)/grain.edge);
     else{
      const position=age*grain.windowScale,index=Math.min(windowSteps-1,Math.floor(position));
      w=hann[index]+(hann[index+1]-hann[index])*(position-index);
     }
     grains+=this.read(grain.start+age*grain.rate+grain.pitchOffset)*w*grain.gain;weight+=w;grain.age++;grain.pitchOffset+=grain.rate*(this.bend-1);
     if(grain.age<grain.size)this.grains[remaining++]=grain;
    }
    this.grains.length=remaining;
    // A floor in the normalization retains the attack/release of isolated grains.
    grains/=Math.max(1,weight);
    if(time>=p.clearAt&&!this.speechDone){
     const age=time-p.clearAt,pos=p.style==='dj'?speechPos%n:speechPos;
     const edge=Math.min(1,age/.035,(p.clearEnd-time)/.035),mix=Math.min(1,age/.09);
     const repeatEdge=p.style==='dj'?Math.min(1,pos/(sampleRate*p.rate*this.bend*.012),(n-pos)/(sampleRate*p.rate*this.bend*.012)):1;
     const speech=pos<n-1?this.read(pos)*Math.max(0,edge)*repeatEdge:0;
     value=speech*mix+grains*(1-mix);this.speechOffset+=p.rate*(this.bend-1);
    }else value=grains;
    value*=Math.min(1,time/.06,(p.end-time)/.16);
   }
   if(time>=0&&time<p.end)value=this.effects.process(value,time,p);
   value=Number.isFinite(value)?value:0;peak=Math.max(peak,Math.abs(value));
   for(const channel of output)channel[i]=value;
  }
  this.telemetry+=frames;
  if(this.telemetry>=sampleRate/20){
   this.telemetry=0;const time=(currentFrame+frames)/sampleRate-this.startAt;
   this.port.postMessage({loopAt:p.loopAt,time,recording:this.recording,automating:this.automating,pitchTarget:12*Math.log2(p.rate*this.targetBend),step:p.style==='dj'&&time>=p.loopAt&&time<p.end?Math.floor((time-p.loopAt)/p.beat*4)%16:-1,phase:revealPhase(p,time),progress:Math.max(0,Math.min(1,time/p.end)),peak,effects:{...this.effects.current},seconds:p.end,pitch:12*Math.log2(p.rate*this.bend)});
   if(time>=p.end){this.active=false;this.grains=[];}
  }
  return true;
 }
}
registerProcessor('voice-reveal',VoiceRevealProcessor);
export {VoiceRevealProcessor};
