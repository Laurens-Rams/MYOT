// Bounded, in-memory rendering counters. No phone contents or background timer.
// Keep a brief freeze visible after the rolling FPS average has recovered.
export class FrameHealth {
 constructor(){this.last=null;this.peak=0;this.workPeak=0;this.pollPeak=0;this.stalls=0;this.lastStall=null;this.lastStallMs=0;this.lastWork=0;this.backlog=0;this.stallWork=0;this.stallBacklog=0;}
 frame(now,backlog=0){
  this.backlog=backlog;
  if(this.last!==null){const gap=Math.max(0,now-this.last);this.peak=Math.max(this.peak,gap);if(gap>100){this.stalls++;this.lastStall=now;this.lastStallMs=gap;this.stallWork=this.lastWork;this.stallBacklog=backlog;}}
  this.last=now;
 }
 work(ms){if(Number.isFinite(ms)){this.lastWork=ms;this.workPeak=Math.max(this.workPeak,ms);}}
 poll(ms){if(Number.isFinite(ms))this.pollPeak=Math.max(this.pollPeak,ms);}
 read(now){return {framePeakMs:this.peak.toFixed(1),workPeakMs:this.workPeak.toFixed(1),pollPeakMs:this.pollPeak.toFixed(1),stallCount:String(this.stalls),lastStallMs:this.lastStallMs.toFixed(1),lastStallAge:this.lastStall===null?'none':((now-this.lastStall)/1000).toFixed(1),packetBacklog:String(this.backlog),lastStallWorkMs:this.stallWork.toFixed(1),lastStallBacklog:String(this.stallBacklog)};}
}
export function performanceReading(s){
 if(!(Number(s.frames)>1&&Number(s.fps)>0&&Number.isFinite(Number(s.fps))))return 'Waiting for frame measurements';
 const current=Math.round(Number(s.fps))+' fps · '+s.packetBacklog+' packets waiting';
 if(!Number(s.stallCount))return current+' · 0 frame gaps over 100 ms';
 return current+' · Last gap '+Math.round(Number(s.lastStallMs))+' ms, '+Math.round(Number(s.lastStallAge))+' s ago · Previous draw '+s.lastStallWorkMs+' ms · '+s.lastStallBacklog+' packets waiting at that sample';
}
