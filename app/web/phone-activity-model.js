import {VideoSignal} from './video-change.js';
import {CHAT_DEFAULTS} from './chat-clue-model.js';
import {VOICE_NOTE_TIMEOUT_MS} from './whatsapp-action-guard.js';

// Shared display controls; per-phone filter memory stays independent.
export const ACTIVITY_DEFAULTS=Object.freeze({
 ...CHAT_DEFAULTS,
 overlay:true,showValue:true,quietMbps:.35,fullMbps:2.1,rise:.05,fall:.1,changeMix:.24,
 detailMs:1,windowSeconds:5,units:'bytes',scale:'log',fixedMbps:80,showIncoming:true,showOutgoing:true,
 showPackets:true,showClues:true,lineWidth:2,fillOpacity:.45,
 audioOverlay:true,audioShowValue:true,audioQuietKbps:4,audioFullKbps:32,audioRise:.15,audioFall:.4,audioResponse:'pulses',
});
const KEY='airfield-phone-activity-settings-v1';
const limits={quietMbps:[0,20],fullMbps:[.1,50],rise:[.05,5],fall:[.05,10],changeMix:[0,.5],fixedMbps:[.1,800],lineWidth:[1,4],fillOpacity:[.1,.8],audioQuietKbps:[0,200],audioFullKbps:[1,500],audioRise:[.05,5],audioFall:[.05,10],chatFlashSeconds:[.3,3],chatHistorySeconds:[10,300],textLowBytes:[0,1900],textHighBytes:[128,2048],photoHighKB:[16,10000],typingFadeSeconds:[2,30],voiceFadeSeconds:[2,VOICE_NOTE_TIMEOUT_MS/1000]};
export function activitySettings(value={}){
 const p={...ACTIVITY_DEFAULTS};
 if(!value||typeof value!=='object')return p;
 for(const [k,[lo,hi]] of Object.entries(limits))if(Number.isFinite(value[k]))p[k]=Math.max(lo,Math.min(hi,value[k]));
 for(const k of ['overlay','showValue','showIncoming','showOutgoing','showPackets','showClues','audioOverlay','audioShowValue','showChatClues','showTypingPulses','showVoiceNotes','showVoiceNotePulses'])if(typeof value[k]==='boolean')p[k]=value[k];
 if([.5,1,2,5,10,30,60].includes(value.windowSeconds))p.windowSeconds=value.windowSeconds;
 if([1,5,10,25,50,100,250].includes(value.detailMs))p.detailMs=value.detailMs;
 if(['mbps','bytes'].includes(value.units))p.units=value.units;
 if(['log','linear'].includes(value.scale))p.scale=value.scale;
 if(['pulses','smooth'].includes(value.audioResponse))p.audioResponse=value.audioResponse;
 p.fullMbps=Math.max(p.fullMbps,p.quietMbps+.1);
 p.audioFullKbps=Math.max(p.audioFullKbps,p.audioQuietKbps+1);
 p.textHighBytes=Math.max(p.textHighBytes,p.textLowBytes+1);
 return p;
}
export function loadActivitySettings(storage){
 try{return activitySettings(JSON.parse(storage.getItem(KEY)||'{}'));}catch{return activitySettings();}
}
export function saveActivitySettings(storage,value){
 const p=activitySettings(value);storage.setItem(KEY,JSON.stringify(p));return p;
}
export function signalSettings(p){return Object.fromEntries(['quietMbps','fullMbps','rise','fall','changeMix'].map(k=>[k,p[k]]));}
export function audioSignalSettings(p){return {quietMbps:p.audioQuietKbps/1000,fullMbps:p.audioFullKbps/1000,rise:p.audioRise,fall:p.audioFall,changeMix:0};}
export const RESPONSE_PRESETS={
 'Your live test':{quietMbps:.35,fullMbps:2.1,rise:.05,fall:.1,changeMix:.24},
 Balanced:{quietMbps:.6,fullMbps:2.1,rise:.35,fall:.9,changeMix:.15},
 Gentle:{quietMbps:.6,fullMbps:2.1,rise:.8,fall:1.8,changeMix:.08},
};
export function responsePreset(p){return Object.entries(RESPONSE_PRESETS).find(([,v])=>Object.entries(v).every(([k,x])=>Math.abs(x-p[k])<1e-9))?.[0]||'Custom';}

export class VideoTrace{
 constructor(field='video',mapping=signalSettings){this.field=field;this.mapping=mapping;this.reset();}
 reset(){this.id=null;this.signature=null;this.last=-Infinity;this.points=[];this.stream=null;this.filter=null;}
 update(data,running,settings){
  const p=activitySettings(settings),mapped=this.mapping(p),sig=JSON.stringify(mapped),id=data?.stream_id;
  if(id!==this.id||sig!==this.signature){this.reset();this.id=id;this.signature=sig;this.filter=new VideoSignal(mapped);}
  const bins=data?.bins||[];
  if(bins.at(-1)?.t<this.last){this.reset();return this.update(data,running,settings);}
  for(const b of bins){
   if(!Number.isFinite(b.t)||b.t<=this.last)continue;
   const v=b[this.field],valid=b.state!=='unavailable'&&v?.valid===true&&Number.isFinite(v.mbps)&&v.mbps>=0;
   const breakBefore=b.t-this.last>500||v?.stream!==this.stream;
   if(breakBefore)this.filter.reset();
   this.stream=v?.stream;const result=this.filter.update(v?.mbps,.25,valid);
   this.points.push({t:b.t,...result,breakBefore,reason:v?.reason||`No ${this.field} evidence in this input`});this.last=b.t;
  }
  this.points=this.points.filter(x=>x.t>this.last-60000);
  const current=this.points.at(-1),fresh=running&&id&&['active','held','waiting'].includes(data?.state)&&
   current&&data.now_ms>=current.t&&data.now_ms-current.t<=1500;
  return {points:fresh?this.points:[],current:fresh&&current.valid?current:{valid:false,value:null,normalized:null,
   reason:!running?'Reception stopped':!fresh?'Waiting for fresh input':current?.reason||`Waiting for ${this.field} traffic`}};
 }
}
export class AudioTrace{
 constructor(){this.smooth=new VideoTrace('audio',audioSignalSettings);this.reset();}
 reset(){this.id=null;this.signature=null;this.last=-Infinity;this.points=[];this.stream=null;this.smooth.reset();}
 update(data,running,settings){
  const p=activitySettings(settings),sig=JSON.stringify({...audioSignalSettings(p),response:p.audioResponse}),id=data?.stream_id;
  if(id!==this.id||sig!==this.signature){this.reset();this.id=id;this.signature=sig;}
  if(p.audioResponse==='smooth')return this.smooth.update(data,running,p);
  const bins=data?.bins||[];
  if(bins.at(-1)?.t<this.last){this.reset();return this.update(data,running,p);}
  for(const b of bins){
   if(!Number.isFinite(b.t)||b.t<=this.last)continue;
   const v=b.audio,valid=b.state!=='unavailable'&&v?.valid===true&&Number.isFinite(v.mbps)&&v.mbps>=0;
   let breakBefore=b.t-this.last>500||v?.stream!==this.stream;
   if(!valid)this.points.push({t:b.t,valid:false,reason:v?.reason||'Waiting for audio traffic'});
   else{
    // Old recordings retain their coarse rate; never invent sub-bin detail.
    const samples=Array.isArray(v.pulse_samples)?v.pulse_samples:[{t:b.t,mbps:v.mbps}];
    const count=this.points.length;
    for(const s of samples){
     if(!Number.isFinite(s.t)||s.t<=Math.max(this.last,this.points.at(-1)?.t??-Infinity)||s.t>b.t||s.t<=b.t-250||!Number.isFinite(s.mbps)||s.mbps<0)continue;
     const normalized=Math.max(0,Math.min(1,(s.mbps*1000-p.audioQuietKbps)/(p.audioFullKbps-p.audioQuietKbps)));
     this.points.push({t:s.t,valid:true,normalized,value:normalized*100,rawMbps:s.mbps,
      windowMs:v.pulse_window_ms||1000,availableAt:b.t,breakBefore,reason:v.reason});breakBefore=false;
    }
    if(this.points.length===count)this.points.push({t:b.t,valid:false,reason:'No usable audio pulse samples'});
   }
   this.last=b.t;this.stream=v?.stream;
  }
  this.points=this.points.filter(x=>x.t>this.last-60000);
  const current=this.points.at(-1),fresh=running&&id&&['active','held','waiting'].includes(data?.state)&&
   current&&data.now_ms>=current.t&&data.now_ms-current.t<=1500;
  return {points:fresh?this.points:[],current:fresh&&current.valid?current:{valid:false,value:null,normalized:null,
   reason:!running?'Reception stopped':!fresh?'Waiting for fresh input':current?.reason||'Waiting for audio traffic'}};
 }
}

// Independent 0–100 scale; never rescaled by the blue/orange byte maxima.
export function callTracePaths(points,now,windowMs=10000,width=600,height=54){
 const lines=[], fills=[];
 let segment='', firstX, lastX, lastTime;
 function finish(){
  if(!segment)return;
  lines.push(segment);
  if(firstX!==lastX)fills.push(segment+' L'+lastX+','+height+' L'+firstX+','+height+' Z');
  segment='';
 }
 for(const point of points){
  if(point.t<now-windowMs||point.t>now)continue;
  if(!point.valid||!Number.isFinite(point.normalized)){finish();continue;}
  if(point.breakBefore||point.t-lastTime>500)finish();
  const x=((point.t-now+windowMs)/windowMs*width).toFixed(1);
  const y=(height-2-Math.max(0,Math.min(1,point.normalized))*(height-4)).toFixed(1);
  if(!segment)firstX=x;
  segment+=(segment?' L':'M')+x+','+y;
  lastX=x;lastTime=point.t;
 }
 finish();
 return {line:lines.join(' '),fill:fills.join(' ')};
}
export function videoPath(...args){
 return callTracePaths(...args).line;
}
