// Selected Dub memory synthesis from the separate sound lab.
export const DUB_CHORDS=[[42,49,57,61],[38,50,57,66],[45,52,61,64],[40,52,59,68],[37,49,56,64]];
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),TAU=2*Math.PI,hz=n=>440*2**((n-69)/12);
const blep=(p,d)=>p<d?((p/=d),p+p-p*p-1):p>1-d?((p=(p-1)/d),p*p+p+p+1):0;
const saw=(p,d)=>2*p-1-blep(p,d);
export class DubEngine {
 constructor(rate=48000){this.rate=rate;this.friction=.4;this.body=.52;this.decay=2.1;this.bpm=124;this.position=this.near=.5;this.chord=2;this.semitones=0;this.gate=false;this.delayL=new Float32Array(Math.ceil(rate*2));this.delayR=new Float32Array(this.delayL.length);this.reset();}
 reset(){this.frames=0;this.voices=[];this.lowL=this.lowR=this.echoToneL=this.echoToneR=this.echoIndex=0;this.delayL.fill(0);this.delayR.fill(0);this.lastTrigger=-Infinity;this.travel=0;this.lease=Infinity;this.hitCount=0;this.inputObservation=null;this.inputPosition=null;}
 set(d){
  const x=this.position,y=this.near,was=this.gate;
  if(Array.isArray(d.notes))this.notes=d.notes.filter(n=>Number.isInteger(n)&&n>=24&&n<=100).slice(0,5);
  if(d.legacy){this.notes=null;this.echo=this.feedback=this.width=this.brightness=this.strength=this.attack=undefined;}
  for(const k of ['echo','feedback','width','brightness'])if(!d.legacy&&Number.isFinite(d[k]))this[k]=clamp(d[k]);
  if(!d.legacy&&Number.isFinite(d.attack))this.attack=clamp(d.attack,.003,2);
  if(!d.legacy&&Number.isFinite(d.strength))this.strength=clamp(d.strength);
  for(const k of ['friction','body','position','near'])if(Number.isFinite(d[k]))this[k]=clamp(d[k]);
  for(const [k,a,b] of [['decay',.2,4],['bpm',60,180],['chord',0,4]])if(Number.isFinite(d[k]))this[k]=clamp(d[k],a,b);
  this.chord=Math.round(this.chord);if('gate'in d)this.gate=!!d.gate;
  this.semitones=d.clocked&&Number.isFinite(d.semitones)?clamp(d.semitones,-24,24):0;
  if(d.reset){this.reset();this.gate=!!d.gate;}
  if(Number.isFinite(d.leaseMs))this.lease=this.frames+clamp(d.leaseMs,30,1000)*this.rate/1000;
  if(d.clocked){if(d.trigger&&this.gate)this.trigger();return;}
  if(d.reset)return;
  if('excite' in d){
   // Musical hold keeps echoes intact; only new accepted movement can add a chord.
   if(d.observation!==undefined&&d.observation===this.inputObservation)return;
   this.inputObservation=d.observation;
   const previous=this.inputPosition||{x,y};this.inputPosition={x:this.position,y:this.near};
   if(!d.excite){this.travel=0;return;}
   this.travel+=Math.hypot(this.position-previous.x,this.near-previous.y);
  }else this.travel+=Math.hypot(this.position-x,this.near-y);
  if(d.trigger||this.gate&&(!was||this.travel>=.035&&(this.frames-this.lastTrigger)/this.rate>=.1)){this.trigger();this.travel=0;}
 }
 trigger(){this.lastTrigger=this.frames;this.hitCount++;this.voices.push({notes:this.notes?.length?this.notes:this.semitones?DUB_CHORDS[this.chord].map(n=>n+this.semitones):DUB_CHORDS[this.chord],phase:new Float64Array(8),age:0,life:.12+this.body*.15,attack:this.notes?.length?(this.attack??.008):.008,release:.3*(this.notes?.length?this.decay/2.1:1),level:.23*(this.strength===undefined?1:.65+this.strength*.55)});this.voices=this.voices.slice(-8);}
 process(left,right=left){
  for(let i=0;i<left.length;i++,this.frames++){
   if(this.frames>=this.lease)this.gate=false;
   if(this.frames%32===0)this.filter=1-Math.exp(-TAU*(240+(this.brightness??this.near)**2*7000+this.body*1600)/this.rate);
   let mono=0;
   for(const v of this.voices){
    if(v.dead)continue;
    const t=v.age++/this.rate,env=Math.min(1,t/(v.attack??.008))*Math.exp(-Math.max(0,t-v.life)*Math.log(1000)/v.release);let tone=0;
    for(let j=0;j<v.notes.length;j++){
     const d=hz(v.notes[j])/this.rate,detune=2**((2+this.body*7)/1200);v.phase[j*2]=(v.phase[j*2]+d)%1;v.phase[j*2+1]=(v.phase[j*2+1]+d*detune)%1;
     tone+=(saw(v.phase[j*2],d)+saw(v.phase[j*2+1],d*detune))*.5/(j===0?1.4:1);
    }
    mono+=tone*.25*env*v.level;if(env<1e-5&&t>.02)v.dead=true;
   }
   if(this.frames%128===0)this.voices=this.voices.filter(v=>!v.dead);
   const drive=1+this.friction*3,signal=Math.tanh(mono*drive)/Math.sqrt(drive);
   this.lowL+=(signal-this.lowL)*this.filter;this.lowR+=(signal-this.lowR)*this.filter;
   const length=this.delayL.length,beat=this.rate*60/this.bpm;
   const atL=(this.echoIndex-Math.round(beat*.75)+length)%length,atR=(this.echoIndex-Math.round(beat)+length)%length;
   this.echoToneL+=(this.delayL[atL]-this.echoToneL)*(.08+this.body*.16);this.echoToneR+=(this.delayR[atR]-this.echoToneR)*(.08+this.body*.16);
   const feedback=this.feedback===undefined?.18+.62*(this.decay-.2)/3.8:.12+this.feedback*.65;
   this.delayL[this.echoIndex]=Math.tanh(this.lowL+this.echoToneR*feedback);this.delayR[this.echoIndex]=Math.tanh(this.lowR+this.echoToneL*feedback);
   const mid=(this.echoToneL+this.echoToneR)*.5,width=this.width??1,wet=this.echo===undefined?.7:this.echo*1.2;
   left[i]=Math.tanh(this.lowL+(mid+(this.echoToneL-mid)*width)*wet);right[i]=Math.tanh(this.lowR+(mid+(this.echoToneR-mid)*width)*wet);this.echoIndex=(this.echoIndex+1)%length;
  }
 }
}
