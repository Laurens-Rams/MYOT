// Original, adjustable patches informed by artist production accounts. These
// are not artist presets, samples or a transcription of a released recording.
const TAU=2*Math.PI,clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const hz=n=>440*2**((n-69)/12);
const blep=(p,d)=>p<d?((p/=d),p+p-p*p-1):p>1-d?((p=(p-1)/d),p*p+p+p+1):0;
const saw=(p,d)=>2*p-1-blep(p,d);
export class StructuredSynth {
 constructor(rate=48000){
  this.rate=rate;this.delayL=new Float32Array(Math.ceil(rate*4));this.delayR=new Float32Array(this.delayL.length);
  this.params={detailAmount:0,detailPosition:0,voice:'dub',body:.52,friction:.4,brightness:.45,attack:.012,decay:2.1,echo:.48,feedback:.48,width:.65,bpm:125};this.reset();
 }
 reset(){this.frames=0;this.detailAmount=this.detailPosition=0;this.voices=[];this.hitCount=0;this.index=0;this.delayL.fill(0);this.delayR.fill(0);this.echoL=this.echoR=this.hpL=this.hpR=0;this.gate=false;this.lease=0;this.phase=0;}
 set(d){
  if(d.reset)this.reset();
  this.params.detailAmount=clamp(d.detailAmount??0);this.params.detailPosition=clamp(d.detailPosition??0,-1,1);
  if(d.voice&&d.voice!==this.params.voice){this.reset();this.params.voice=d.voice;}
  for(const k of ['body','friction','brightness','echo','feedback','width'])if(Number.isFinite(d[k]))this.params[k]=clamp(d[k]);
  for(const [k,a,b] of [['attack',.003,2],['decay',.2,8],['bpm',20,200]])if(Number.isFinite(d[k]))this.params[k]=clamp(d[k],a,b);
  this.gate=!!d.gate;
  this.lease=this.frames+clamp(d.leaseMs||250,30,1000)*this.rate/1000;
  if(d.trigger&&this.gate&&Array.isArray(d.notes))this.trigger(d.notes,d.strength??.5,d.step??0);
 }
 trigger(input,strength,step){
  const notes=[...new Set(input.filter(n=>Number.isInteger(n)&&n>=24&&n<=100))].slice(0,5);if(!notes.length)return;
  const p=this.params,pad=p.voice==='chords';this.hitCount++;
  if(pad){
   for(const v of this.voices)if(!notes.includes(v.note)&&!v.off){v.off=true;v.releaseAge=0;v.releaseLevel=v.env;}
  }
  for(let j=0;j<notes.length;j++){
   const held=pad&&this.voices.find(v=>v.note===notes[j]&&!v.off);
   if(held){held.holdUntil=this.frames+this.rate*(1.3+p.decay*.55);held.pulse=.1+.12*strength;continue;}
   const d=hz(notes[j])/this.rate,pan=notes.length===1?0:(j/(notes.length-1)*2-1)*.48;
   this.voices.push({note:notes[j],d,phase:0,phase2:.17+j*.13,phase3:.36,age:0,env:0,off:false,releaseAge:0,
    holdUntil:this.frames+this.rate*(1.3+p.decay*.55),pan,lp:0,lp2:0,bp:0,
    strength:clamp(strength),step,level:(p.voice==='synth'?.22:.14)/Math.sqrt(notes.length),pulse:0});
  }
  if(this.voices.length>24)this.voices.splice(0,this.voices.length-24);
 }
 process(left,right=left){
  const p=this.params,r=this.rate,kind=p.voice,pad=kind==='chords',synth=kind==='synth';
  const beat=r*60/p.bpm,len=this.delayL.length,dl=Math.min(len-1,Math.round(beat*.75)),dr=Math.min(len-1,Math.round(beat*1.25));
  const feedback=Math.min(.77,.12+p.feedback*.65),echo=p.echo*(pad?.32:.7);
  for(let i=0;i<left.length;i++,this.frames++){
   const alive=this.gate&&this.frames<this.lease;let l=0,rr=0,dryL=0,dryR=0;
   const slew=1-Math.exp(-1/(.035*r));this.detailAmount+=((alive&&synth?p.detailAmount:0)-this.detailAmount)*slew;this.detailPosition+=(p.detailPosition-this.detailPosition)*slew;
   this.phase+=1/r;
   for(const v of this.voices){
    const t=v.age++/r;
    if(pad&&(!alive||this.frames>=v.holdUntil)&&!v.off){v.off=true;v.releaseAge=0;v.releaseLevel=v.env;}
    const a=pad?Math.max(.12,p.attack):p.attack;
    let env;
    if(pad)env=v.off?v.releaseLevel*Math.exp(-v.releaseAge++/r*6/(.5+p.decay)):Math.min(1,t/a)*.68;
    else {const hold=synth?[.08,.035,.15,.055][v.step%4]:.075+p.body*.12;const release=synth?.12+p.decay*.2:.15+p.decay*.12;env=Math.min(1,t/a)*Math.exp(-Math.max(0,t-a-hold)*6/release);}
    v.env=env;if(env<.00001&&t>a+.2){v.dead=true;continue;}
    // Very small, deterministic oscillator motion changes texture, never the
// intended MIDI pitch. Detuned pairs and slow filter motion give a living tone.
    const drift=1+.0007*Math.sin(this.phase*.49+v.note),detune=2**((2+p.body*5)/1200);
    v.phase=(v.phase+v.d*drift)%1;v.phase2=(v.phase2+v.d*detune)%1;v.phase3=(v.phase3+v.d*.5)%1;
    const raw=(saw(v.phase,v.d)+saw(v.phase2,v.d*detune))*.38+Math.sin(TAU*v.phase3)*(synth?.08:.12);
    const contour=pad?.75+.15*Math.sin(this.phase*.35+v.note):.22+.78*Math.exp(-t*(synth?9:17));
    const cut=220+Math.pow(p.brightness,1.6)*4600+contour*(synth?5200:2300)*( .35+.65*v.strength);
    const f=Math.min(.82,2*Math.sin(Math.PI*Math.min(cut,r*.12)/r));
    const high=raw-v.lp-(1.15-p.friction*.4)*v.bp;v.bp+=f*high;v.lp+=f*v.bp;
    const tone=synth?v.lp*.84+v.bp*.12:v.bp*.5+v.lp*.6;
    const drive=1+p.friction*2.4,signal=Math.tanh(tone*drive)/Math.sqrt(drive)*env*v.level;
    v.pulse*=.9995;const pulse=1+v.pulse;
    l+=signal*Math.sqrt((1-v.pan)*.5)*pulse;rr+=signal*Math.sqrt((1+v.pan)*.5)*pulse;
    const bias=(v.note>=48?.9:.28)*this.detailPosition,placement=bias+v.pan*.25*(1-Math.abs(bias));
    const pan=clamp(v.pan+this.detailAmount*(placement-v.pan),-.95,.95);
    dryL+=signal*Math.sqrt((1-pan)*.5)*pulse;dryR+=signal*Math.sqrt((1+pan)*.5)*pulse;
   }
   if(this.frames%128===0)this.voices=this.voices.filter(v=>!v.dead);
   const a=this.delayL[(this.index-dl+len)%len],b=this.delayR[(this.index-dr+len)%len];
   // Band-limited, saturated cross feedback. The dry centre is always present;
// memory gets darker and narrower than a fresh attack.
   this.echoL+=(a-this.echoL)*.12;this.echoR+=(b-this.echoR)*.12;
   this.hpL+=(this.echoL-this.hpL)*.018;this.hpR+=(this.echoR-this.hpR)*.018;
   const el=this.echoL-this.hpL,er=this.echoR-this.hpR,mid=(el+er)*.5;
   this.delayL[this.index]=Math.tanh(l+er*feedback);this.delayR[this.index]=Math.tanh(rr+el*feedback);
   left[i]=Math.tanh(dryL+(mid+(el-mid)*p.width)*echo);
   right[i]=Math.tanh(dryR+(mid+(er-mid)*p.width)*echo);
   this.index=(this.index+1)%len;
  }
 }
}
