import {textureSettings} from './texture-settings.js';
import {ExperimentalSpaceEffects,SPACE_EFFECTS} from './experimental-space-effects.js';
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const safe=x=>Number.isFinite(x)?x:0;
const SIDES=[1,1,-1,-1,1,-1,-1,1];
const guard=x=>Math.abs(x)<=.85?x:Math.sign(x)*(.85+.14*Math.tanh((Math.abs(x)-.85)/.14));
// Stereo feedback-delay network. The orthogonal feedback mix keeps long tails
// stable; asymmetric times and input diffusion avoid a mono echo masquerading as space.
class Space {
 constructor(sr){this.sr=sr;this.times=[.0297,.0371,.0411,.0437,.0531,.0617,.0719,.0793];this.lines=this.times.map(t=>new Float32Array(Math.ceil(sr*(t+.004))));this.pos=new Uint32Array(8);this.low=new Float64Array(8);this.tap=new Float64Array(8);this.ap=[.0047,.0083,.0127,.0173].map(t=>new Float32Array(Math.ceil(t*sr)));this.api=new Uint32Array(4);this.out=new Float64Array(2);this.phase=0;this.set({size:.5,reverb:3,width:1});}
 set(p){this.p=p;const scale=[.16,.32,.65,1][p.reverb];this.decay=.25+(1+29*p.size*p.size)*scale;this.fb=this.times.map(t=>Math.min(.9985,10**(-3*t/this.decay)));this.damp=1-Math.exp(-2*Math.PI*([8500,2000,5700,3900][p.reverb])/this.sr);}
 clear(){for(const a of [...this.lines,...this.ap])a.fill(0);this.low.fill(0);this.pos.fill(0);this.api.fill(0);}
 process(l,r){let x=(l+r)*.35;for(let k=0;k<4;k++){const a=this.ap[k],i=this.api[k],v=a[i],y=v-.63*x;a[i]=x+.63*y;x=y;this.api[k]=(i+1)%a.length;}
  let sum=0,ol=0,orr=0;for(let k=0;k<8;k++){const a=this.lines[k],i=this.pos[k];const d=this.times[k]*this.sr+Math.sin(this.phase+k*1.7)*this.sr*.0008;let read=(i-d+a.length*2)%a.length,j=Math.floor(read),f=read-j,v=a[j]*(1-f)+a[(j+1)%a.length]*f;this.low[k]+=this.damp*(v-this.low[k]);this.tap[k]=this.low[k];sum+=this.tap[k];ol+=this.tap[k]*(k%2?-.35:.35);orr+=this.tap[k]*(SIDES[k]*.35);}
  for(let k=0;k<8;k++){const a=this.lines[k],i=this.pos[k];a[i]=(sum*.25-this.tap[k])*this.fb[k]+x*.32+(k%2?l:r)*.13;this.pos[k]=(i+1)%a.length;}
  this.phase+=.43/this.sr;const mid=(ol+orr)*.5,side=(ol-orr)*.5*this.p.width;this.out[0]=mid+side;this.out[1]=mid-side;return this.out;
 }
}
export class TextureDSP {
 constructor(sr){this.sr=sr;this.capacity=Math.ceil(sr*10);this.buffers=[new Float32Array(this.capacity),new Float32Array(this.capacity)];this.space=new Space(sr);this.out=new Float64Array(2);this.stats={grains:0,onsets:0,maxGrains:0};this.set({});this.reset();}
 set(values={},bpm=120){const p=textureSettings({...this.p,...values});if(this.p?.enabled&&!p.enabled)this.reset();if(this.p&&p.mode!==this.p.mode){if(SPACE_EFFECTS.has(p.mode)||SPACE_EFFECTS.has(this.p.mode))this.reset();else{this.grains=[];this.next=0;this.cycle=0;}}if(this.p?.hold&&!p.hold)this.held=null;this.p=p;this.bpm=clamp(bpm,20,240);this.space.set(p.mode==='room_swell'?{...p,reverb:p.variation}:p);if(SPACE_EFFECTS.has(p.mode)){this.experimental??=new ExperimentalSpaceEffects(this.sr,this.space);this.experimental.set(p,this.bpm);}this.filterA=1-Math.exp(-2*Math.PI*(60*300**p.filter)/this.sr);}
 reset(){this.cursor=0;this.clock=0;this.lastSound=-1e12;this.lastInputCursor=0;this.next=0;this.cycle=0;this.grains=[];this.onsets=[];this.fast=this.slow=0;this.lastOnset=-1e12;this.low=[0,0];this.band=[0,0];this.ic1=[0,0];this.ic2=[0,0];this.held=null;this.seed=21419;this.mix=this.p?.mix??.5;this.room=this.p?.space??.5;this.space.clear();this.experimental?.reset();}
 random(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/4294967296;}
 read(channel,at){if(at<Math.max(0,this.cursor-this.capacity+2)||at>=this.cursor-1)return 0;const j=Math.floor(at),f=at-j,a=this.buffers[channel];return a[j%this.capacity]*(1-f)+a[(j+1)%this.capacity]*f;}
 grain(start,length,rate=1,pan=0,gain=1,glide=0,crush=0){if(this.grains.length>=32)return;length=Math.max(24,Math.round(length));const travel=length*Math.max(Math.abs(rate),Math.abs(rate+glide));start=clamp(start,Math.max(0,this.cursor-this.capacity+travel+2),Math.max(0,this.cursor-travel-2));const reverse=this.p.reverse;this.grains.push({at:start+(reverse?travel:0),length,age:0,rate:reverse?-rate:rate,glide:reverse?-glide:glide,pan,gain,crush});this.stats.grains++;this.stats.maxGrains=Math.max(this.stats.maxGrains,this.grains.length);}
 schedule(){const p=this.p,act=p.activity,v=p.variation,beat=this.sr*60/this.bpm,step=beat*p.division,age=(this.clock-this.lastSound)/this.sr,tail=.25+7.75*p.repeats*p.repeats;if(age>tail&&!this.held)return;
  const strength=this.held?1:Math.exp(-Math.max(0,age-.06)*3/tail),now=Math.min(this.cursor,this.lastInputCursor),available=this.onsets.filter(x=>x<now-this.sr*.06&&x>now-this.capacity+this.sr);const recent=available.at(-1)??Math.max(0,now-this.sr*.25),n=this.cycle++,pan=(this.random()*2-1)*p.width;
  let duration=this.sr*(.07+.34*p.shape),interval=step,rate=1,start=recent,gain=strength,glide=0,crush=0;
  if(p.mode==='haze'){duration=this.sr*(v===0?.09+.16*p.shape:.16+.48*p.shape);interval=duration/(3+act*10);rate=v===2&&n%3===0?2:v===3&&n%3===0?.5:1;start=now-this.sr*(.1+this.random()*(.1+act*1.8));gain*=.75;}
  else if(p.mode==='tunnel'){duration=this.sr*(.16+.48*p.shape)*(v===0||v===3?1+act*.65*Math.sin((v===3?this.clock-this.lastOnset:this.clock)/this.sr*2.5):1);interval=duration*.46;rate=v===1?.5:1;start=this.held?.start??recent;gain*=.9;}
  else if(p.mode==='strum'){interval=step/(1+Math.floor(act*5));duration=v===1?interval*3.5:Math.min(this.sr*.32,interval*1.6);start=v>=2?available[(available.length-1-(n%Math.max(1,available.length))+available.length)%Math.max(1,available.length)]??recent:recent;rate=v===3&&n%3===0?2:v===1?1+.005*Math.sin(n):1;gain*=v===1?.55:.85;}
  else if(p.mode==='mosaic'){duration=this.sr*(.12+.55*p.shape);interval=duration/(1.5+act*4);rate=[[1,2],[1,.5],[2],[.5,1,2,4]][v][n%[2,2,1,4][v]];start=now-this.sr*(.1+this.random()*.9);gain*=.8;}
  else if(p.mode==='glide'){duration=this.sr*(.18+.55*p.shape);interval=duration/(2+act*3);const pair=v===0?[.5,1]:v===1?[2,.5]:v===2?[1,2]:n%2?[2,.5]:[.5,2];rate=pair[0];glide=(pair[1]-rate)*(.25+.75*act);start=now-this.sr*(.15+this.random()*.8);gain*=.75;}
  else if(p.mode==='seq'){interval=step/(1+Math.floor(act*2));start=available[Math.floor(this.random()*available.length)]??recent;duration=interval*(v===2?2:.9);rate=v===1&&n%2?.5:v===3&&act>.7&&n%3===0?.5:1;crush=v===3?act*.7:0;gain*=.8;}
  else if(p.mode==='blocks'||p.mode==='interrupt'){interval=step/(1+Math.floor(act*3));const burst=p.mode==='blocks'?(this.clock-this.lastOnset<this.sr*(.2+p.repeats*1.6)):n%8<2+Math.round(p.repeats*5);if(!burst){this.next=this.clock+interval;return;}start=available[Math.floor(this.random()*available.length)]??recent;duration=interval*(v===2?1.8:.75);rate=v===1||v===3?[.5,1,2][n%3]:1;crush=v===3?.7:0;gain*=.85;}
  else if(p.mode==='arp'){interval=step/(1+Math.floor(act*3));const count=Math.max(1,Math.min(available.length,2+Math.floor(act*6)));start=available[available.length-count+n%count]??recent;duration=interval*.95;rate=v===1?[1,2,.5,1][n%4]:1;crush=v===3?.6:0;gain*=.8;}
  else if(p.mode==='pattern'||p.mode==='warp'){const patterns=[[1,1,1,1],[.75,.75,1.5,1],[.5,1,1.5,1],[.25,.5,.75,2.5]];interval=step*patterns[v][n%4];duration=Math.max(step*.9,this.sr*.18);start=now-step*(1+Math.floor(act*5));rate=p.mode==='warp'&&v===2?[1,2,.5,1][n%4]:1;gain*=.8;if(p.mode==='warp'&&v===3){this.grain(start,duration*1.5,2,-pan,gain*.6);duration*=1.5;gain*=.7;}}
  else return;
  this.grain(start,duration,rate,pan,gain,glide,crush);this.next=this.clock+Math.max(this.sr*.012,interval);
 }
 process(l,r){l=safe(l);r=safe(r);const p=this.p;if(!p.enabled){this.out[0]=l;this.out[1]=r;return this.out;}
  if(SPACE_EFFECTS.has(p.mode))return this.experimental.process(l,r);
  const magnitude=Math.max(Math.abs(l),Math.abs(r));this.fast+=(magnitude-this.fast)*.035;this.slow+=(magnitude-this.slow)*.0005;
  if(magnitude>1e-4){this.lastSound=this.clock;this.lastInputCursor=this.cursor;}
  if(!this.held&&this.fast>Math.max(.003,this.slow*1.8)&&this.clock-this.lastOnset>this.sr*.065){this.onsets.push(this.cursor);if(this.onsets.length>12)this.onsets.shift();this.lastOnset=this.clock;this.stats.onsets++;if(p.mode==='blocks')this.next=this.clock+this.sr*.07;}
  if(p.hold&&!this.held&&this.cursor>this.sr*.15)this.held={start:this.onsets.at(-1)??this.cursor-this.sr*.3};
  if(!this.held){this.buffers[0][this.cursor%this.capacity]=l;this.buffers[1][this.cursor%this.capacity]=r;this.cursor++;}
  if(p.mode!=='off'&&this.clock>=this.next)this.schedule();
  const vibrato=2**(2*p.modulation*Math.sin(this.clock/this.sr*(.2+9.8*p.modRate))/12);let wl=0,wr=0,weight=0;for(let i=this.grains.length-1;i>=0;i--){const g=this.grains[i],t=g.age/g.length;if(t>=1){this.grains.splice(i,1);continue;}const edge=p.mode==='haze'||p.mode==='tunnel'||p.mode==='glide'?Math.sin(Math.PI*t)**2:Math.min(1,g.age/(this.sr*.004),(g.length-g.age)/(this.sr*(.015+.06*p.shape)));const envelope=edge*g.gain;let a=this.read(0,g.at),b=this.read(1,g.at);if(g.crush){const q=2**(12-8*g.crush);a=Math.round(a*q)/q;b=Math.round(b*q)/q;}wl+=a*envelope*Math.sqrt(1-clamp(g.pan,-1,1)*.8);wr+=b*envelope*Math.sqrt(1+clamp(g.pan,-1,1)*.8);weight+=edge;g.at+=(g.rate+g.glide*t)*vibrato;g.age++;}
  const norm=Math.max(1,Math.sqrt(weight));wl/=norm;wr/=norm;
  // Wet tone only: dry attacks remain intact at partial mix.
  if(this.clock%64===0||!this.coeff){
   let hz=60*300**p.filter;const phase=.5+.5*Math.sin(this.clock/this.sr*(.6+2*p.activity));
   if(p.mode==='tunnel'&&p.variation===1||p.mode==='seq'&&p.variation===0)hz*=.06+.94*phase;
   if(p.mode==='warp')hz*=.025+.975*clamp(this.fast*8+.15*phase);
   if(p.mode==='arp'&&p.variation===2)hz*=.06+.94*((this.cycle%5)/4);
   if(p.mode==='seq'&&p.variation===2)hz*=.12+.6*phase;
   if((p.mode==='blocks'||p.mode==='interrupt')&&p.variation===2)hz*=.08+.3*phase;
   if(p.mode==='tunnel'&&p.variation===2)hz=180+1600*phase;
   const g=Math.tan(Math.PI*Math.min(this.sr*.45,hz)/this.sr),k=2-1.85*p.resonance,a=1/(1+g*(g+k));this.coeff=[a,g*a,g*g*a];
  }
  const [a1,a2,a3]=this.coeff;for(let c=0;c<2;c++){const x=c?wr:wl,v3=x-this.ic2[c],v1=a1*this.ic1[c]+a2*v3,v2=this.ic2[c]+a2*this.ic1[c]+a3*v3;this.ic1[c]=2*v1-this.ic1[c];this.ic2[c]=2*v2-this.ic2[c];const y=(p.mode==='tunnel'&&p.variation===2||p.mode==='warp'&&p.variation===1)?v1*1.4:v2;if(c)wr=y;else wl=y;}
  this.mix+=(p.mix-this.mix)*.002;this.room+=(p.space-this.room)*.002;const mix=p.mode==='off'?0:this.mix;let dry=1-mix;if(p.mode==='interrupt'&&!this.grains.length)dry=1;
  const a=l*dry+wl*mix,b=r*dry+wr*mix,rev=this.space.process(a,b),room=this.room;
  const wetGain=Math.sin(room*Math.PI/2)*1.7,dryGain=Math.cos(room*Math.PI/2);
  this.out[0]=guard((a*dryGain+rev[0]*wetGain)*p.level);this.out[1]=guard((b*dryGain+rev[1]*wetGain)*p.level);this.clock++;return this.out;
 }
}
