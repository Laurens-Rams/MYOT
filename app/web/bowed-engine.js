// Recorded violin: preserve the bow onset, crossfade long sustain loops,
// and interpolate soft/strong bows. No oscillators or random note selection.
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),TAU=2*Math.PI;
const read=(a,x)=>{const i=Math.floor(x),f=x-i;return (a[i]||0)*(1-f)+(a[i+1]||0)*f;};
export class BowedEngine {
 constructor(rate=48000){
  this.rate=rate;this.bank=[];this.params={brightness:.55,pressure:.55,ensemble:.28,attack:.055,decay:.85,space:.22,width:.72};
  this.roomL=new Float32Array(Math.ceil(rate*.3));this.roomR=new Float32Array(this.roomL.length);this.reset();
 }
 load(bank){this.bank=bank;}
 reset(){this.frames=0;this.lease=0;this.gate=false;this.voices=[];this.hitCount=0;this.index=0;this.roomL.fill(0);this.roomR.fill(0);this.lpL=this.lpR=this.hpL=this.hpR=0;}
 layer(note,dynamic){
  const choices=this.bank.filter(s=>s.dynamic===dynamic);
  if(!choices.length)return null;
  const s=choices.reduce((a,b)=>Math.abs(b.midi-note)<Math.abs(a.midi-note)?b:a);
  return {s,position:0,step:s.rate/this.rate*s.tuning*2**((note-s.midi)/12)};
 }
 set(data){
  if(data.reset)this.reset();
  for(const key of ['brightness','pressure','ensemble','space','width'])if(Number.isFinite(data[key]))this.params[key]=clamp(data[key]);
  for(const [key,a,b] of [['attack',.008,.45],['decay',.12,3]])if(Number.isFinite(data[key]))this.params[key]=clamp(data[key],a,b);
  this.gate=!!data.gate;this.lease=this.frames+clamp(data.leaseMs??250,30,1000)*this.rate/1000;
  // Hold an already sounding bow during the movement envelope's release.
  // This renews neither the attack nor its pressure/edge articulation.
  if(this.gate&&data.sustain)for(const v of this.voices)if(!v.off)v.until=this.frames+this.rate*.18;
  if(!this.gate||!data.trigger||!this.bank.length)return;
  const notes=(data.notes||[]).filter(n=>Number.isInteger(n)&&n>=48&&n<=96).slice(0,2);
  if(!notes.length)return;
  const pressure=clamp(data.strength??.6),until=this.frames+this.rate*clamp((data.holdMs??350)/1000,.08,.6);
  for(const v of this.voices)if(data.onset||!notes.includes(v.note))v.off=true;
  notes.forEach((note,index)=>{
   let v=this.voices.find(v=>!v.off&&v.note===note);
   if(!v){v={note,index,layers:[this.layer(note,'p'),this.layer(note,'f')],env:0,energy:pressure,edge:0,age:0,off:false};this.voices.push(v);}
   v.pressure=pressure;v.until=until;v.edge=1;v.index=index;
  });
  // Outgoing bows receive a short crossfade; at most three pairs coexist.
  this.voices=this.voices.slice(-6);this.hitCount++;
 }
 sample(layer){
  const s=layer.s,start=s.loopStart*s.rate,end=s.loopEnd*s.rate,fade=s.crossfade*s.rate;
  let x=layer.position;
  if(x>=end)x=layer.position=start+fade+(x-end)%(end-start-fade);
  let l=read(s.left,x),r=read(s.right,x);
  if(x>end-fade){const amount=(x-end+fade)/fade,head=start+x-end+fade;l=l*(1-amount)+read(s.left,head)*amount;r=r*(1-amount)+read(s.right,head)*amount;}
  layer.position+=layer.step;return [l,r];
 }
 process(left,right=left){
  const p=this.params,rate=this.rate,len=this.roomL.length;
  const attack=1-Math.exp(-4/(p.attack*rate)),release=1-Math.exp(-6/(p.decay*rate)),cross=1-Math.exp(-6/(.16*rate)),stop=1-Math.exp(-6/(.07*rate));
  const smooth=1-Math.exp(-1/(.025*rate)),edgeDecay=Math.exp(-1/(.045*rate));
  const low=1-Math.exp(-TAU*(1700*5**p.brightness)/rate),high=1-Math.exp(-TAU*190/rate);
  for(let i=0;i<left.length;i++,this.frames++){
   const alive=this.gate&&this.frames<this.lease;let l=0,r=0;
   for(const v of this.voices){
    const held=alive&&!v.off&&this.frames<v.until;
    v.energy+=(v.pressure-v.energy)*smooth;
    const target=held?.55+.45*v.energy:0;
    v.env+=(target-v.env)*(target>v.env?attack:!alive?stop:v.off?cross:release);
    const soft=this.sample(v.layers[0]),hard=this.sample(v.layers[1]);
    const weight=clamp(.05+.72*p.pressure+.2*v.energy+.08*v.edge);
    const gain=v.env*(v.index? p.ensemble*.65:1)*.82*(1-.12*v.edge);
    l+=(soft[0]*(1-weight)+hard[0]*weight)*gain;r+=(soft[1]*(1-weight)+hard[1]*weight)*gain;
    v.edge*=edgeDecay;v.age++;
   }
   this.lpL+=(l-this.lpL)*low;this.lpR+=(r-this.lpR)*low;
   this.hpL+=(this.lpL-this.hpL)*high;this.hpR+=(this.lpR-this.hpR)*high;
   const dryL=this.lpL-this.hpL,dryR=this.lpR-this.hpR;
   const tap=(buffer,seconds)=>buffer[(this.index-Math.round(seconds*rate)+len)%len];
   const roomL=tap(this.roomR,.043)*.55+tap(this.roomL,.097)*.28+tap(this.roomR,.163)*.17;
   const roomR=tap(this.roomL,.061)*.55+tap(this.roomR,.113)*.28+tap(this.roomL,.191)*.17;
   this.roomL[this.index]=alive?dryL:0;this.roomR[this.index]=alive?dryR:0;
   const a=dryL+roomL*p.space,b=dryR+roomR*p.space,mid=(a+b)*.5,side=(a-b)*p.width*.5;
   left[i]=Math.tanh(mid+side);right[i]=Math.tanh(mid-side);this.index=(this.index+1)%len;
   if(this.frames%128===0)this.voices=this.voices.filter(v=>v.env>.00001||alive&&!v.off&&this.frames<v.until);
  }
 }
}
