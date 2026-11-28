// Original noise excitation for the damped resonators.
// Rebuild: python3 scripts/generate_shakers.py
const transient=Int8Array.from(atob('APoCOtXmSvbb7AnvAwkABPom1Qr+GOwRAOr9HQrv+wgI7RMA/+wAEPH9Aw0FAAD+8w/4C+4P+P/9B/4H/vcGBPkJ/PsG//0E+wb5BQD9BAD6AwL7Av0BAgD+AAL/AAEAAP4BAAEAAAAAAv4BAAD/AQD/AAEAAAEAAAD/AQAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='),c=>c.charCodeAt(0));
const materials=[
 {name:'Sub pulse', note:50, cutoff:6200, echo:0, modes:[[1,1,.090],[1.52,.16,.048]]},
 {name:'Dub wood', note:57, cutoff:2100, echo:.36, modes:[[1,1,.082],[3,.68,.038],[5,.25,.017]]},
 {name:'Brushed metal', note:60, cutoff:7600, echo:.09, modes:[[1,1,.135],[2.72,.62,.076],[4.13,.46,.044]]},
 {name:'Skin drums', note:53, cutoff:3100, echo:.15, modes:[[1,1,.115],[1.50,.67,.074],[2.28,.32,.036]]}
];
const notes=[50,57,60,53,45,53,62,50,48,55,57,45];
const banks=new WeakMap();

export function mrt2Position(region){
 const note=notes[region],pitch=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'][note%12];
 return materials[region%4].name+' · '+pitch+(Math.floor(note/12)-1);
}

function strikeBuffer(ctx,material){
 const rate=16000,buffer=ctx.createBuffer(1,rate*.60,rate),out=buffer.getChannelData(0);
 const hz=440*2**((material.note-69)/12);
 for(const [ratio,level,decay] of material.modes){
  const angle=2*Math.PI*hz*ratio/rate,r=Math.exp(-1/(rate*decay));
  const a=2*r*Math.cos(angle),b=r*r,drive=Math.sin(angle);
  let previous=0,older=0;
  for(let i=0;i<out.length;i++){
   const j=i>>1,x=(i%2?((transient[j]||0)+(transient[j+1]||0))*.5:transient[j]||0)/128;
   const value=a*previous-b*older+drive*x;
   out[i]+=level*value;
   older=previous;previous=value;
  }
 }
 let peak=0;
 for(const v of out)peak=Math.max(peak,Math.abs(v));
 for(let i=0;i<out.length;i++)out[i]*=.38/peak*Math.min(1,(out.length-1-i)/240);
 return buffer;
}

export class MRT2PanSound {
 constructor(ctx,bus){
  this.ctx=ctx;this.bus=bus;
  if(!banks.has(ctx))banks.set(ctx,materials.map(m=>strikeBuffer(ctx,m)));
  this.hits=banks.get(ctx);
  this.body=ctx.createBiquadFilter();this.body.type='lowpass';this.body.Q.value=.70;
  this.high=ctx.createBiquadFilter();this.high.type='highpass';this.high.frequency.value=430;
  this.delay=ctx.createDelay(.5);this.delay.delayTime.value=.375;
  this.wet=ctx.createGain();this.wet.gain.value=0;
  this.body.connect(bus);
  this.body.connect(this.high).connect(this.delay).connect(this.wet).connect(bus);
 }
 select(region,pan,at=this.ctx.currentTime){
  const index=region%4,material=materials[index];
  this.body.frequency.setTargetAtTime(material.cutoff,at,.009);
  this.wet.gain.setTargetAtTime(material.echo,at,.012);
  if(!pan)return;
  const hit=this.ctx.createBufferSource();
  hit.buffer=this.hits[index];
  hit.playbackRate.value=2**((notes[region]-material.note)/12);
  hit.connect(this.bus);hit.onended=()=>hit.disconnect();hit.start(at);
 }
 disconnect(){for(const node of [this.body,this.high,this.delay,this.wet])node.disconnect();}
}
