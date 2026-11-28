// Live pitch-wheel bend or filter swell; incoming music keeps playing throughout.
// Matched by docs/max/shake/pitch-bend.genexpr on the complete Ableton phone buses.
import {shakeSettings} from './shake-settings.js';
const N=16384,clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const guard=y=>Math.abs(y)>.85?Math.sign(y)*(.85+.13*Math.tanh((Math.abs(y)-.85)/.13)):y;
export class ShakeDSP{
 constructor(sr){this.sr=sr;this.pitch=[new Float32Array(N),new Float32Array(N)];this.pitchPos=0;this.phase=0;this.bendMix=0;this.room=Array.from({length:4},()=>new Float32Array(N));this.delays=[.0311,.0373,.0437,.0539].map(t=>Math.min(N-1,Math.floor(t*sr)));this.damped=new Float64Array(4);this.p=shakeSettings();this.wp=0;this.ic1=[0,0];this.ic2=[0,0];this.body=[0,0];this.filtered=[0,0];this.mix=0;this.active=false;this.triggerId=0;this.lease=0;this.elapsed=0;}
 set(p={}){this.p={...shakeSettings(p),enabled:p.enabled===true};this.lease=this.sr*1.2;if(p.trigger!==this.triggerId){this.triggerId=p.trigger;if(p.trigger>0&&p.enabled&&!this.active){this.elapsed=0;this.active=true;this.resetFilter=true;}}}
 // An untriggered insert is dry. Keep the pitch history for the first
 // gesture without running two pitch readers, filters and a reverb per sample.
 copyDryBlock(input,output){
  if(this.active||this.mix!==0||this.bendMix!==0)return false;
  const frames=output[0].length,left=input[0],right=input[1]??left;
  for(let channel=0;channel<2;channel++){
   const source=channel?right:left,out=output[channel];
   if(source)out.set(source);else out.fill(0);
   const ring=this.pitch[channel];
   for(let i=0,at=this.pitchPos;i<frames;i++,at=(at+1)%N)ring[at]=out[i];
  }
  this.pitchPos=(this.pitchPos+frames)%N;this.wp=(this.wp+frames)%N;
  if(this.p.enabled)this.lease-=frames;
  return true;
 }
 process(l,r){const p=this.p,sr=this.sr,valid=p.enabled&&--this.lease>0;
 // Always fill the ring, including bypass: the bend starts on the current music.
 this.pitch[0][this.pitchPos]=l;this.pitch[1][this.pitchPos]=r;
 if(this.resetFilter){this.ic1.fill(0);this.ic2.fill(0);this.body[0]=l;this.body[1]=r;this.resetFilter=false;}
 if(this.active)this.elapsed+=1/sr;
 const x=clamp((this.elapsed-p.hold)/p.release,0,1),fall=1-x*x*(3-2*x),rise=clamp(this.elapsed/p.rise,0,1);
 const semitones=valid&&this.active?p.bend*p.amount*rise*rise*(3-2*rise)*fall:0;
 const span=Math.min(N-4,sr*.08),ratio=2**(semitones/12);
 this.phase=(this.phase+(1-ratio)/span+1)%1;
 const q=(this.phase+.5)%1,w=.5-.5*Math.cos(2*Math.PI*this.phase);
 const read=(ch,phase)=>{const pos=(this.pitchPos-2-phase*span+N)%N,i=Math.floor(pos),f=pos-i;return this.pitch[ch][i]*(1-f)+this.pitch[ch][(i+1)%N]*f;};
 const bent=[read(0,this.phase)*w+read(0,q)*(1-w),read(1,this.phase)*w+read(1,q)*(1-w)];
 this.pitchPos=(this.pitchPos+1)%N;
 const bendTarget=valid&&this.active&&p.mode==='bend'&&Math.abs(p.bend*p.amount)>.001?Math.min(1,this.elapsed/.02)*clamp((p.hold+p.release-this.elapsed)/.08,0,1):0;
 this.bendMix+=(bendTarget-this.bendMix)*Math.min(1,1/(sr*.009));
 const env=this.active?Math.min(1,this.elapsed/.055)*(1-x*x*(3-2*x)):0;
 this.mix+=((valid?p.amount*env:0)-this.mix)*Math.min(1,1/(sr*.009));
 // A single opening gesture, independent of tempo. The resonance colours the input;
 // it cannot oscillate by itself or freeze a note. The original attack remains mixed in.
 const progress=clamp(this.elapsed/Math.max(.45,p.hold*.9),0,1),cutoff=Math.min(sr*.35,140*Math.pow(2,(2.5+2*p.tone)*progress));
 const g=Math.tan(Math.PI*cutoff/sr),k=.9,a1=1/(1+g*(g+k));
 for(let i=0;i<2;i++){const v=i?r:l,v3=v-this.ic2[i],band=a1*(this.ic1[i]+g*v3),low=this.ic2[i]+g*band;this.ic1[i]=2*band-this.ic1[i];this.ic2[i]=2*low-this.ic2[i];this.filtered[i]=low*.35+Math.tanh(band*2)*1.2;}
 const hp=1-Math.exp(-2*Math.PI*70/sr),damp=1-Math.exp(-2*Math.PI*(3200+4000*p.tone)/sr);
 this.body[0]+=hp*(l-this.body[0]);this.body[1]+=hp*(r-this.body[1]);
 for(let i=0;i<4;i++){const v=this.room[i][(this.wp-this.delays[i]+N)%N];this.damped[i]+=damp*(v-this.damped[i]);}
 const [a,b,c,d]=this.damped,feedL=(l-this.body[0])*this.mix*.7,feedR=(r-this.body[1])*this.mix*.7;
 const feedback=[a+b+c+d,a-b+c-d,a+b-c-d,a-b-c+d];
 for(let i=0;i<4;i++)this.room[i][this.wp]=(i%2?feedR:feedL)+feedback[i]*.435;
 this.wp=(this.wp+1)%N;
 const side=(l-r)*.5,room=p.feedback/.65,wetL=(a+c)*.65,wetR=(b+d)*.65;
 const addL=(this.filtered[0]-l)*.88+side*p.space*.9+Math.tanh(wetL*2)*room*1.9;
 const addR=(this.filtered[1]-r)*.88-side*p.space*.9+Math.tanh(wetR*2)*room*1.9;
 if(this.active&&(this.elapsed>p.hold+p.release+.15||!valid)&&this.mix<.001)this.active=false;
 if(p.mode==='bend')return this.bendMix>.0001?[guard(l+(bent[0]-l)*this.bendMix),guard(r+(bent[1]-r)*this.bendMix)]:[l,r];
 return this.mix>.0001?[guard((l+addL*this.mix)/(1+.7*this.mix)),guard((r+addR*this.mix)/(1+.7*this.mix))]:[l,r];
 }
}
