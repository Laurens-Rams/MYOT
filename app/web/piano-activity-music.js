import {leftHandNotes} from './jazz-clock.js';
import {CameraNoteTrigger} from './call-camera-change.js';
import {LiveCallAudioTrigger} from './call-audio-trigger.js';
import {VideoTrace,AudioTrace} from './phone-activity-model.js';

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const RECORDING_PLAYING={jazz:'Distance jazz duet',quiet:'Earlier quiet Piano'};

// Reuse the Jazz duet's swung beat and bass gestures, but resolve their pitches
// inside today's distance window and shared harmony at the actual attack.
export function recordingVoicing(pitch,offsets){
 const keys=pitch.allowed,low=keys[0],span=keys.at(-1)-low;
 return [...new Set(offsets.map(offset=>{
  const target=low+offset*Math.min(1,span/22);
  return keys.reduce((a,b)=>Math.abs(b-target)<Math.abs(a-target)?b:a);
 }))];
}

// Each changed line gives a short directional interval. Its position travels
// with line height inside the CURRENT distance/harmony palette, never a fixed
// melody. Leave room for both ends even at the keyboard/distance boundaries.
export function callLinePitch(pitch,hit,start){
 const keys=pitch.allowed;
 if(hit.lineStep===undefined)return keys[Math.round(clamp(hit.pitchFraction,0,1)*(keys.length-1))];
 if(keys.length<2)return null;
 if(hit.lineStep===1&&!Number.isInteger(start))return null;
 const width=Math.min(keys.length-1,Math.max(1,Math.round(1+2*hit.lineClarity)));
 const low=Math.round(clamp(hit.lineValue,0,1)*(keys.length-1-width)),high=low+width;
 let note=keys[hit.lineDirection>0?(hit.lineStep?high:low):(hit.lineStep?low:high)];
 // A chord may change between the two strikes. If the first note is still in
 // range, keep the reply on the requested side of it in today's palette.
 if(hit.lineStep===1&&start>=keys[0]&&start<=keys.at(-1)){
  const candidates=keys.filter(n=>(n-start)*hit.lineDirection>0);
  if(!candidates.length)return null;
  note=candidates.reduce((a,b)=>Math.abs(b-note)<Math.abs(a-note)?b:a);
 }
 return note;
}

export class PianoActivityMusic {
 constructor(track){this.track=track;this.video=new VideoTrace();this.audio=new AudioTrace();this.reset();}
 reset(){
  this.camera=new CameraNoteTrigger();this.shout=new LiveCallAudioTrigger();this.shoutThreshold=null;this.thresholdMode=false;this.identity=null;this.at=null;this.recording=false;this.beat=0;this.step=0;this.lastMelody=null;
  this.video.reset();this.audio.reset();this.lines={video:{},audio:{}};this.lastLineNotes={};this.lineStarts=new Map();
 }
 update({activity,data,now,position,bpm=120,swing=.6,options,lineSettings,shoutThreshold=null}){
  if(this.identity!==activity.identity||!activity.live||now<this.at){this.reset();this.identity=activity.identity;}
  const elapsed=this.at===null?0:Math.max(0,now-this.at);this.at=now;
  const recording=activity.live&&activity.recording&&!activity.call&&options.recordingPlaying!=='quiet';
  const entered=recording&&!this.recording,ended=this.recording&&!recording;
  this.recording=recording;const hits=[];
  if(entered){this.beat=0;this.step=0;this.lastMelody=null;}
  if(recording){
   const tempo=clamp(bpm*(options.recordingPace??1),40,180),seconds=60/tempo;
   if(!entered)this.beat+=elapsed/seconds;
   const shuffle=clamp(swing,.5,.7),stepBeat=n=>Math.floor(n/2)+(n%2?shuffle:0);
   if((this.beat-stepBeat(this.step))*seconds>.12){
    this.step=Math.max(this.step,Math.floor(this.beat)*2);
    while(stepBeat(this.step)<this.beat-.001)this.step++;
   }
   if(stepBeat(this.step)<=this.beat+.001){
    const step=this.step++,band=position<1/3?0:position<2/3?1:2,spacing=[4,2,1][band];
    const gap=(spacing===1?(step%2?1-shuffle:shuffle):spacing*.5)*seconds;
    const common={at:now,track:this.track,activityPart:'recording',bytes:0,preserveArticulation:true,
     duration:Math.max(.12,gap*.78),release:.24,deltaTime:gap,accent:step%8===0?.18:.04};
    const offsets=leftHandNotes(step,0,0,band);
    if(offsets.length)hits.push({...common,kind:'recordingBass',group:'recording-left',hand:'left',duetOffsets:offsets,
     chordStart:step%8===0,velocity:(.24+.10*position)*(options.recordingLevel??.8)});
    if(step%spacing===0)hits.push({...common,kind:'recordingMelody',group:'recording-right',hand:'right',modelAtAttack:true,
     role:step%8===0?'arrival':step%8===4?'accent':'passing',button:(Math.floor(step/2)+band*2)%8,
     velocity:(.32+.15*position)*(options.recordingLevel??.8)});
   }
  }
  const strong=options.callTrigger==='strong'&&options.callLayers!==false;
  const threshold=shoutThreshold??(strong?options.audioAttackKbps:null);
  if(this.shoutThreshold!==threshold){this.shout.clear();this.shoutThreshold=threshold;}
  const thresholdMode=threshold!=null&&activity.call;
  if(this.thresholdMode&&!thresholdMode){
   this.video.reset();this.audio.reset();this.lines={video:{},audio:{}};this.lastLineNotes={};this.lineStarts.clear();
  }
  this.thresholdMode=thresholdMode;
  if(thresholdMode){
   const onset=this.shout.update(data,activity.live&&activity.audio,threshold);
   if(onset!=null){
    hits.push({at:now,track:this.track,kind:shoutThreshold!=null?'callShout':'callAudioAttack',activityPart:'audio',group:'call-audio',hand:'left',
     sourceMs:onset,pitchFraction:.6,bytes:0,velocity:.65*(options.callLevel??.85),duration:.4,release:.25,preserveArticulation:true});
   }
   const camera=this.camera.update(data,strong&&activity.live&&activity.video,options.cameraRiseMbps);
   if(camera){
    hits.push({at:now,track:this.track,kind:'callCameraAttack',activityPart:'video',group:'call-video',hand:'right',
     sourceMs:camera.t,pitchFraction:camera.normalized,bytes:0,velocity:.78*(options.callLevel??.85),duration:.4,release:.25,preserveArticulation:true});
   }
   return {hits,recording,entered,ended,free:activity.video,message:strong?'Call piano · camera and audio thresholds':'Call piano · tested audio threshold'};
  }
  this.shout.clear();this.camera.update(data,false,options.cameraRiseMbps);
  // The legacy rate-line arrangement follows the calibrated Patch meters.
  // No second smoother or free-running call melody. Track turning points so a
  // real reversal need not cross the previous sounded level before it is heard.
  for(const kind of ['video','audio']){
   const point=this[kind].update(data,activity.live,lineSettings).current,m=this.lines[kind];
   const enabled=activity[kind]&&options.callLayers!==false;
   if(!enabled||!point.valid){this.lines[kind]={};delete this.lastLineNotes[kind];this.lineStarts.delete(kind);continue;}
   if(point.t===m.t)continue;
   const value=point.normalized,previous=m.sample,initial=!Number.isFinite(previous);
   m.t=point.t;m.sample=value;
   const movement=initial?0:Math.sign(value-previous);
   if(movement&&movement!==m.motion){m.motion=movement;m.origin=previous;}
   const base=m.emittedDirection===m.motion?m.value:m.origin,change=initial?0:value-base;
   if(!initial&&(!m.motion||Math.abs(change)<(kind==='video'?.018:.025)))continue;
   // Source deliveries may contain several audio samples. Hear the latest
   // visible level only; never replay the delivered history as a burst.
   if(now-(m.at??-Infinity)<(kind==='video'?.18:.24))continue;
   const direction=initial?0:m.motion,clarity=options.callDirectionClarity??1;
   m.value=value;m.at=now;m.emittedDirection=direction;
   const common={at:now,track:this.track,kind:'callLine',group:`call-${kind}`,activityPart:kind,
    hand:kind==='video'?'right':'left',pitchFraction:value,lineValue:value,lineChange:change,
    lineDirection:direction,lineGesture:`${kind}:${point.t}`,sourceMs:point.t,
    bytes:0,velocity:(kind==='video'?.48:activity.video?.34:.44)*(options.callLevel??.85),
    duration:kind==='video'?.40:.28,release:.22,accent:.06,preserveArticulation:true};
   if(!direction||clarity===0){hits.push(common);continue;}
   const weight=1+Math.min(.22,Math.abs(change)*.5),gap=kind==='video'?.12:.10;
   for(let step=0;step<2;step++)hits.push({...common,at:now+step*gap,lineStep:step,lineClarity:clarity,
    velocity:common.velocity*weight*((direction>0?step===1:step===0)?1:.84),
    duration:step===0?gap*.9:common.duration,accent:step===1?.12:.04});
  }
  return {hits,recording,entered,ended,free:activity.video,
   message:recording?'Recording · distance jazz duet':activity.video?'Video leads · progression temporarily off':activity.audio?'Voice call · red-line replies':null};
 }
}
