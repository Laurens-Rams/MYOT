// A causal traffic control signal. No still/moving classifier or future samples.
export const defaults = Object.freeze({ quietMbps: 0.6, fullMbps: 2.1, rise: 0.35, fall: 0.9, changeMix: 0.15 });
const clamp = x => Math.max(0, Math.min(1, x));
export class VideoSignal {
  constructor(settings = {}) { this.configure(settings); this.reset(); }
  configure(settings = {}) {
    const p = {...defaults, ...settings};
    if (!Object.values(p).every(Number.isFinite) || p.quietMbps < 0 || p.fullMbps <= p.quietMbps + 0.000001 ||
        p.rise < 0.05 || p.fall < 0.05 || p.changeMix < 0 || p.changeMix > 0.5) throw new Error('Invalid signal settings');
    this.settings = p;
  }
  reset() { this.recent = []; this.slow = null; this.value = 0; this.valid = false; }
  update(mbps, dt = 0.25, valid = true) {
    if (!valid || !Number.isFinite(mbps) || mbps < 0 || !Number.isFinite(dt) || dt <= 0 || dt > 2) {
      this.reset(); return {value:null, normalized:null, valid:false, rawMbps:null};
    }
    const p = this.settings;
    this.recent.push(mbps); if (this.recent.length > 3) this.recent.shift();
    const ordered = [...this.recent].sort((a,b) => a-b);
    // Wait for three observed samples; avoid treating startup as measured zero.
    if (ordered.length < 3) return {value:null, normalized:null, valid:false, rawMbps:mbps};
    const clean = ordered[1], span = p.fullMbps - p.quietMbps;
    if (this.slow === null) this.slow = clean;
    const level = clamp((clean - p.quietMbps) / span);
    // Positive departures add a small accent. A fall cannot create a new peak.
    const change = clamp((clean - this.slow) / span);
    const target = clamp(level + p.changeMix * change);
    this.slow += (1 - Math.exp(-dt / 1.5)) * (clean - this.slow);
    const tau = target > this.value ? p.rise : p.fall;
    this.value += (1 - Math.exp(-dt / tau)) * (target - this.value);
    this.value = clamp(this.value); this.valid = true;
    return {value:this.value*100, normalized:this.value, valid:true, rawMbps:mbps, cleanMbps:clean, target:target*100};
  }
}
