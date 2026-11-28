// Observe the guitar's existing phrase memory and accepted string attacks.
export function guitarCircleStart(session,voice,track,now){
 if(voice.source!=='live')return;
 const memory=(session.params.gap_s??1.1)+(session.params.performance_mode==='transform'?session.params.transform_memory_s??8:session.params.reset_s??1.2);
 if(!voice.circlePhrase||now-(voice.circleLast??-Infinity)>memory)voice.circlePhrase=`guitar/${track}/${++session.circlePhraseSequence}`;
 voice.circleLast=now;
 const data=session.state?.wifi?.phones?.find(p=>p.id===session.state.devices?.find(d=>d.track===track-1)?.id)?.phone_activity;
 voice.circleSourceMs=data?.instagram_feed?.matched_ms??data?.now_ms;
}
export function guitarCircleNote(session,voice,track,event){
 if(!session.enabled||voice.source!=='live'||!voice.circlePhrase)return;
 const state=voice.transformAudio.state||{},delay=Math.max(0,event.time-session.ctx.currentTime);
 session.circleNotes?.note('guitar',{...event,track},session.state,{delay,phrase:voice.circlePhrase,part:event.part,
  trigger:event.part==='string'?'cue':'accompaniment',sourceMs:event.part==='string'?voice.circleSourceMs:null,
  sourceEndMs:event.part==='string'?voice.circleSourceMs+250:null,progress:state.build,chaos:state.chaos});
}
export function guitarCircleState(session,voice,track,state,now){
 if(voice.source!=='live')return;
 const phase=state.active?'playing':state.remaining>0?'paused':'ended';
 session.circleNotes?.state('guitar',track,session.state,{phrase:voice.circlePhrase||'',phase,stage:state.stage,
  strength:voice.input.intensity,progress:state.build,chaos:state.chaos,remaining:state.remaining},now);
}
