import {panningGroove} from './maps-panning-groove.js';
import {drumDepthCC} from './drum-depth.js';
import {MEASURED_PHRASE} from './drum-reference-data.js';
import {drumExpression,drumRoutingCC} from './drum-expression.js';
import {originalLevelCC} from './close-kick-original.js';

// 1.5–7 kHz onset strength and stereo balance, measured on the supplied
// recording at 194.094s + n sixteenths (130 BPM). Mixed audio cannot identify
// isolated instruments: the kit allocation and low drum parts below are a study.
const SHAPE=[
 [[1196,-.62],[1661,-.64],[0,0],[427,-.86],[2,0],[1171,-.60],[2,0],[1148,-.59],[1062,-.11],[2,0],[1221,-.17],[2794,.03],[0,0],[2010,.50],[450,.29],[17,0]],
 [[1277,.62],[2925,-.11],[239,-1],[2372,.02],[1915,-.82],[3943,-.22],[718,-.55],[1436,.01],[159,.68],[1093,-.15],[224,-.75],[438,.87],[960,.44],[297,-.86],[761,.87],[885,.72]],
 [[737,-.82],[748,.88],[296,-.82],[3504,0],[1923,.83],[1199,.06],[529,.81],[1476,.20],[129,-.69],[1106,.36],[221,.72],[334,-.85],[879,-.37],[1561,-.60],[805,-.90],[902,-.65]],
 [[821,.85],[1339,.25],[503,.86],[2666,.10],[2060,.88],[3763,-.09],[1990,-.26],[1426,.18],[1208,-.88],[1119,.42],[286,.83],[340,-.82],[1133,-.33],[301,.86],[820,-.85],[1622,.04]]
];
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
export const REFERENCE_DEFAULTS={phrase:'reference',width:1,percussion:1,sound:'reference',tempo:'reference'};
export function earlierReferenceBar(bar,{phrase='reference',width=.8,percussion=.8,root=9}={}){
 const pattern=((bar%4)+4)%4,developed=phrase==='developed',out=[];
 const add=(step,note,velocity,pan,type='note')=>out.push({beat:step/4,note,type,velocity:Math.round(clamp(velocity,1,110)),length:type==='tone'?.09:.10,...(pan===undefined?{}:{pan:clamp(pan*width,-1,1)})});
 // Same two-bar low-drum sentence throughout; variations never randomise it.
 const kicks=pattern%2?[0,6,8,11,14]:[0,5,8,10,13];
 for(const step of kicks)add(step,36,step===0?100:step===8?94:78);
 for(const step of [4,12])add(step,37,step===4?86:93,0);
 for(let step=0;step<16;step++){
  const [power,pan]=SHAPE[pattern][step];
  if(power<220||step===4||step===12)continue;
  // A quieter continuous hat voice carries the measured rhythm. Stronger
  // sideways strikes become rim/tom answers rather than an extra stacked layer.
  const side=Math.abs(pan)>.55,answer=side&&step%4!==1;
  const note=answer?(step%4===0?40:43):38;
  const velocity=(answer?58:42)+24*Math.sqrt(power/4000);
  add(step,note,velocity*percussion,side?pan:pan*.5);
 }
 if(developed){
  // A recognisable answer on bar two; a brief breath at the end of bar four.
  if(pattern===1)for(const step of [13,15]){
   const old=out.findIndex(e=>e.beat===step/4&&e.note!==36&&e.note!==37);if(old>=0)out.splice(old,1);
   add(step,48+root+(step===13?7:3),70*percussion,step===13?-.85:.85,'tone');
  }
  if(pattern===3){
   for(let i=out.length-1;i>=0;i--)if(out[i].beat>=3.5&&out[i].note!==36)out.splice(i,1);
   add(13,42,72*percussion,-.7);add(14,43,60*percussion,.7);
  }
 }
 if(percussion<=0)return out.filter(e=>[36,37].includes(e.note));
 return out.sort((a,b)=>a.beat-b.beat||a.note-b.note);
}

// Separate source-derived pattern. The low drum notes and spaces come from the
// recording as well: no conventional kick/snare foundation is added underneath.
export function referenceBar(bar,options={}){
 const {phrase='reference',width=1,percussion=1,sound='reference'}=options;
 if(phrase==='earlier')return earlierReferenceBar(bar,options);
 const pattern=((bar%4)+4)%4;
 const kit={120:36,121:40,122:43,123:37,124:42,125:38,126:39};
 const events=MEASURED_PHRASE.filter(([step])=>Math.floor(step/16)===pattern).map(([step,voice,velocity,pan])=>({
  beat:(step%16)/4,note:sound==='reference'?voice:kit[voice],type:sound==='reference'?'reference':'note',
  velocity:Math.round(clamp(velocity*(voice===120?1:percussion),1,110)),length:.10,
  ...(voice===120?{}:{pan:clamp(pan*width,-1,1)})
 })).filter(e=>percussion>0||e.note===(sound==='reference'?120:36));
 // Development keeps the measured core and adds only two quiet, short answers.
 if(phrase==='developed'&&pattern===3&&percussion>0){
  for(const [beat,voice,pan] of [[3.375,122,-.9],[3.875,126,.9]])events.push({beat,note:sound==='reference'?voice:kit[voice],type:sound==='reference'?'reference':'note',velocity:Math.round(44*percussion),length:.06,pan:pan*width});
 }
 return events.sort((a,b)=>a.beat-b.beat||a.note-b.note);
}

export function grooveAuditionBar(bar,{voiceOnly,grooveMode=0}={}){
 const out=[];
 for(let pos=0;pos<16;pos++){
  if(voiceOnly){if((voiceOnly==='hat'?[0,2,4,6,8,10,12,14]:[4,12]).includes(pos))out.push({type:'note',note:voiceOnly==='hat'?38:37,beat:pos/4,velocity:voiceOnly==='hat'?(pos%4===2?94:76):48,length:.08});}
  else{
   if(pos%4===0)out.push({type:'note',note:36,beat:pos/4,velocity:104,length:.18});
   out.push(...panningGroove({pos,bar,mode:grooveMode,energy:.85,progress:.8}).map(h=>({...h,beat:pos/4})));
  }
 }
 return out;
}

export class ReferenceRhythm {
 constructor({track,state,params,options={},now,resume=false}){
  this.kit=state.graph.graph.studio.traffic_kit||{};this.track=track;this.session=state.graph.session;this.params={...params};this.resume=resume;
  this.options={...REFERENCE_DEFAULTS,...options};
  this.bars=this.options.upperOnly||this.options.kickOnly||this.options.voiceOnly||this.options.grooveMode?2:8;
  const music=state.graph.graph.studio.overrides?.[track-1]||state.graph.graph.studio.shared;
  this.bpm=this.options.tempo==='shared'?clamp(Number(music.bpm)||130,40,240):130;
  this.options.root=Number.isInteger(music.root)?music.root:9;
  const near=state.graph.tracks?.find(t=>t.track===track)?.closeness;
  this.near=this.options.kickOnly||this.options.voiceOnly||this.options.grooveMode?0:this.options.phrase==='earlier'?1:this.options.sound==='far'?0:this.options.sound==='close'?1:Number.isFinite(near)?near:.7;
  this.readyAt=now;this.started=null;this.until=null;this.nextBar=0;this.events=[];this.lastHit=null;
 }
 take(now){
  if(now<this.readyAt)return [];
  const result=[];
  if(this.options.recording){if(this.started===null){this.started=now;this.until=now+10.5;}return result;}
  if(this.started===null){
   this.started=now+.06;this.until=this.started+this.bars*4*60/this.bpm+.35;
   const p=this.params;
   const expression=drumExpression({near:this.near,volume:p.volume??.65,distanceMode:true,twoEndpoint:p.distance_sound==='two',closeSound:p.close_sound,blendStart:p.distance_blend_start,blendCurve:p.distance_blend_curve});
   result.push(...drumDepthCC(this.near,p,this.kit).map(([cc,value])=>({type:'cc',track:this.track,cc,value,at:now})));
   // Original kit tone remains intact; the reference kit has its own distance effects.
   result.push(...expression.cc.filter(([cc])=>drumRoutingCC(cc)).map(([cc,value])=>({type:'cc',track:this.track,cc,value,at:now})));
  }
  while(this.nextBar<this.bars&&this.started+this.nextBar*240/this.bpm<now+.14){
   const bar=this.nextBar++;
   this.events.push({type:'release',track:this.track,at:Math.max(now,this.started+bar*240/this.bpm-.005)},
    ...(this.options.voiceOnly||this.options.grooveMode?grooveAuditionBar(bar,this.options):this.options.kickOnly?Array.from({length:4},(_,beat)=>({beat,note:36,type:'note',velocity:beat===0?110:104,length:.18})):referenceBar(bar,this.options)).filter(e=>!this.options.upperOnly||e.type==='reference'&&e.note>120&&e.note<127).map(e=>({...e,track:this.track,at:this.started+(bar*4+e.beat)*60/this.bpm,
     ...(e.note===36&&!this.options.kickOnly&&!this.options.grooveMode&&this.params.close_kick_pattern?{kickSource:originalLevelCC(this.params.close_kick_quiet_db??-36)}:{})})));
  }
  this.events=this.events.filter(e=>{
   if(e.at>now+.09)return true;
   if(e.at>=now-.025){result.push(e);if(['note','tone','reference'].includes(e.type))this.lastHit={note:e.note,pan:e.pan??0,at:e.at};}
   return false;
  });
  return result;
 }
 status(now){return {track:this.track,recording:!!this.options.recording,upperOnly:!!this.options.upperOnly,kickOnly:!!this.options.kickOnly,voiceOnly:this.options.voiceOnly,grooveMode:this.options.grooveMode,bpm:this.bpm,phrase:this.options.phrase,bar:this.started===null?0:Math.min(8,1+Math.floor((now-this.started)*this.bpm/240)),step:this.started===null?0:Math.max(0,Math.floor((now-this.started)*this.bpm/15)%16),lastHit:this.lastHit};}
 finished(now){return this.until!==null&&now>=this.until;}
}
