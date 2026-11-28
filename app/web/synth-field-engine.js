import {shakeSynth,synthShakePitch,synthShakeEnvelope} from './synth-harmonic-shake.js';
// A continuous bed and one performed foreground gesture. Its dub/lead colours
// crossfade across distance, with separate levels and bounded echo memories.
import {resonantTone,resonantEnvelope} from './synth-resonant-voice.js';
import {spotifyActionTone,spotifyActionEnvelope} from './spotify-action-voice.js';
const TAU=2*Math.PI,clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const hz=n=>440*2**((n-69)/12);
const blep=(p,d)=>p<d?((p/=d),p+p-p*p-1):p>1-d?((p=(p-1)/d),p*p+p+p+1):0;
const saw=(p,d)=>2*p-1-blep(p,d);
const pulse=(p,d,w)=>((p<w?1:-1)+blep(p,d)-blep((p-w+1)%1,d));
const valid=notes=>[...new Set((notes||[]).filter(n=>Number.isInteger(n)&&n>=24&&n<=100))].slice(0,5);
// Relative to the editable resting brightness, not volume or distance.
export const FIELD_BRIGHTNESS_BUILD=Object.freeze({amount:.2,seconds:3,pause:.3});
export class SynthFieldEngine {
 constructor(rate=48000){
  this.rate=rate;this.dcCoef=1-Math.exp(-TAU*20/rate);this.energyCoef=1-Math.exp(-1/(.055*rate));this.delayL=new Float32Array(Math.ceil(rate*7));this.delayR=new Float32Array(this.delayL.length);
  this.dubDelayL=new Float32Array(this.delayL.length);this.dubDelayR=new Float32Array(this.delayL.length);
  this.params={detailAmount:0,detailPosition:0,brightness:.52,friction:.35,body:.6,attack:.008,decay:.9,bed_level:.28,burst_level:1,bed_swell:.7,ducking:.7,echo:.24,feedback:.35,width:.8,bpm:125,morph:.5};this.reset();
 }
 reset(){this.manualBedGain=0;this.manualBedTarget=0;this.breathPhase=0;this.bedBrightness=.3;this.activityQueue=[];this.callFilter=0;this.frames=0;this.detailAmount=this.detailPosition=0;this.bed=[];this.foreground=[];this.bedKey='';this.foregroundKey='';this.group=0;this.index=0;this.delayL.fill(0);this.delayR.fill(0);this.dubDelayL.fill(0);this.dubDelayR.fill(0);this.echoL=this.echoR=this.dcL=this.dcR=this.dubEchoL=this.dubEchoR=this.dubDcL=this.dubDcR=0;this.burstUntil=-1;this.lease=0;this.gate=false;this.hitCount=0;this.onsetCount=0;this.articulationCount=0;this.duck=0;this.buildStart=null;this.lastBuildBurst=-Infinity;this.buildProgress=0;this.brightnessLift=0;this.currentBrightness=this.params.brightness;}
 voice(note,j,n){return {note,count:n,d:hz(note)/this.rate,p:.13*j,q:.23+.11*j,env:0,off:false,ic1:0,ic2:0,dc:0,g:0,a1:1,a2:0,a3:0,pan:n>1?(j/(n-1)*2-1):0};}
 bedNotes(notes,upper=[]){
  const core=valid(notes),anchor=Math.min(...core),weights=new Map(core.map(n=>[n,this.bedCoreWeight??1]));
  for(const note of valid(upper).slice(0,2))if(!weights.has(note))weights.set(note,this.bedUpperWeight??.2);
  notes=[...weights.keys()];const key=notes.map(n=>`${n}:${weights.get(n)}`).join(',');if(key===this.bedKey)return;this.bedKey=key;
  // Travel does not revoice/re-filter an old attack. Incompatible old notes
  // retire gently; common chord tones and the existing memory can ring on.
  const pcs=new Set(core.map(n=>n%12));
  for(const v of this.foreground)if(!v.activityMode&&!v.ringtone&&!pcs.has(v.note%12)&&!v.off){v.off=true;v.releaseCap=.22;}
  for(const v of this.bed)if(!notes.includes(v.note))v.off=true;
  for(const [j,note] of notes.entries()){
   const held=this.bed.find(v=>v.note===note&&!v.off);
   const detailRole=note===anchor?'root':core.includes(note)?'body':'air';
   if(held){held.weight=weights.get(note);held.detailRole=detailRole;}
   else this.bed.push({...this.voice(note,j,notes.length),weight:weights.get(note),detailRole});
  }
  if(this.bed.length>16){
   const held=this.bed.filter(v=>!v.off),tails=this.bed.filter(v=>v.off).sort((a,b)=>b.env-a.env);
   this.bed=[...held,...tails].slice(0,16);
  }
 }
 burst(d,onset){
  const structured=Array.isArray(d.dubNotes)&&Array.isArray(d.synthNotes),legacy=valid(d.burstNotes);
  const blend=clamp(d.burstBlend??(legacy.length>1?0:1)),strength=clamp(d.strength??.5),p=this.params;
  const parts=structured?[{notes:valid(d.dubNotes),dub:true,mix:Math.cos(blend*Math.PI/2)},{notes:valid(d.synthNotes),dub:false,mix:Math.sin(blend*Math.PI/2)}]:[{notes:legacy,dub:legacy.length>1,mix:1}];
  const key=parts.map(c=>`${c.dub}:${c.notes}`).join('|'),hold=clamp(d.holdMs??180,60,400)*this.rate/1000;
  if(!parts.some(c=>c.notes.length))return;
  if(!d.ringtone){
   if(this.buildStart===null||this.frames-this.lastBuildBurst>=FIELD_BRIGHTNESS_BUILD.pause*this.rate)this.buildStart=this.frames;
   this.lastBuildBurst=this.frames;
  }
  const fresh=onset||key!==this.foregroundKey||!this.foreground.some(v=>v.group===this.group&&!v.off&&!v.dead);
  if(fresh){
   if(!d.activityMode)for(const v of this.foreground)if(!v.off){v.off=true;v.releaseCap=.4;}
   if(d.resonant)for(const v of this.foreground)if(v.resonant&&v.layer===d.layer&&!v.off){v.off=true;v.releaseCap=.21;}
   this.group++;this.foregroundKey=key;
   const phrase=(d.episode??this.onsetCount)%8;
   for(const c of parts)if(c.mix>.00001)for(const [j,note] of c.notes.entries()){
    const length=d.packetMode?1:c.dub?1.15:[1,.75,1,1.4,.85,1,1.15,1.5][phrase];
    const gate=d.activityMode?clamp(d.activityDuration??.2,.06,1.4)*this.rate:d.packetMode?clamp(d.packetDuration??.14,.04,.6)*this.rate:Math.min(hold,(.065+.065*strength)*length*this.rate);
    this.foreground.push({...this.voice(note,j,c.notes.length),spotifyVoice:['browse','control'].includes(d.spotifyVoice)?d.spotifyVoice:null,dub:c.dub,resonant:!!d.resonant&&!c.dub,resonantSize:clamp(d.resonantSize??.5),activityMode:!!d.activityMode,brightnessLift:d.activityMode?clamp(d.activityBrightness??0):0,layer:d.layer,ringtone:!!d.ringtone,detailRoot:note===Math.min(...c.notes),mix:c.mix*(d.ringtone?clamp(d.ringtoneGain??.55):1),morph:c.dub?.1+.25*blend:.6+.4*blend,group:this.group,start:this.frames,
     holdUntil:this.frames+gate,packetRelease:d.activityMode?clamp(d.activityRelease??.7,.15,1.4):d.packetMode&&!d.packetForeground?clamp(d.packetRelease??p.decay,.12,3):null,energy:strength,energyTarget:strength,
     shape:1,shapeDecay:Math.exp(-1/((c.dub?.09:.06)*this.rate)),opening:1,openingDecay:Math.exp(-1/((c.dub?.08:.055)*this.rate)),
     edgeRise:0,edgeFall:1,edgeEnv:0,edgeRiseCoef:1-Math.exp(-1/(.004*this.rate)),edgeDecay:Math.exp(-1/((c.dub?.045:.035)*this.rate)),
     memoryHead:1,memoryDecay:Math.exp(-1/((c.dub?.1:.075)*this.rate))});
   }
  }else for(const v of this.foreground)if(v.group===this.group&&!v.off){
   v.holdUntil=this.frames+(d.packetMode?clamp(d.packetDuration??.14,.04,.6)*this.rate:Math.min(hold,(.065+.065*strength)*this.rate));
   v.energyTarget=strength;v.edgeFall=1;v.opening=1;v.shape=Math.max(v.shape,.4);
   // Each accepted group renews the same note's articulation, not a queued
   // scale run. Memory continues to favour the episode's opening so dense
   // updates remain readable in the dry voice instead of building a wash.
  }
  if(onset)this.onsetCount++;
  const limit=d.activityMode?48:12;
  if(this.foreground.length>limit){const held=this.foreground.filter(v=>!v.off),tails=this.foreground.filter(v=>v.off).sort((a,b)=>b.env-a.env);this.foreground=d.activityMode?[...held.slice(-limit),...tails].slice(0,limit):[...held,...tails].slice(0,limit);}
  // Activity attacks can enter between samples inside process(), after its
  // block-level release update. Initialise their envelope before rendering.
  for(const v of this.foreground)if(v.releaseCoef===undefined)v.releaseCoef=1-Math.exp(-6/(Math.min(v.releaseCap??Infinity,v.packetRelease??(.16+.18*p.decay))*this.rate));
  this.hitCount++;this.articulationCount++;
 }
 set(d){
  if(d.harmonicShake){shakeSynth(this,d.harmonicShake);return;}
  if(d.activityRelease){
   const {group,duration=.12}=d.activityRelease;
   this.activityQueue=this.activityQueue.filter(h=>group!==null&&h.layer!==group);
   for(const v of this.foreground)if(v.activityMode&&(group===null||v.layer===group)){v.off=true;v.releaseCap=duration;v.edgeFall=0;}
   return;
  }
  if(d.activityHit){
   const h=d.activityHit;if(!Number.isInteger(h.note)||h.note<24||h.note>100)return;
   if(this.activityQueue.length<96){this.activityQueue.push({...h,at:this.frames+Math.round(clamp(h.delay??0,0,.2)*this.rate)});this.activityQueue.sort((a,b)=>a.at-b.at);}
   return;
  }
  this.activityMode=!!d.activityMode;this.bedBreathing=!!d.bedBreathing;this.bedBreathSeconds=clamp(d.bedBreathSeconds??4,2,12);this.callFilterTarget=this.activityMode?clamp(d.callFilter??0):0;
  this.bedCoreWeight=clamp(d.bedCoreWeight??1,0,1.5);this.bedUpperWeight=clamp(d.bedUpperWeight??.2,0,1.5);
  if(d.reset)this.reset();
  this.manualBedTarget=clamp(Number.isFinite(d.manualBedAmount)?d.manualBedAmount:0);
  this.params.detailAmount=clamp(d.detailAmount??0);this.params.detailPosition=clamp(d.detailPosition??0,-1,1);
  for(const k of ['brightness','friction','body','bed_level','burst_level','dub_burst_level','ducking','echo','feedback','width','morph'])if(Number.isFinite(d[k]))this.params[k]=clamp(d[k]);
  for(const [k,a,b] of [['attack',.003,2],['decay',.2,4],['bed_swell',.02,3],['bpm',20,200]])if(Number.isFinite(d[k]))this.params[k]=clamp(d[k],a,b);
  this.packetMode=!!d.packetMode;this.packetForeground=!!d.packetForeground;this.gate=!!d.gate;this.lease=this.frames+clamp(d.leaseMs||250,30,1000)*this.rate/1000;
  if(this.packetForeground&&this.gate&&d.fieldActivity&&!d.ringing){
   if(this.buildStart===null||this.frames-this.lastBuildBurst>=FIELD_BRIGHTNESS_BUILD.pause*this.rate)this.buildStart=this.frames;
   this.lastBuildBurst=this.frames;
  }
  if(!d.ringing&&!this.activityMode)for(const v of this.foreground)if(v.ringtone&&!v.off){v.off=true;v.releaseCap=.06;v.edgeFall=0;v.edgeEnv=0;}
  if(this.gate&&Array.isArray(d.bedNotes))this.bedNotes(d.bedNotes,d.bedUpperNotes);
  if(this.gate&&d.trigger){this.burst(d,d.onset??this.frames>=this.burstUntil);this.burstUntil=this.frames+clamp(d.holdMs??180,60,400)*this.rate/1000;}
 }
 coefficients(v,cut,k){
  const g=Math.tan(Math.PI*Math.min(this.rate*.43,cut)/this.rate),a=1/(1+g*(g+k));
  v.a1=a;v.a2=g*a;v.a3=g*g*a;v.k=k;
 }
 tone(v,bed,activity){
  synthShakePitch(v,this.frames);
  const p=this.params,m=bed?p.morph:v.morph,d=v.d;
  v.p=(v.p+d)%1;v.q=(v.q+d*2**((1+7*p.body)/1200))%1;
  if(v.spotifyVoice)return spotifyActionTone(v,this.rate,this.frames);
  const sine=Math.sin(TAU*v.p),rich=(saw(v.p,d)+saw(v.q,d))*.5;
  let wave;
  if(bed)wave=sine*(1-p.body)+rich*p.body;
  else if(v.dub)wave=rich*(.25+.35*p.body)+sine*(.65-.25*p.body);
  else {const sharp=rich*(1-m)+(pulse(v.p,d,.48-.3*m)-(2*(.48-.3*m)-1))*m;wave=sharp*(.3+.7*p.body)+sine*(1-p.body)*.7;}
  if(this.frames%16===0){
   const opening=bed?0:v.opening;
   // A tonal consonant then a darker vowel. The close voice used to lose
   // its filter attack entirely at morph=1, leaving a nearly flat sustain.
   const rest=bed&&v.detailRole!=='air'&&this.activityMode&&this.bedBreathing?this.bedBrightness:this.currentBrightness;
   const brightness=clamp(rest+(bed?0:v.brightnessLift??0))*(1-(v.ringtone?0:.65*this.callFilter));
   const cut=bed?70*Math.pow(160,brightness):20*Math.pow(700,brightness)*(.95+.9*m)*(.35+1.35*v.energy+opening*(2.8+1.2*v.energy));
   this.coefficients(v,cut,bed?1.25:1.4-.95*m);
  }
  const drive=1+(bed||!v.dub?35:8)*p.friction*p.friction;
  wave=Math.tanh(wave*drive)/Math.tanh(drive);
  const v3=wave-v.ic2,v1=v.a1*v.ic1+v.a2*v3,v2=v.ic2+v.a2*v.ic1+v.a3*v3;
  v.ic1=2*v1-v.ic1;v.ic2=2*v2-v.ic2;
  v.dc+=(v2-v.dc)*this.dcCoef;
  return v.resonant?.12*(v2-v.dc)+resonantTone(v,this.rate,this.frames,this.callFilter):v2-v.dc;
 }
 process(left,right=left){
  const p=this.params,r=this.rate,len=this.delayL.length,beat=r*60/p.bpm;
  const dl=Math.min(len-1,Math.round(beat*.75)),dr=Math.min(len-1,Math.round(beat*1.25));
  const bedAttack=1-Math.exp(-6/(p.bed_swell*r)),bedRelease=1-Math.exp(-6/((.12+p.bed_swell*.5)*r));
  const attack=1-Math.exp(-3/(p.attack*r));
  const stopRelease=1-Math.exp(-6/(.12*r));
  const brightnessSlew=1-Math.exp(-1/(.015*r)),detailSlew=1-Math.exp(-1/(.035*r));
  for(const v of this.foreground)v.releaseCoef=1-Math.exp(-6/(Math.min(v.releaseCap??Infinity,v.packetRelease??(.16+.18*p.decay))*r));
  const norm=1/Math.sqrt(Math.max(1,this.bed.reduce((s,v)=>s+Math.max(v.env*v.env,v.off?0:v.weight*v.weight),0)));
  for(let i=0;i<left.length;i++,this.frames++){
   const alive=this.gate&&this.frames<this.lease,active=alive&&this.frames<this.burstUntil;
   this.manualBedGain+=((alive?this.manualBedTarget:0)-this.manualBedGain)*(1-Math.exp(-1/(.02*r)));
   this.callFilter+=((this.callFilterTarget||0)-this.callFilter)*brightnessSlew;
   while(this.activityQueue[0]?.at<=this.frames){
    const h=this.activityQueue.shift();if(!alive)continue;
    const duplicate=h.mergeWindow>0&&this.foreground.some(v=>v.activityMode&&!v.off&&v.note===h.note&&v.layer===h.layer&&this.frames-v.start<h.mergeWindow*r);
    if(duplicate)continue;
    this.burst({activityMode:true,layer:h.layer,ringtone:h.ringtone,ringtoneGain:1,
     dubNotes:[h.note],synthNotes:[h.note],burstBlend:h.burstBlend,strength:h.strength,
     activityDuration:h.duration,activityRelease:h.release,activityBrightness:h.brightnessLift,resonant:h.resonant,resonantSize:h.resonantSize,spotifyVoice:h.spotifyVoice},true);
    this.burstUntil=Math.max(this.burstUntil,this.frames+h.duration*r);
   }
   this.detailAmount+=((alive?p.detailAmount:0)-this.detailAmount)*detailSlew;
   this.detailPosition+=(p.detailPosition-this.detailPosition)*detailSlew;
   // Only received burst triggers keep this window open. Movement, packet
   // size, repeats in memory and repeated control messages earn no credit.
   const building=(!this.packetMode||this.packetForeground)&&alive&&this.buildStart!==null&&this.frames-this.lastBuildBurst<FIELD_BRIGHTNESS_BUILD.pause*r;
   if(!building)this.buildStart=null;
   this.buildProgress=building?clamp((this.frames-this.buildStart)/(FIELD_BRIGHTNESS_BUILD.seconds*r)):0;
   this.brightnessLift+=(FIELD_BRIGHTNESS_BUILD.amount*this.buildProgress-this.brightnessLift)*brightnessSlew;
   this.currentBrightness=clamp(p.brightness+this.brightnessLift);
   if(alive&&this.activityMode&&this.bedBreathing)this.breathPhase=(this.breathPhase+1/(r*this.bedBreathSeconds))%1;
   this.bedBrightness=.5-.2*Math.cos(TAU*this.breathPhase);
   this.duck+=((active?1:0)-this.duck)*(active?.02:.0015);
   let bl=0,br=0,fl=0,fr=0,dfl=0,dfr=0,send=0,dubSend=0;
   for(const v of this.bed){
    const target=alive&&!v.off?v.weight:0;v.env+=(target-v.env)*(target?bedAttack:bedRelease);
    const sample=this.tone(v,true,active)*v.env*.18*norm,originalPan=v.pan*p.width*.8;
    // Give most of the chord a clear location. Keep the root restrained and
    // the quiet airy notes in their original spread, rather than moving a bus.
    const bias=(v.detailRole==='root'?.28:.9)*this.detailPosition;
    const detailPan=v.detailRole==='air'?originalPan:bias+originalPan*.25*(1-Math.abs(bias));
    const pan=originalPan+this.detailAmount*(detailPan-originalPan);
    bl+=sample*Math.sqrt((1-pan)*.5);br+=sample*Math.sqrt((1+pan)*.5);
   }
   for(const v of this.foreground){
    if(v.dead)continue;
    v.energy+=(v.energyTarget-v.energy)*this.energyCoef;
    const held=alive&&!v.off&&this.frames<v.holdUntil;
    const contour=v.dub?.24+.76*v.shape:.28+.72*v.shape;v.shape*=v.shapeDecay;v.opening*=v.openingDecay;
    const target=held?(.12+.88*v.energy)*contour:0;
    const release=alive?v.releaseCoef:stopRelease;
    v.env+=(target-v.env)*(target>v.env?attack:release);
    if(v.resonant)v.env=resonantEnvelope(v,this.frames,r,held);
    if(v.spotifyVoice)v.env=spotifyActionEnvelope(v,this.frames,r,held);
    const shakeEnv=synthShakeEnvelope(v,this.frames,r,alive&&!v.off);if(shakeEnv!==null)v.env=shakeEnv;
    if(!held&&v.env<.00001)v.dead=true;
    // A small fast tonal edge remains identifiable when Attack is set to a
    // slow body bloom. It shares the same oscillator and never adds a note.
    v.edgeRise+=(1-v.edgeRise)*v.edgeRiseCoef;v.edgeFall*=v.edgeDecay;
    const edgeTarget=(.12+.88*v.energy)*.38*v.edgeRise*v.edgeFall;
    v.edgeEnv+=(edgeTarget-v.edgeEnv)*v.edgeRiseCoef;
    const edge=alive?v.edgeEnv:0;
    const envelope=v.resonant||v.spotifyVoice?v.env:Math.min(.12+.88*v.energy,v.env+edge);
    const sample=this.tone(v,false,held)*envelope*.45*v.mix/Math.sqrt(v.count);
    const memory=(.1+.9*v.memoryHead)*(v.spotifyVoice==='browse'?.035:v.spotifyVoice==='control'?.24:1);v.memoryHead*=v.memoryDecay;
    // Direct voices follow position before their unchanged echo sends. Dub's
    // lowest note moves less, leaving a foundation under the displaced chord.
    const depth=v.dub?(v.detailRoot?.28:.82):.92;
    const pan=this.detailAmount*(depth*this.detailPosition+[-.06,.06,.04,-.04][v.group%4]*(1-Math.abs(this.detailPosition)));
    const gl=pan===0?.70710678:Math.sqrt((1-pan)*.5),gr=pan===0?.70710678:Math.sqrt((1+pan)*.5);
    if(v.dub){dfl+=sample*gl;dfr+=sample*gr;dubSend+=sample*.70710678*memory;}
    else {fl+=sample*gl;fr+=sample*gr;if(!v.ringtone)send+=sample*.70710678*memory*(v.resonant?.2:1);}
   }
   if(this.frames%128===0){this.bed=this.bed.filter(v=>!v.off||v.env>.00001);this.foreground=this.foreground.filter(v=>!v.dead);}
   const a=this.delayL[(this.index-dl+len)%len],b=this.delayR[(this.index-dr+len)%len];
   this.echoL+=(a-this.echoL)*.09;this.echoR+=(b-this.echoR)*.09;
   this.dcL+=(this.echoL-this.dcL)*.018;this.dcR+=(this.echoR-this.dcR)*.018;
   const el=this.echoL-this.dcL,er=this.echoR-this.dcR,mid=(el+er)*.5,feedback=p.feedback*.88;
   this.delayL[this.index]=Math.tanh(send+er*feedback);this.delayR[this.index]=Math.tanh(send+el*feedback);
   // Separate memory returns keep a low chord's level when the next burst
   // switches to the close synth. There is still one foreground voice pool.
   const da=this.dubDelayL[(this.index-dl+len)%len],db=this.dubDelayR[(this.index-dr+len)%len];
   this.dubEchoL+=(da-this.dubEchoL)*.09;this.dubEchoR+=(db-this.dubEchoR)*.09;
   this.dubDcL+=(this.dubEchoL-this.dubDcL)*.018;this.dubDcR+=(this.dubEchoR-this.dubDcR)*.018;
   const del=this.dubEchoL-this.dubDcL,der=this.dubEchoR-this.dubDcR,dmid=(del+der)*.5;
   this.dubDelayL[this.index]=Math.tanh(dubSend+der*feedback);this.dubDelayR[this.index]=Math.tanh(dubSend+del*feedback);
   const wet=p.echo*1.6*(1-.8*this.duck),bedGain=p.bed_level*(1+5*this.manualBedGain)*(1-.92*p.ducking*this.duck);
   const burstGain=p.burst_level*1.8;
   const dubGain=(p.dub_burst_level??p.burst_level)*1.8;
   left[i]=Math.tanh(bl*bedGain+(fl+(mid+(el-mid)*p.width)*wet)*burstGain+(dfl+(dmid+(del-dmid)*p.width)*wet)*dubGain);
   right[i]=Math.tanh(br*bedGain+(fr+(mid+(er-mid)*p.width)*wet)*burstGain+(dfr+(dmid+(der-dmid)*p.width)*wet)*dubGain);
   this.index=(this.index+1)%len;
  }
 }
}
