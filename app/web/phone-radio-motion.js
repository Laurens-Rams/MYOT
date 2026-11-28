import {MovementGate,trackingSettings} from './tracking-settings.js';
import {MOTION_RATE_OFF} from './motion-rate-gate.js';
import {MotionTrend,validMotionChains} from './motion-trend.js';
import {MotionRateScale,MOTION_RANGE_MIN} from './motion-rate-scale.js';
import {MotionRateGuard} from './motion-rate-guard.js';
import {LateralBalance,orientedMovementSettings} from './wifi-movement.js';
// Presentation controls only. Freshness remains separate from a held visual value.
const finite = Number.isFinite;
const limit = .6, bridgeMs = 1200;
export function motionLevel(value,maximum=MOTION_RANGE_MIN){
  return finite(value)?Math.max(0,Math.min(1,(value-MOTION_RATE_OFF)/(maximum-MOTION_RATE_OFF))):null;
}
export function rateColour(value,maximum=MOTION_RANGE_MIN) {
  if (!finite(value) || value < 0) return '#68727b';
  const full=finite(maximum)&&maximum>MOTION_RATE_OFF?maximum:MOTION_RANGE_MIN;
  const ratio = motionLevel(value,full), colours = [[51,126,123],[206,160,66],[211,103,84]];
  const part = ratio <= .5 ? 0 : 1, t = ratio <= .5 ? ratio*2 : (ratio-.5)*2;
  return `rgb(${colours[part].map((v,i)=>Math.round(v+(colours[part+1][i]-v)*t)).join(',')})`;
}

export class PhoneRadioMotion {
  constructor() { this.reset(); }
  reset() {
    this.key = this.at = this.rateAt = null;
    this.x = this.rate = this.rawRate = null;
    this.deadline = this.rateSeen = -Infinity;
    this.live = this.connected = this.hasCurrentRate = false;
    this.active = false;this.gate=new MovementGate();this.trackingKey=null;this.candidateRate=null;
    this.lateral = new LateralBalance();
    this.csiBalance=null;this.csiDeadline=-Infinity;this.csiAt=null;
    this.scale = new MotionRateScale();
    this.guard = new MotionRateGuard();this.trend=new MotionTrend();this.guarded=false;this.trendRate=null;this.fastRate=0;
  }
  update(phone, live, now = performance.now(), flipped = false) {
    const key = phone ? `${phone.id}|${phone.association_epoch}|${phone.reception_resets}` : null;
    if (key !== this.key) { this.reset(); this.key = key; }
    const m = phone?.motion || {};
    const tuning=trackingSettings(phone?.movement_settings),tuningKey=JSON.stringify(tuning);
    if(tuningKey!==this.trackingKey){this.trackingKey=tuningKey;this.tuning=tuning;this.trend.reset();this.gate.reset();this.active=false;}
    this.connected = !!(live && phone?.associated);
    const csi=phone?.csi_spatial;
    const csiFresh=this.connected&&csi?.state==='active'&&csi.horizontal===true
      &&finite(csi.at)&&finite(csi.age_s)&&csi.age_s>=0&&csi.age_s<=limit
      &&finite(csi.x)&&csi.x>=0&&csi.x<=1;
    if(csiFresh){
      const deadline=now+(limit-csi.age_s)*1000;
      this.csiDeadline=csi.at!==this.csiAt?deadline:Math.min(this.csiDeadline,deadline);
      this.csiAt=csi.at;this.csiBalance=csi.x;
    }else{this.csiBalance=null;this.csiDeadline=-Infinity;}
    const fresh = !!(this.connected && m.state === 'fresh' && finite(m.age_s) && m.age_s >= 0 && m.age_s <= limit);
    // Fresh chains supply the robust trend even when the old derivative is
    // warming up. Without chains, legacy handover payloads use their direct
    // rate; a present-but-null direct value never falls back to an older slope.
    const measured = 'direct_rate_db_s' in m ? m.direct_rate_db_s : m.pattern_rate_db_s;
    const raw = finite(measured) && measured >= 0 ? measured : null;
    const isNew = finite(m.at) && (this.at === null || m.at > this.at);
    if (isNew) {
      // A missed poll/derivative warm-up does not reset the visual to a new extreme.
      if (finite(m.x_db)) {
        this.lateral.update(m.x_db,m.at,orientedMovementSettings(phone?.movement_settings,flipped));
        this.x=this.lateral.x;
      }
      if (fresh && (raw !== null||validMotionChains(m.chains_dbm))) {
        if (now-this.rateSeen>bridgeMs) this.active=false;
        const checked=this.guard.observe(raw??0,m.chains_dbm,m.at);
        this.guarded=checked.guarded;
        if(checked.guarded)this.trend.reset();
        const estimate=checked.guarded?{rate:0,trend:0,fast:0}:validMotionChains(m.chains_dbm)
          ?this.trend.observe(m.chains_dbm,m.at,tuning.speed_window_s):{rate:checked.rate,trend:checked.rate,fast:0};
        this.hasCurrentRate=!!estimate;
        this.rawRate=raw;this.trendRate=estimate?.trend??null;this.fastRate=estimate?.fast??0;
        if(estimate){
          this.candidateRate=tuning.speed_fast?estimate.rate:estimate.trend;
          if(checked.guarded)this.gate.reset();
          this.rate = this.gate.observe(this.candidateRate,m.at,tuning);
          this.active = this.rate>0;
          this.scale.observe(this.rate,m.at);
          this.rateAt = m.at; this.rateSeen = now-m.age_s*1000;
        }
      }else if(isNew){
        this.hasCurrentRate=false;
      }
      this.at = m.at;
    }
    if (!this.connected) {this.active=false;this.trend.reset();this.gate.reset();}
    if (!fresh || raw===null) this.scale.pause();
    if (!fresh) this.guard.reset();
    const deadline = fresh ? now+Math.max(0,limit-m.age_s)*1000 : now;
    // Re-reading one cached snapshot cannot extend its lifetime.
    this.deadline = isNew ? deadline : Math.min(this.deadline,deadline);
    this.live = fresh;
    if(!fresh)this.hasCurrentRate=false;
    return this.view(now);
  }
  view(now = performance.now()) {
    const fresh = this.live && now<=this.deadline;
    const rateFresh = fresh && this.hasCurrentRate;
    const age = Math.max(0,now-this.rateSeen);
    const status = this.rate===null ? 'unavailable' : rateFresh ? 'live'
      : this.connected && age<=bridgeMs ? 'brief-gap' : 'held';
    const maximum=this.scale.maximum;
    const level=motionLevel(this.rate,maximum);
    return {fresh, rateFresh, connected:this.connected, status, rate:this.rate, rawRate:this.rawRate, active:this.active,
      maximum,level,candidateRate:this.candidateRate,burst:this.gate.burst,gateReason:this.guarded?'Whole-link jump rejected':this.gate.reason,trackingSettings:this.tuning,sourceAt:this.at,guarded:this.guarded,trendRate:this.trendRate,fastRate:this.fastRate,at:this.rateAt,deadline:this.deadline,identity:this.key,
      // Qualified radio trend, or adaptive colour level, only while fresh.
      controlRate:rateFresh ? this.rate : null,
      controlLevel:rateFresh ? level : null,
      x:this.x, colour:rateColour(this.rate,maximum),
      balance:fresh&&now<=this.csiDeadline&&this.csiBalance!==null?this.csiBalance:this.lateral.balance??null,
      positionSource:fresh&&now<=this.csiDeadline&&this.csiBalance!==null?'csi-fingerprint':'antenna-strength',
      movementSettings:this.lateral.settings,
      outside:this.lateral.outside??false};
  }
}
