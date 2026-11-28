// Original material synthesis. Shared verbatim by the live worklet and offline renderer.
export const PARTS=['rubber','motor','actuator','switch'];
export const DEFAULT={master:.62,echo:0,echoTime:.13,slice:.028,rollHz:12,root:36,scale:'minor',distance:.33,strength:.85,mode:'tap',pitched:false,density:.65,drift:.6,pause:.4,
 rubber:{level:.65,hard:.78,decay:.16,colour:.7,bend:2},motor:{level:.52,hard:.78,decay:.095,colour:.68,bend:0},actuator:{level:.88,hard:.68,decay:.24,colour:.5,bend:0},switch:{level:.6,hard:.85,decay:.09,colour:.7,bend:0}};
export const PRESETS={
 'Current / chatter':{rubber:{level:.6,hard:.85,decay:.13,colour:.8,bend:2},motor:{level:.57,hard:.72,decay:.08,colour:.85,bend:0},actuator:{level:.8,hard:.65,decay:.19,colour:.55,bend:0},switch:{level:.64,hard:.9,decay:.06,colour:.8,bend:0}},
 'Heavy mechanism':{rubber:{level:.5,hard:.95,decay:.19,colour:.62,bend:0},motor:{level:.35,hard:.8,decay:.11,colour:.2,bend:0},actuator:{level:1,hard:.9,decay:.42,colour:.7,bend:0},switch:{level:.55,hard:.72,decay:.07,colour:.54,bend:0}},
 'Dry contacts':{rubber:{level:.6,hard:1,decay:.065,colour:.98,bend:0},motor:{level:.48,hard:1,decay:.045,colour:.9,bend:0},actuator:{level:.74,hard:.8,decay:.13,colour:.75,bend:0},switch:{level:.82,hard:1,decay:.04,colour:.95,bend:0}}
};
export const SCALES={minor:[0,2,3,5,7,8,10],dorian:[0,2,3,5,7,9,10],pentatonic:[0,3,5,7,10],major:[0,2,4,5,7,9,11]};
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function clone(x){return JSON.parse(JSON.stringify(x));}
export function noteAt(p,degree=null){if(!p.pitched)return 36+(degree===null?clamp(p.distance,0,1):clamp(degree/7,0,1))*18;const s=SCALES[p.scale]||SCALES.minor;const d=degree===null?Math.round(clamp(p.distance,0,1)*s.length*2):degree;return p.root+12*Math.floor(d/s.length)+s[((d%s.length)+s.length)%s.length];}
export function merge(base,patch){const r=clone(base);for(const [k,v] of Object.entries(patch)){if(v&&typeof v==='object')r[k]={...r[k],...v};else r[k]=v;}return r;}
const hz=n=>440*2**((n-69)/12),TAU=Math.PI*2;
function soft(x){return x/(1+Math.abs(x)*.35);}
class Voice{
 constructor(part,note,velocity,held,p,sr,id,mechanical=true,variant=0,duration=null){
 this.part=part;this.note=note;this.v=velocity;this.held=held;this.p={...p};this.sr=sr;this.id=id;this.i=0;this.release=-1;this.releaseN=Math.floor(.012*sr);this.dead=false;this.seed=12471+Math.round(note)*101+PARTS.indexOf(part)*781+variant*2137;this.ph=0;this.mod=0;this.lp=0;this.lp2=0;this.prev=0;this.variant=variant;
 this.duration=duration===null?p.decay:clamp(duration*(.45+p.decay*5),.008,1.5);this.pan=part==='motor'?-.12:part==='switch'?.12:0;
 const size=clamp((note-36)/18,0,1);
 this.freq=mechanical?(part==='actuator'?42+size*56:part==='motor'?850+size*4400:part==='rubber'?68+size*170:1100+size*2500):hz(note+(part==='actuator'?-12:part==='motor'?24:0));
 this.dc=0;this.last=0;
 }
 noise(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/2147483648-1;}
 off(fast=false){if(this.release<0){this.release=this.i;this.releaseN=Math.floor((fast?.003:.012)*this.sr);}}
 next(){const p=this.p,t=this.i/this.sr,hold=this.held&&this.release<0;let x=0;
 const attack=Math.min(1,t/(.0004+.002*(1-p.hard))),duration=this.duration,closing=hold?1:clamp((duration-t)/.008,0,1);
 if(!hold&&t>=duration)this.off();
 const n=this.noise();this.lp+=.035*(n-this.lp);this.lp2+=.008*(this.lp-this.lp2);
 if(this.part==='rubber'){
 const bend=p.bend*Math.exp(-t/.018);this.ph+=TAU*this.freq*2**(bend/12)/this.sr;this.mod+=TAU*this.freq*(1.37+3.7*p.colour)/this.sr;
 const friction=Math.sin(this.mod+2.5*p.colour*Math.sin(this.ph*.31));
 const index=(2+p.colour*10)*(.35+.65*Math.exp(-t/(.012+duration*.4)));
 const pressure=hold?.8:Math.exp(-t/(duration*.65));
 x=(Math.tanh((Math.sin(this.ph+index*friction)+.27*Math.sin(this.ph))*(1+p.hard*4))*.62+(n-this.lp)*.08*p.hard)*pressure;
 }else if(this.part==='motor'){
 // Two interacting pulse trains with a moving duty cycle, finite window and short stalls.
 const travel=1+.12*Math.sin(t*TAU*(5+p.colour*27)+this.variant)*p.colour;
 const rate=this.freq*(.58+.92*p.colour)*travel;
 this.ph=(this.ph+rate/this.sr)%1;this.mod=(this.mod+(45+p.hard*125)/this.sr)%1;
 const width=.1+.28*(.5+.5*Math.sin(t*(24+p.colour*70)));
 const pulse=(this.ph<width?1:-1),commutator=this.mod<(.58+.3*(1-p.colour))?1:.12;
 // Band-limit the switching edge; colour opens the audible mechanism.
 this.prev+=(.1+.54*p.hard)*(pulse-this.prev);
 const grit=(n-this.lp)*p.hard*.2;
 x=(this.prev*commutator*.37+grit)*(.75+.25*Math.sin(t*TAU*13));
 }else if(this.part==='actuator'){
 // A steady low motor body with uneven drive pressure, not a descending drum pitch.
 this.ph+=TAU*this.freq/this.sr;this.mod+=TAU*(18+p.colour*48)/this.sr;
 const chug=.5+.5*Math.tanh(Math.sin(this.mod+Math.sin(this.mod*.37)*.5)*(2+p.colour*7));
 const body=Math.sin(this.ph)+.33*p.hard*Math.sin(this.ph*2.01)+.15*p.hard*Math.sin(this.ph*3);
 x=Math.tanh(body*(1+p.hard*1.8))*(.38+.62*chug)*.8+this.lp2*p.hard*.4;
 x*=hold?.83:Math.exp(-t/(duration*.9));
 }else{
 const hp=n-this.lp,cycle=t%( .008+.024*(1-p.colour)),click=Math.exp(-cycle/(.0005+.002*(1-p.hard)));
 this.ph+=TAU*this.freq*(.9+p.colour*.6)/this.sr;
 const broken=(Math.sin(t*(35+p.colour*160)*TAU)>-.2)?1:.05;
 x=hp*(.16+.6*click)*broken+Math.sin(this.ph)*.07*(.5+.5*click);
 x*=hold?.65:Math.exp(-t/(duration*.46));
 }
 let rel=1;if(this.release>=0){rel=clamp(1-(this.i-this.release)/this.releaseN,0,1);if(rel===0)this.dead=true;}
 this.i++;return x*attack*closing*rel*this.v*(this.part==='actuator'?.46:this.part==='switch'?1.25:this.part==='motor'?.65:.43);
 }
}
export class Engine{
 constructor(sr=48000,params=DEFAULT){this.sr=sr;this.p=merge(DEFAULT,params);this.frame=0;this.voices=[];this.queue=[];this.events=[];this.history=new Float32Array(sr*2);this.hpos=0;this.hcount=0;this.fx=null;this.cut=false;this.gateGain=1;this.fxMix=0;this.echoL=new Float32Array(sr*2);this.echoR=new Float32Array(sr*2);this.epos=0;this.last=null;this.roll=null;this.serial=0;this.peak=0;this.active=0;this.dcL=0;this.dcR=0;this.lastL=0;this.lastR=0;}
 send(c){if(c.type==='stop')this.queue=[];const command=clone(c);command.frame=Math.max(this.frame,Math.round(c.frame??this.frame));this.queue.push(command);this.queue.sort((a,b)=>a.frame-b.frame);}
 emit(type,extra={}){this.events.push({type,frame:this.frame,time:this.frame/this.sr,...extra});}
 capture(seconds){const n=Math.min(this.hcount,Math.max(64,Math.floor(seconds*this.sr))),b=new Float32Array(n||64);for(let i=0;i<n;i++)b[i]=this.history[(this.hpos-n+i+this.history.length)%this.history.length];return b;}
 apply(c){
 if(c.type==='params'){this.p=merge(this.p,c.value);return;}
 if(c.type==='on'){
 if(!PARTS.includes(c.part))return;const note=c.note??noteAt(this.p),velocity=clamp(c.velocity??this.p.strength,0,1),id=c.id??'v'+(++this.serial);
 if(this.voices.length>=28) this.voices.find(v=>v.release<0)?.off(true);
 if(this.voices.length>=36)this.voices.shift();
 this.voices.push(new Voice(c.part,note,velocity,!!c.held,this.p[c.part],this.sr,id,!this.p.pitched,c.variant||0,c.duration??null));this.last={part:c.part,note,velocity};
 this.emit('strike',{id,part:c.part,note,velocity,held:!!c.held,duration:c.duration??this.p[c.part].decay,cause:c.cause||'manual'});return;
 }
 if(c.type==='off'){for(const v of this.voices)if(c.id===undefined||v.id===c.id){v.off();this.emit('release',{id:v.id,part:v.part,held:v.held});}return;}
 if(c.type==='gesture'){
 if(c.action==='cut'){this.cut=c.down;this.emit(c.down?'dark':'restore',{part:'all'});return;}
 if(c.action==='roll'){
 if(c.down&&this.last){this.roll={...this.last,next:this.frame};this.emit('roll-start',this.last);}else{this.roll=null;this.emit('roll-end');}return;
 }
 if(c.down){const seconds=c.action==='reverse'?Math.max(.12,this.p.slice*4):this.p.slice;this.fx={type:c.action,b:this.capture(seconds),pos:0,ending:false,cycle:0};this.emit('gesture',{action:c.action,slice:seconds});}
 else if(this.fx&&this.fx.type===c.action)this.fx.ending=true;
 return;
 }
 if(c.type==='stop'){
 this.voices=[];this.roll=null;this.fx=null;this.cut=false;this.gateGain=1;this.fxMix=0;this.history.fill(0);this.hcount=0;this.echoL.fill(0);this.echoR.fill(0);this.last=null;this.emit('stop');
 }
 }
 tick(){
 while(this.queue.length&&this.queue[0].frame<=this.frame)this.apply(this.queue.shift());
 if(this.roll&&this.frame>=this.roll.next){this.apply({type:'on',...this.roll,id:'roll'+(++this.serial),cause:'held-roll'});this.roll.next=this.frame+Math.max(128,Math.round(this.sr/this.p.rollHz));}
 let l=0,r=0;for(const v of this.voices){const x=v.next()*this.p[v.part].level;l+=x*Math.sqrt((1-v.pan)*.5);r+=x*Math.sqrt((1+v.pan)*.5);}
 if(this.frame%128===0)this.voices=this.voices.filter(v=>!v.dead);
 const dry=(l+r)*.7071;this.history[this.hpos]=dry;this.hpos=(this.hpos+1)%this.history.length;this.hcount=Math.min(this.history.length,this.hcount+1);
 let fx=0,target=0;if(this.fx){const f=this.fx,n=f.b.length;target=f.ending?0:1;const edge=Math.min(Math.round(this.sr*.003),Math.floor(n/4));
 if(f.type==='reverse'){const pos=Math.min(n-1,f.pos);fx=f.b[n-1-pos]*Math.min(1,pos/edge,(n-pos-1)/edge);f.pos++;if(f.pos>=n)f.ending=true;}
 else {const pos=f.pos%n;fx=f.b[pos]*Math.min(1,pos/edge,(n-pos-1)/edge);if(pos===0)this.emit('repeat',{part:this.last?.part||'all',duration:n/this.sr});f.pos++;}
 }
 this.fxMix+=(target-this.fxMix)*.012;if(this.fx?.ending&&this.fxMix<.0005){this.fx=null;this.fxMix=0;}
 l=l*(1-this.fxMix)+fx*.7071*this.fxMix;r=r*(1-this.fxMix)+fx*.7071*this.fxMix;
 const delay=clamp(Math.round(this.p.echoTime*this.sr),1,this.echoL.length-1),idx=(this.epos-delay+this.echoL.length)%this.echoL.length;
 const el=this.echoL[idx],er=this.echoR[idx];this.echoL[this.epos]=l+er*.29;this.echoR[this.epos]=r+el*.29;this.epos=(this.epos+1)%this.echoL.length;
 l+=el*this.p.echo;r+=er*this.p.echo;
 this.gateGain+=((this.cut?0:1)-this.gateGain)*.045;l*=this.gateGain;r*=this.gateGain;
 // DC removal and bounded master saturation protect summed manual hits.
 const dl=l-this.lastL+Math.exp(-TAU*16/this.sr)*this.dcL,dr=r-this.lastR+Math.exp(-TAU*16/this.sr)*this.dcR;this.lastL=l;this.lastR=r;this.dcL=dl;this.dcR=dr;
 l=.89*Math.tanh(dl*this.p.master*1.7);r=.89*Math.tanh(dr*this.p.master*1.7);this.peak=Math.max(this.peak,Math.abs(l),Math.abs(r));this.active=this.voices.length;this.frame++;return [l,r];
 }
}
export function render(commands,duration=12,params=DEFAULT,sr=44100){const e=new Engine(sr,params),queue=commands.map(c=>({...c,frame:Math.round((c.time||0)*sr)})).sort((a,b)=>a.frame-b.frame);let j=0;const l=new Float32Array(Math.ceil(duration*sr)),r=new Float32Array(l.length);for(let i=0;i<l.length;i++){while(j<queue.length&&queue[j].frame<=i)e.send(queue[j++]);const v=e.tick();l[i]=v[0];r[i]=v[1];}return {channels:[l,r],events:e.events,sampleRate:sr,peak:e.peak};}
export function machinePacket(params=DEFAULT,index=0,kind='mixed'){
 const events=[],groups=[['motor','switch','motor','rubber'],['actuator','rubber','switch'],['switch','motor','actuator','switch','motor'],['rubber','actuator','motor']];
 const roles=kind==='low'?['actuator','switch','rubber']:kind==='contacts'?['switch','motor','switch']:groups[index%groups.length];
 let time=0;const count=2+Math.round(params.density*5);
 for(let g=0;g<count;g++){
  const part=roles[(g+index)%roles.length],ticks=3+((index*3+g*5)%6),base=.11-params.density*.045;
  for(let k=0;k<ticks;k++){
   const gap=base*(1+params.drift*(.32*Math.sin(k*1.7+g*2.3+index)-.35*k/ticks));
   events.push({time,type:'on',part,note:noteAt(params),velocity:clamp(params.strength*(.65+.35*Math.sin(k*2.1+g)**2),.1,1),duration:gap*(part==='actuator'?1.35:.55),variant:g+k,cause:'mechanism-gesture'});
   if(part!=='actuator'&&g%3===1&&k===0)events.push({time,type:'on',part:'actuator',note:params.pitched?noteAt(params,0):40,velocity:.62,duration:gap*2.4,cause:'mechanism-body'});
   time+=gap;
  }
  time+=.04+params.pause*(.16+((g+index)%3)*.18);
 }
 return {events,duration:time+.12};
}
export function example(params=DEFAULT){let out=[],t=0;for(let i=0;i<4;i++){const pack=machinePacket(params,i);out.push(...pack.events.map(e=>({...e,time:e.time+t})));t+=pack.duration;}return out;}
