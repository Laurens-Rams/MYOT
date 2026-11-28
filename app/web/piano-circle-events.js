// Accepted-note observations only. Never schedules sound, claims audio ownership,
// reads credentials or writes settings. Circle failures cannot affect the piano.
export const PIANO_CIRCLE_CHANNEL='airfield-circle-piano-v1';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=(v,fallback=0)=>Number.isFinite(v)?v:fallback;
export function pianoCircleNote(event,state,audio,wall=Date.now(),activity={}){
 if(event.silent||!Number.isInteger(event.track)||event.track<1||event.track>5||
   !event.group?.startsWith('whatsapp-'))return null;
 const device=state?.devices?.find(d=>d.track===event.track-1&&d.admitted);
 const phone=state?.wifi?.phones?.find(p=>p.id===device?.id),data=phone?.phone_activity;
 if(!phone?.associated||!data?.stream_id||device.simulation||state?.simulations?.some(s=>s.track===event.track))return null;
 const notes=(event.chordNotes?.length?event.chordNotes:[event.note]).filter(n=>Number.isInteger(n)&&n>=21&&n<=108).slice(0,16);
 if(!notes.length)return null;
 const id=Number(String(event.cue||'').match(/:(\d+)$/)?.[1]);
 const sameCue=String(event.cue||'').endsWith(`|${data.stream_id}|${data.chat_clues?.resets}:${id}`);
 const cue=Number.isFinite(id)&&sameCue&&(data.chat_clues?.events||[]).find(e=>e.id===id);
 const recording=event.activityPart==='recording',part=event.activityPart;
 const voice=recording?data.chat_clues?.voice_note_evidence?.last:null;
 const source=cue||voice;
 const sourceMs=finite(event.sourceMs,finite(source?.emitted_ms,NaN));
 const pianoParams=state?.graph?.graph?.nodes?.find(n=>n.id==='piano')?.params;
 const kind=part==='video'?'video':part==='audio'?'audio':recording?'recording':
   event.kind==='photo'||event.photoChord?'photo':event.kind==='send'||event.group==='whatsapp-send'?'send':event.kind==='typing'?'typing':'musical';
 return {type:'note',schema:'circle-piano-note-v1',track:event.track,phone:device.id,epoch:data.stream_id,
  at:wall+clamp(finite(event.delay)*1000,0,500),notes,
  duration:clamp(finite(event.duration,.3),.04,8),release:clamp(finite(event.release,.3),.03,8),
  velocity:clamp(finite(event.velocity,.4),0,1),accent:clamp(finite(event.accent),0,1),
  kind,hand:event.hand==='left'?'left':'right',phrase:String(event.layerId||event.cue||event.lineGesture||'').slice(0,384),
  sourceMs:Number.isFinite(sourceMs)?sourceMs:null,sourceNowMs:finite(data.now_ms),
  packetIds:[...new Set([source?.packet,source?.supports_packet].filter(Number.isSafeInteger))],
  flow:source?.message_flow==null?null:String(source.message_flow).slice(0,128),
  role:String(event.sendRole||event.role||'').slice(0,32),progress:clamp(finite(event.runPosition,event.chordPosition??event.photoPosition??.5),0,1),
  lineValue:clamp(finite(event.lineValue,.5),0,1),
  cutoff:clamp(finite(audio?.tracks?.[event.track-1]?.profile?.cutoffHz,8000),80,20000),
  effects:recording?clamp(finite(activity.recordingEffectsGain),0,1)*clamp(finite(pianoParams?.output_fx_amount),0,1):0,
  filter:clamp(finite(audio?.trackColourAmounts?.[event.track-1]),0,1)};
}
export class PianoCirclePublisher{
 constructor({wall=()=>Date.now(),channelFactory=typeof BroadcastChannel==='undefined'?null:name=>new BroadcastChannel(name)}={}){
  this.wall=wall;this.sequence=0;this.owner=globalThis.crypto?.randomUUID?.()||String(Math.random());
  try{this.channel=channelFactory?.(PIANO_CIRCLE_CHANNEL);}catch{}
 }
 note(event,state,audio,activity){try{const note=pianoCircleNote(event,state,audio,this.wall(),activity);if(note)this.channel?.postMessage({...note,id:this.owner+'/'+ ++this.sequence});}catch{}}
 clear(track=null){try{this.channel?.postMessage({schema:'circle-piano-note-v1',type:'clear',track,at:this.wall()});}catch{}}
 close(){try{this.channel?.close();}catch{}}
}
