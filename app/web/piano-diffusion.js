const clamp=(v,a,b,f=a)=>Number.isFinite(v)?Math.max(a,Math.min(b,v)):f;
// One coordinated sound gesture: clear hammer nearby, stereo cloud farther
// away. A perceptual mapping of proximity, never a measured room simulation.
export function diffusionProfile(closeness,amount=1){
 const far=(1-clamp(closeness,0,1,1))**1.25*clamp(amount,0,1,1);
 return {far,cutoffHz:14000*Math.pow(3600/14000,far),directGain:1-.22*far,roomSend:1-.65*far,
  levelGain:1,attackExtra:.055*far,clarity:0,
  cloud:.92*far,tilt:-5*far,hold:1+.25*far,tail:1+.5*far};
}
export class PianoDiffusion {
 constructor(context,input,output){
  this.context=context;this.input=input;this.disposed=false;
  this.send=context.createGain();this.highpass=context.createBiquadFilter();
  this.shelf=context.createBiquadFilter();this.cloud=context.createConvolver();this.return=context.createGain();
  this.highpass.type='highpass';this.highpass.frequency.value=130;this.highpass.Q.value=.5;
  this.shelf.type='highshelf';this.shelf.frequency.value=3500;
  this.send.gain.value=0;this.return.gain.value=0;
  // Independent dense stereo impulses smear each strike without periodic
  // delay taps, feedback, off-scale oscillators or new attacks at rest.
  const length=Math.ceil(context.sampleRate*1.1),buffer=context.createBuffer(2,length,context.sampleRate);
  let seed=94127;
  for(let channel=0;channel<2;channel++){
   const data=buffer.getChannelData(channel);let low=0,energy=0;
   for(let i=0;i<length;i++){
    const t=i/context.sampleRate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=seed/2147483648-1;low=.4*low+.6*noise;
    data[i]=low*(1-Math.exp(-t/.022))*Math.exp(-t/.19)*(1-i/length);energy+=data[i]**2;
   }
   const gain=.85/Math.sqrt(energy);for(let i=0;i<length;i++)data[i]*=gain;
  }
  this.cloud.normalize=false;this.cloud.buffer=buffer;
  input.connect(this.send);this.send.connect(this.highpass);this.highpass.connect(this.shelf);
  this.shelf.connect(this.cloud);this.cloud.connect(this.return);this.return.connect(output);
 }
 update(profile,immediate=false){
  if(this.disposed)return;
  const time=this.context.currentTime;
  const set=(param,value)=>{param.cancelScheduledValues(time);if(immediate)param.setValueAtTime(value,time);else param.setTargetAtTime(value,time,.035);};
  set(this.send.gain,Math.sqrt(profile.cloud));set(this.return.gain,Math.sqrt(profile.cloud));set(this.shelf.gain,profile.tilt);
 }
 dispose(){
  if(this.disposed)return;this.disposed=true;
  const now=this.context.currentTime;this.return.gain.cancelScheduledValues(now);this.return.gain.setTargetAtTime(0,now,.008);
  this.input.disconnect(this.send);
  setTimeout(()=>{for(const node of [this.send,this.highpass,this.shelf,this.cloud,this.return])node.disconnect();this.cloud.buffer=null;},50);
 }
}
