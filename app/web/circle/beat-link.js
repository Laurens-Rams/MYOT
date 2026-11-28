import {BeatGate,CLOCK_MESSAGE,validClock} from '../visual-beat.js';
const AIRFIELD_ORIGIN='http://127.0.0.1:61320';
export function indicatorBeatPulse(clock,now,length=.7){
  const beat=60000/clock.bpm;
  const phase=((now-clock.origin)%beat+beat)%beat;
  const duration=beat*Math.max(.2,Math.min(.95,Number.isFinite(length)?length:.7));
  // Brief soft attack, then a long release: visible grain movement, not a flash.
  const attack=duration*.16;
  if(phase>=duration)return 0;
  return phase<attack ? .5-.5*Math.cos(Math.PI*phase/attack)
    : .5+.5*Math.cos(Math.PI*(phase-attack)/(duration-attack));
}
export class CircleBeat {
  constructor({win=window,wall=()=>Date.now()}={}) {
    Object.assign(this,{win,wall});this.gate=new BeatGate();this.received=-Infinity;
    this.tempoReceived=-Infinity;this.lastBpm=125;
  }

  observeTempo(value){
    if(value?.schema!=='airfield-shared-tempo-v1' ||
        !validClock({bpm:value.bpm,origin:0,source:'tempo'})){
      this.tempoReceived=-Infinity;return;
    }
    this.tempo={bpm:value.bpm,origin:Number.isFinite(value.origin)?value.origin:0,source:value.source==='music'?'music':'tempo'};
    this.tempoReceived=this.wall();this.lastBpm=value.bpm;
  }
  tempoLinked(){return this.wall()-this.tempoReceived<2500;}
  linked(){return this.wall()-this.received<2500;}
  clock(){
    // A fresh live phase takes priority over the slower observer snapshot.
    if(this.linked())return this.remote;
    return this.tempoLinked()?this.tempo:{bpm:this.lastBpm,origin:0,source:'tempo'};
  }
  take(){return this.gate.take(this.clock(),this.wall());}
  pulse(length=.7){return indicatorBeatPulse(this.clock(),this.wall(),length);}
  label(){
    const clock=this.clock();
    return clock.bpm+' BPM · ½ beat · '+Math.round(30000/clock.bpm)+' ms · '+
      (clock.source==='music'?'Mind Your Own Traffic music clock':this.tempoLinked()?'Mind Your Own Traffic tempo':
        this.linked()?'shared tempo grid':this.tempo?'last Mind Your Own Traffic tempo · link lost':
        this.remote?'clock link lost':'tempo grid');
  }
}
