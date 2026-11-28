// The router supplies a one-second average every 250 ms. Comparing the rate
// with its recent baseline leaves headroom even above the old meter ceiling.
const BIN_MS=250;

export class WhatsAppCallTrace {
  constructor(kind){this.kind=kind;this.reset();}
  reset(){
    this.epoch=null;
    this.through=null;
    this.stream=null;
    this.baseline=null;
    this.current={valid:false};
    this.counters=null;
  }
  update(data,running){
    const bins=data?.bins||[],last=bins.at(-1)?.t,now=data?.now_ms;
    if(this.epoch!==data?.stream_id||(this.through!=null&&last<this.through)){
      this.reset();
      this.epoch=data?.stream_id;
    }
    const health=data?.capture_health;
    const counters=[health?.capture_drops,health?.clock_rejected,health?.intake?.discontinuities];
    const lost=this.counters?.some((previous,i)=>previous!=null&&counters[i]!=null&&previous!==counters[i]);
    this.counters=counters;
    if(!running||!this.epoch||!Number.isFinite(now)||!Number.isFinite(last)||last>now||now-last>1500||
        !['held','active','waiting'].includes(data.state)||health?.capture_ready===false||health?.error||
        health?.recovery_remaining_s>0||health?.stats_age_s>5||data.reader_recovery?.state==='recovering'||lost){
      if(Number.isFinite(last))this.through=last;
      this.baseline=null;this.stream=null;
      this.current={valid:false};
      return {points:[],current:this.current};
    }
    const points=[];
    if(last===this.through)return {points,current:this.current};
    for(const bin of bins){
      const t=bin.t, reading=bin[this.kind];
      if(!Number.isFinite(t)||t>now||(this.through!=null&&t<=this.through))continue;
      const breakBefore=this.stream==null||t-this.through!==BIN_MS||reading?.stream!==this.stream;
      this.through=t;
      if(bin.state==='unavailable'||reading?.valid!==true||reading.source!=='outgoing_'+this.kind+'_candidate'||
          reading.window_ms!==1000||!reading.stream||!Number.isFinite(reading.mbps)||reading.mbps<0){
        this.baseline=null;this.stream=null;
        this.current={t,valid:false,breakBefore:true};
      }else if(this.kind==='audio'){
        this.stream=reading.stream;
        // The quiet holds mostly sit below 13 kbit/s. Keep these bars small
        // and give the stronger one-second rates more space on the dial.
        const normalized=-Math.expm1(-((reading.mbps*1000/23)**4));
        this.current={t,valid:true,breakBefore,rawMbps:reading.mbps,normalized,value:normalized*100};
      }else{
        this.stream=reading.stream;
        if(breakBefore)this.baseline=reading.mbps;
        const difference=reading.mbps-this.baseline;
        const riseMbps=Math.max(0,difference);
        // Suppress small fluctuations in the drawing. The piano uses the
        // unscaled difference in Mbps and has its own adjustable threshold.
        const normalized=1-Math.exp(-Math.max(0,riseMbps-.08)/.65);
        const timeConstant=difference>0?.75:.25;
        this.baseline+=-Math.expm1(-BIN_MS/1000/timeConstant)*difference;
        this.current={t,valid:true,breakBefore,rawMbps:reading.mbps,riseMbps,normalized,value:normalized*100};
      }
      points.push(this.current);
    }
    return {points,current:this.current};
  }
}

export class CameraNoteTrigger {
  constructor(){this.meter=new WhatsAppCallTrace('video');this.threshold=null;this.armed=false;}
  update(data,enabled,threshold){
    const health=data?.capture_health;
    const healthy=health?.capture_ready===true&&Number.isFinite(health.capture_drops)&&
      Number.isFinite(health.stats_age_s)&&health.stats_age_s>=0;
    const previous=this.meter.through;
    const rebase=previous==null||this.meter.epoch!==data?.stream_id||threshold!==this.threshold||
      data?.bins?.at(-1)?.t<previous;
    this.threshold=threshold;
    const {points,current}=this.meter.update(data,enabled&&healthy&&Number.isFinite(threshold)&&threshold>0);
    if(!current.valid||rebase)this.armed=false;
    if(!current.valid)return null;
    // Attach and retune at the present reading, without playing the backlog.
    const incoming=rebase?[current]:points;
    let onset=null;
    for(const point of incoming){
      if(!point.valid||point.breakBefore){this.armed=false;onset=null;}
      if(!point.valid)continue;
      if(point.riseMbps<threshold*.5)this.armed=true;
      if(this.armed&&point.riseMbps>=threshold){
        this.armed=false;
        if(!rebase&&data.now_ms-point.t<=750)onset=point;
      }
    }
    return onset;
  }
}
