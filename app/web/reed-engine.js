// An original, reed-inspired solo: pressure-dependent harmonic spectra,
// tongue consonants and filtered air. This is not a sampled or calibrated sax.
const TAU=2*Math.PI,clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),size=2048;
const hz=n=>440*2**((n-69)/12);
export class ReedEngine {
 constructor(rate=48000){
  this.rate=rate;this.params={brightness:.5,body:.65,breath:.25,attack:.018,decay:.6,echo:.22,feedback:.3,width:.8,bpm:125};
  this.delayL=new Float32Array(Math.ceil(rate*2));this.delayR=new Float32Array(this.delayL.length);this.cache=new Map();this.reset();
 }
 reset(){this.frames=0;this.gate=false;this.lease=0;this.hitCount=0;this.voices=[];this.seed=51029;this.index=0;this.echoL=this.echoR=this.dc=0;this.delayL.fill(0);this.delayR.fill(0);}
 tables(note){
  if(this.cache.has(note))return this.cache.get(note);
  const f=hz(note),dark=new Float32Array(size),bright=new Float32Array(size);
  for(let h=1;h<=Math.min(28,Math.floor(this.rate*.43/f));h++){
   const frequency=f*h;
   // Both odd and even harmonics: conical-reed colour. Pressure brings out
   // upper harmonics around the broad body/edge bands, rather than detuning.
   const body=Math.exp(-.5*((frequency-1050)/650)**2),edge=Math.exp(-.5*((frequency-2450)/950)**2);
   const a=(h===1?1:.8/Math.pow(h,1.8))*(1+.35*body);
   const b=(h===1?.7:1.1/Math.pow(h,1.05))*(.6+1.6*body+.7*edge)/(1+(frequency/6500)**4);
   for(let i=0;i<size;i++){const s=Math.sin(TAU*i*h/size+.12*(h%3));dark[i]+=s*a;bright[i]+=s*b;}
  }
  const norm=table=>{let sum=0;for(const v of table)sum+=v*v;const k=.65/Math.sqrt(sum/size);for(let i=0;i<size;i++)table[i]*=k;};
  norm(dark);norm(bright);const result={dark,bright};this.cache.set(note,result);return result;
 }
 set(d){
  if(d.reset)this.reset();
  for(const k of ['brightness','body','breath','echo','feedback','width'])if(Number.isFinite(d[k]))this.params[k]=clamp(d[k]);
  for(const [k,a,b] of [['attack',.004,.2],['decay',.12,2],['bpm',30,200]])if(Number.isFinite(d[k]))this.params[k]=clamp(d[k],a,b);
  this.gate=!!d.gate;this.lease=this.frames+clamp(d.leaseMs??250,30,1000)*this.rate/1000;
  if(this.gate&&d.sustain)for(const v of this.voices)if(!v.off)v.until=this.frames+this.rate*.18;
  if(!this.gate||!d.trigger||!Number.isInteger(d.note)||d.note<36||d.note>88)return;
  const strength=clamp(d.strength??.6),old=this.voices.find(v=>!v.off&&v.note===d.note);
  const until=this.frames+this.rate*(.1+.11*strength);
  if(old&&!d.onset){old.until=until;old.pressure=strength;old.tongue=1;}
  else{
   for(const v of this.voices)v.off=true;
   this.voices.push({note:d.note,...this.tables(d.note),phase:0,env:0,pressure:strength,energy:strength,tongue:1,age:0,until,off:false,airLow:0,airHigh:0});
   if(this.voices.length>3)this.voices=this.voices.slice(-3);
  }
  this.hitCount++;
 }
 process(left,right=left){
  const p=this.params,r=this.rate,len=this.delayL.length;
  const dl=Math.min(len-1,Math.round(r*60/p.bpm*.75)),dr=Math.min(len-1,Math.round(r*60/p.bpm*1.25));
  const attack=1-Math.exp(-4/(p.attack*r)),release=1-Math.exp(-6/(p.decay*r)),stop=1-Math.exp(-6/(.07*r));
  const smoothing=1-Math.exp(-1/(.018*r)),airHigh=1-Math.exp(-TAU*700/r),airLow=1-Math.exp(-TAU*6500/r);
  for(let i=0;i<left.length;i++,this.frames++){
   const alive=this.gate&&this.frames<this.lease;let dry=0,send=0;
   for(const v of this.voices){
    const held=alive&&!v.off&&this.frames<v.until;
    v.energy+=(v.pressure-v.energy)*smoothing;
    const target=held?(.28+.72*v.energy):0;
    v.env+=(target-v.env)*(target>v.env?attack:alive?(v.off?Math.max(release,1-Math.exp(-6/(.1*r))):release):stop);
    v.age++;v.tongue*=Math.exp(-1/(.025*r));
    // Pitch stays exactly scale-locked; breath and spectral pressure provide
    // the instability, not continuous pitch wander or random note selection.
    v.phase=(v.phase+hz(v.note)/r)%1;const x=v.phase*size,j=Math.floor(x),f=x-j,k=(j+1)%size;
    const dark=v.dark[j]*(1-f)+v.dark[k]*f,bright=v.bright[j]*(1-f)+v.bright[k]*f;
    const open=clamp(.08+.7*p.brightness+.18*v.energy+.16*v.tongue);
    const body=dark*(1-open)+bright*open;
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;const noise=this.seed/2147483648-1;
    v.airHigh+=(noise-v.airHigh)*airHigh;v.airLow+=(noise-v.airHigh-v.airLow)*airLow;
    const air=v.airLow*(.025+.5*p.breath)*(.45+.55*v.energy+v.tongue);
    const reed=body*(.65+.35*p.body)+Math.sin(TAU*v.phase)*(1-p.body)*.35;
    // The brief tongue dip/return remains audible within a sustained train.
    const consonant=1-.32*v.tongue;
    const sample=(reed*consonant+air)*v.env*.19;
    dry+=sample;send+=sample*(.2+.8*Math.exp(-v.age/(.18*r)));
   }
   const a=this.delayL[(this.index-dl+len)%len],b=this.delayR[(this.index-dr+len)%len];
   this.echoL+=(a-this.echoL)*.12;this.echoR+=(b-this.echoR)*.12;
   this.delayL[this.index]=alive?send+this.echoR*p.feedback*.65:0;
   this.delayR[this.index]=alive?send*.7+this.echoL*p.feedback*.65:0;
   const mid=(this.echoL+this.echoR)*.5,side=(this.echoL-this.echoR)*p.width*.5;
   left[i]=Math.tanh(dry+(mid+side)*p.echo*.6);right[i]=Math.tanh(dry+(mid-side)*p.echo*.6);
   this.index=(this.index+1)%len;
   if(this.frames%128===0)this.voices=this.voices.filter(v=>v.env>.00001||alive&&!v.off&&this.frames<v.until);
  }
 }
}
