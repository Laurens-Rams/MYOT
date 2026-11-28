// Read-only observations after musical scheduling. Never owns sound or settings.
import {PIANO_CIRCLE_CHANNEL,pianoCircleNote} from './piano-circle-events.js';
const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,Number.isFinite(n)?n:a));
const text=(v,n=160)=>String(v??'').slice(0,n);
export const MUSIC_SCHEMA='circle-music-event-v2';
export function musicSource(state,track,instrument){
 const d=state?.devices?.find(d=>d.track===track-1&&d.admitted),phone=state?.wifi?.phones?.find(p=>p.id===d?.id),data=phone?.phone_activity;
 const graph=state?.graph?.graph,assigned=graph?.studio?.assignments?.[track-1];
 if(!Number.isInteger(track)||track<1||track>5||!d||d.muted||d.simulation||state?.simulations?.some(s=>s.track===track)||state?.output?.panic||state?.connection_lost||graph?.nodes?.find(n=>n.id===`track-${track}`)?.params?.muted||assigned&&assigned!==instrument&&!(assigned==='jazzdrums'&&instrument==='drums')&&assigned!=='auto'||!phone?.associated||!data?.stream_id||!Number.isFinite(data.now_ms))return null;
 return {track,phone:d.id,epoch:data.stream_id,data};
}
export function drumPart(e){
 const voice=e.kitVoice||'',sample=e.sample||'',role=e.role||'';
 if(/kick|low/.test(voice)||e.note===36&&e.type!=='maps-sample'||e.note===120||sample==='voiceKick')return 'kick';
 if(/Tom/i.test(sample))return 'tom';
 if(/hat|tick/.test(voice)||[38,125].includes(e.note)&&e.type!=='maps-sample'||/offbeat|Hat/i.test(sample))return 'hat';
 if(/snare/.test(voice)||[41,123].includes(e.note)&&e.type!=='maps-sample')return 'snare';
 if(/clap/.test(voice))return 'clap';
 if(/tom|hollow|skin/.test(voice)||[40,42,121,126].includes(e.note)&&e.type!=='maps-sample')return 'tom';
 if(/rim|wood/.test(voice)||[37,122].includes(e.note)&&e.type!=='maps-sample')return 'rim';
 if(/ride|crash|metal/.test(voice)||[39,43,124].includes(e.note)&&e.type!=='maps-sample')return 'cymbal';
 if(/bass|saw|warm|growl/i.test(sample+role)||e.type==='bass')return 'bass';
 return 'texture';
}
export class CircleMusicPublisher{
 constructor({wall=()=>Date.now(),channelFactory=typeof BroadcastChannel==='undefined'?null:n=>new BroadcastChannel(n)}={}){
  this.wall=wall;this.sequence=0;this.owner=globalThis.crypto?.randomUUID?.()||String(Math.random());this.states=new Map();
  try{this.channel=channelFactory?.(PIANO_CIRCLE_CHANNEL);this.channel?.unref?.();}catch{}
 }
 post(event){try{this.channel?.postMessage({...event,schema:MUSIC_SCHEMA,id:this.owner+'/'+ ++this.sequence});}catch{}}
 note(instrument,event,state,{now=0,delay=event.delay??0,phrase='',part='',sourceMs=null,sourceEndMs=null,trigger='accompaniment',direction='',progress=0,chaos=0,packetIds=[],flow=null,service,filter=0,effects=0}={}){try{
  const s=musicSource(state,event.track,instrument);if(!s||event.test||event.silent)return;
  const notes=(event.chordNotes||event.notes||[event.note??60]).filter(n=>Number.isInteger(n)&&n>=0&&n<=127).slice(0,16);if(!notes.length)return;
  this.post({type:'note',instrument,service:service||({synth:'whatsapp',guitar:'instagram',drums:'google_maps'}[instrument]),track:s.track,phone:s.phone,epoch:s.epoch,at:this.wall()+clamp(delay,0,.5)*1000,
   notes,kind:instrument==='drums'?'drum':instrument==='guitar'?'guitar':event.kind||'musical',part:text(part||event.kind,40),phrase:text(phrase||event.phrase,384),
   duration:clamp(event.duration??event.length??.3,.04,8),release:clamp(event.release??.25,0,8),velocity:clamp(event.velocity??.5),accent:clamp(event.accent),progress:clamp(progress),chaos:clamp(chaos),
   sourceMs:Number.isFinite(sourceMs)?Math.max(0,sourceMs):null,sourceEndMs:Number.isFinite(sourceEndMs)?Math.max(0,sourceEndMs):null,sourceNowMs:s.data.now_ms,
   packetIds:packetIds.filter(Number.isSafeInteger).slice(0,8),flow:flow===null?null:text(flow,128),trigger,direction,pan:clamp(event.pan??0,-1,1),
   hand:event.hand==='left'?'left':'right',cutoff:8000,filter:clamp(filter),effects:clamp(effects),lineValue:clamp(event.lineValue??.5)});
 }catch{}}
 synth(event,state,audio,activity={}){try{
  if(!musicSource(state,event.track,'synth'))return;
  const n=pianoCircleNote(event,state,audio,this.wall(),activity);if(!n)return;
  this.post({...n,instrument:'synth',service:'whatsapp',trigger:n.packetIds.length?'packet':['audio','video','recording'].includes(n.kind)?'cue':'accompaniment',filter:clamp(activity.callFilterGain),effects:clamp(activity.recordingEffectsGain),part:n.role});
 }catch{}}
 state(instrument,track,state,value,now=0){try{
  const s=musicSource(state,track,instrument);if(!s){this.clear(instrument,track);return;}
  const key=instrument+'/'+track,prior=this.states.get(key),wall=this.wall(),signature=[s.phone,s.epoch,value.service,value.phrase,value.phase,value.stage].join('/');
  if(prior?.signature===signature&&wall-prior.at<150)return;
  this.states.set(key,{signature,at:wall});
  this.post({type:'state',instrument,service:text(value.service||({synth:'whatsapp',piano:'whatsapp',guitar:'instagram',drums:'google_maps'}[instrument]),32),track,phone:s.phone,epoch:s.epoch,at:wall,sourceMs:s.data.now_ms,phrase:text(value.phrase,384),phase:text(value.phase,32),stage:text(value.stage,48),
   strength:clamp(value.strength),progress:clamp(value.progress),chaos:clamp(value.chaos),remaining:clamp(value.remaining,0,30),typing:!!value.typing,voice:!!value.voice,pan:clamp(value.pan,-1,1)});
 }catch{}}
 drum(event,state,now,meta={}){try{
  const s=musicSource(state,event.track,'drums');if(!s||!['note','reference','bass','tone','maps-sample','maps-journey','bell'].includes(event.type)||!(event.velocity>0)||event.kitCheck||event.test)return;
  const source=meta.source||event,group=Number.isFinite(source.sourceId)||source.sourceIds?.some(Number.isFinite),direct=!!group;
  const packet=meta.sample?.events?.find(p=>p.id===source.sourceId||source.sourceIds?.includes(p.id));
  const at=source.capturedAt??source.record?.capturedAt??source.record?.at??packet?.capturedAt??packet?.at;
  const elapsed=Number.isFinite(meta.received)?Math.max(0,now-meta.received):0;
  const sourceMs=direct&&Number.isFinite(at)?s.data.now_ms+(elapsed+at-now)*1000:null;
  this.note('drums',{...event,velocity:event.velocity/127,note:event.note??60},{...state},{now,delay:event.delay??Math.max(0,(event.at??now)-now),phrase:meta.phrase||'drums',part:drumPart(source),
   sourceMs,sourceEndMs:sourceMs===null?null:sourceMs+80,trigger:direct?'group':'accompaniment',direction:source.direction||'',progress:meta.progress||0,service:source.service||meta.service||'google_maps'});
 }catch{}}
 clear(instrument,track=null){try{
  if(track!==null&&!this.states.has(instrument+'/'+track))return;
  for(const key of this.states.keys())if(key.startsWith(instrument+'/')&&(track===null||key===instrument+'/'+track))this.states.delete(key);
  this.post({type:'clear',instrument,track,at:this.wall()});
 }catch{}}
 close(){try{this.channel?.close();}catch{}}
}
