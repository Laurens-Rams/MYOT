// Adapt the range, never the measured rate. Advance only on qualified readings.
// A minimum range and 25% headroom stop small/new peaks normalising to red.
export const MOTION_RANGE_MIN=30;
export const MOTION_RANGE_HEADROOM=1.25;
const HOLD_S=2, HALF_LIFE_S=6, MAX_CONTIGUOUS_S=.6;
export class MotionRateScale {
  constructor() {
    this.maximum=MOTION_RANGE_MIN;
    this.at=null;
    this.hold=0;
  }
  pause() { this.at=null; }
  observe(rate,at) {
    if(!Number.isFinite(rate)||rate<0||!Number.isFinite(at)||
       (this.at!==null&&at<=this.at))return this.maximum;
    const elapsed=this.at===null?0:at-this.at;
    const dt=elapsed<=MAX_CONTIGUOUS_S?elapsed:0;
    this.at=at;
    const target=rate*MOTION_RANGE_HEADROOM;
    if(target>=this.maximum){
      this.maximum=target;
      this.hold=HOLD_S;
    }else{
      const release=Math.max(0,dt-this.hold);
      this.hold=Math.max(0,this.hold-dt);
      const decayed=this.maximum*Math.pow(.5,release/HALF_LIFE_S);
      this.maximum=Math.max(MOTION_RANGE_MIN,target,decayed);
      if(target>=this.maximum)this.hold=HOLD_S;
    }
    return this.maximum;
  }
}
