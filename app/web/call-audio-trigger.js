// One-second outgoing UDP payload rate in decimal kbit/s, from the call meter.
export function outgoingCallAudio(bin){
  const a=bin?.audio;
  if(bin?.state==='unavailable'||a?.valid!==true||a.source!=='outgoing_audio_candidate'||
    a.window_ms!==1000||!a.stream||!Number.isFinite(a.mbps)||a.mbps<0)return null;
  return a.mbps*1000;
}

// A pair consists of successive 250 ms decisions on the same qualified stream.
export function audioPair(a,b){
  if(!a||!b||b.epoch!==a.epoch||!b.audioStream||a.audioStream!==b.audioStream||
    b.sourceMs-a.sourceMs!==250||![a.audio,b.audio].every(Number.isFinite))return null;
  return {low:Math.min(a.audio,b.audio),high:Math.max(a.audio,b.audio)};
}

export class CallAudioTrigger {
  constructor(){this.clear();}
  clear(){this.previous=null;this.armed=false;}
  read(row,threshold){
    if(this.previous&&row&&row.epoch===this.previous.epoch&&row.sourceMs===this.previous.sourceMs)return false;
    const pair=audioPair(this.previous,row);
    this.previous=row;
    if(!pair){this.armed=false;return false;}
    if(pair.high<threshold)this.armed=true;
    if(!this.armed||pair.low<threshold)return false;
    this.armed=false;
    return true;
  }
}

// Polls can deliver several new meter bins together. Evaluate them in order,
// keeping at most one recent attack for playback and never replaying history.
export class LiveCallAudioTrigger {
  constructor(){this.gate=new CallAudioTrigger();this.clear();}
  clear(){this.gate.clear();this.through=null;this.counters=null;}
  update(data,enabled,threshold){
    const health=data?.capture_health, bins=data?.bins;
    const last=bins?.at(-1)?.t, now=data?.now_ms;
    if(!Number.isFinite(last)||!Number.isFinite(now)){this.clear();return null;}
    const previous=this.through;
    this.through=last;
    const counters=[health?.capture_drops,health?.clock_rejected,health?.intake?.discontinuities];
    const discontinuity=this.counters?.some((v,i)=>v!=null&&counters[i]!=null&&v!==counters[i]);
    this.counters=counters;
    if(!enabled||!data.stream_id||health?.capture_ready!==true||!Number.isFinite(health.capture_drops)||
      !Number.isFinite(health.stats_age_s)||health.stats_age_s<0||health.stats_age_s>5||
      health.error||health.recovery_remaining_s>0||discontinuity||last>now||now-last>1000||(previous!=null&&last<previous)){
      this.gate.clear();return null;
    }
    if(last===previous)return null;
    let onset=null;
    let first=bins.length-1;
    while(first>0&&previous!=null&&bins[first-1].t>previous&&now-bins[first-1].t<=1000)first--;
    for(let i=first;i<bins.length;i++){
      const bin=bins[i], audio=outgoingCallAudio(bin);
      const row=audio==null?null:{epoch:data.stream_id,sourceMs:bin.t,audioStream:bin.audio.stream,audio};
      if(this.gate.read(row,threshold)&&now-bin.t<=750)onset=bin.t;
      if(audio==null)onset=null;
    }
    return onset;
  }
}
