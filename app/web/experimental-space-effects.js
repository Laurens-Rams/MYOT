// Continuous stereo effects; no additional notes or pitch sequences.
export const SPACE_EFFECTS=new Set(['wide_bloom','rhythm_echo','room_swell']);
const BLOOM_DELAYS=[[.013,.021],[.018,.029],[.021,.032],[.008,.014]];
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const guard=x=>Math.abs(x)<=.85?x:Math.sign(x)*(.85+.14*Math.tanh((Math.abs(x)-.85)/.14));
export class ExperimentalSpaceEffects {
 constructor(sr,space){this.sr=sr;this.fastA=1-Math.exp(-1/(.012*sr));this.slowA=1-Math.exp(-1/(.15*sr));this.space=space;this.capacity=Math.ceil(sr*3.1);this.lines=[new Float32Array(this.capacity),new Float32Array(this.capacity)];this.out=new Float64Array(2);this.send=new Float64Array(2);this.reset();}
 reset(){for(const line of this.lines)line.fill(0);this.index=0;this.phase=0;this.low=[0,0];this.high=[0,0];this.damp=[0,0];this.fast=this.slow=0;this.mix=0;this.room=0;this.width=1;this.delay=this.targetDelay??null;this.space.clear();}
 set(p,bpm){this.p=p;this.bpm=clamp(bpm,20,240);this.hp=1-Math.exp(-2*Math.PI*170/this.sr);this.lp=1-Math.exp(-2*Math.PI*(900+8500*p.filter*p.filter)/this.sr);this.slew=1-Math.exp(-1/(.025*this.sr));this.targetDelay=Math.min(this.capacity-2,60/this.bpm*this.sr*p.division*[.75,1,1.5,.5][p.variation]);if(this.delay===null)this.delay=this.targetDelay;}
 read(c,delay){const at=(this.index-clamp(delay,1,this.capacity-2)+this.capacity)%this.capacity,j=Math.floor(at),f=at-j,a=this.lines[c];return a[j]*(1-f)+a[(j+1)%a.length]*f;}
 process(l,r){const p=this.p,s=this.slew;this.mix+=(p.mix-this.mix)*s;this.room+=(p.space-this.room)*s;this.width+=(p.width-this.width)*s;
  for(let c=0;c<2;c++){const input=c?r:l;this.high[c]+=(input-this.high[c])*this.hp;this.low[c]+=((input-this.high[c])-this.low[c])*this.lp;this.send[c]=this.low[c];}
  const send=this.send,magnitude=Math.max(Math.abs(l),Math.abs(r));this.fast+=(magnitude-this.fast)*this.fastA;this.slow+=(magnitude-this.slow)*this.slowA;
  let wl=0,wr=0;
  if(p.mode==='wide_bloom'){
   const bases=BLOOM_DELAYS[p.variation],depth=(.0002+.002*p.activity)*(p.variation===2?1.5:1),rate=.11+.43*p.modRate;
   wl=this.read(0,(bases[0]+depth*Math.sin(this.phase*rate))*this.sr);wr=this.read(1,(bases[1]+depth*Math.sin(this.phase*rate*1.13+1.7))*this.sr);
   if(p.variation===2){wl=(wl+this.read(1,(.038+depth*Math.sin(this.phase*rate*.83+3))*this.sr))*.7;wr=(wr+this.read(0,(.044+depth*Math.sin(this.phase*rate*.91+4))*this.sr))*.7;}
   this.lines[0][this.index]=send[0];this.lines[1][this.index]=send[1];
  }else if(p.mode==='rhythm_echo'){
   // Smooth shared-BPM changes instead of jumping the delay read head.
   this.delay+=(this.targetDelay-this.delay)*Math.min(.0002,1/(.15*this.sr));
   const a=this.read(0,this.delay),b=this.read(1,this.delay),feedback=.12+.6*p.repeats;
   this.damp[0]+=(a-this.damp[0])*.22;this.damp[1]+=(b-this.damp[1])*.22;
   this.lines[0][this.index]=Math.tanh(send[0]+this.damp[1]*feedback);this.lines[1][this.index]=Math.tanh(send[1]+this.damp[0]*feedback);
   const duck=1/(1+p.activity*3*Math.max(0,this.fast/Math.max(.004,this.slow)-.75));wl=a*duck;wr=b*duck;
  }else{
   const predelay=.012+.075*p.activity;wl=this.read(0,predelay*this.sr);wr=this.read(1,(predelay+.006)*this.sr);this.lines[0][this.index]=send[0];this.lines[1][this.index]=send[1];
  }
  const mid=(wl+wr)*.5,side=(wl-wr)*.5*this.width;wl=mid+side;wr=mid-side;
  const room=this.space.process(p.mode==='room_swell'?wl:send[0],p.mode==='room_swell'?wr:send[1]);let a,b;
  if(p.mode==='room_swell'){const wet=this.mix*(1+.8*this.room);const dry=Math.cos(this.mix*Math.PI/2);a=l*dry+room[0]*wet*2.2;b=r*dry+room[1]*wet*2.2;}
  else{const dry=Math.cos(this.mix*Math.PI/2),wet=Math.sin(this.mix*Math.PI/2)*(p.mode==='rhythm_echo'?1.1:.9);a=l*dry+wl*wet+room[0]*this.room*1.4;b=r*dry+wr*wet+room[1]*this.room*1.4;}
  this.out[0]=guard(a*p.level);this.out[1]=guard(b*p.level);this.index=(this.index+1)%this.capacity;this.phase+=2*Math.PI/this.sr;return this.out;
 }
}
