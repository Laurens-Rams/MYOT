// Presentation only. Nothing here advances a musical clock or changes its tempo.
export const CIRCLE_ORIGIN='http://127.0.0.1:61358';
export const CLOCK_MESSAGE='airfield-visual-clock-v1';
export function validClock(value) {
  return value && Number.isFinite(value.bpm) && value.bpm>=20 && value.bpm<=300 &&
    Number.isFinite(value.origin) && Math.abs(value.origin)<1e15 &&
    ['music','tempo'].includes(value.source);
}
export class BeatGate {
  constructor(){this.key=null;}
  read(clock,now=Date.now()) {
    if(!this.clock || this.clock.bpm!==clock.bpm || this.clock.source!==clock.source ||
        Math.abs(this.clock.origin-clock.origin)>8)this.clock={...clock};
    clock=this.clock;
    const interval=30000/clock.bpm;
    const step=Math.floor((now-clock.origin)/interval+1e-7);
    return {key:clock.source+'/'+step,step,interval,
      next:clock.origin+(step+1)*interval};
  }
  take(clock,now=Date.now()) {
    const frame=this.read(clock,now);
    if(frame.key===this.key)return false;
    this.key=frame.key;return true;
  }
}

export function musicalVisualClock({drums,piano,sharedClock=null,playing=true,bpm=125,wall=Date.now(),now=performance.now()/1000}) {
  if(sharedClock?.bpm!=null)return sharedClock.visual(wall,now,playing);
  const offset=wall-now*1000;
  if(piano?.enabled) {
    const clock=piano.clock;
    const rate=clock.settings?.rhythm?.bpm;
    const origin=clock.settings?.jazz && clock.jam?.anchor!==null
      ? clock.jam?.timeFor(0) : clock.nextBeat-clock.gridStep*clock.interval;
    if(Number.isFinite(rate)&&Number.isFinite(origin))return {bpm:rate,origin:offset+origin*1000,source:'music'};
  }
  if(drums?.enabled && !drums.voiceOnly && Number.isFinite(drums.anchor) &&
      Number.isFinite(drums.beat) && Number.isFinite(drums.bpm)) {
    // Read the existing anchor without calling timing(), which advances that clock.
    return {bpm:drums.bpm,origin:offset+(drums.anchor-drums.beat*60/drums.bpm)*1000,source:'music'};
  }
  return {bpm:Number.isFinite(bpm)?bpm:125,origin:0,source:'tempo'};
}

// Explicitly opened circle windows receive only tempo/phase. No phone data, tokens,
// commands or audio ownership messages cross this channel.
export class VisualBeatHost {
  constructor(readClock,{win=window,wall=()=>Date.now()}={}) {
    Object.assign(this,{readClock,win,wall});this.clients=new Set();this.gate=new BeatGate();
    this.onMessage=event=>{
      if(event.origin===CIRCLE_ORIGIN && this.clients.has(event.source) &&
          event.data?.type==='circle-clock-subscribe')this.publish();
    };
    win.addEventListener('message',this.onMessage);
    this.timer=setInterval(()=>this.publish(),120);
  }
  clock(){return this.readClock();}
  ready(){return this.gate.take(this.clock(),this.wall());}
  remaining(){const now=this.wall();return Math.max(1,this.gate.read(this.clock(),now).next-now);}
  openCircle(){
    const view=this.win.open(CIRCLE_ORIGIN+'/#airfield','airfield-live-circle');
    if(view)this.clients.add(view);
  }
  publish(){
    const clock=this.clock();if(!validClock(clock))return;
    const value={type:CLOCK_MESSAGE,...clock,sent:this.wall()};
    for(const client of this.clients) {
      if(client.closed)this.clients.delete(client);
      else client.postMessage(value,CIRCLE_ORIGIN);
    }
  }
  destroy(){clearInterval(this.timer);this.win.removeEventListener('message',this.onMessage);this.clients.clear();}
}
