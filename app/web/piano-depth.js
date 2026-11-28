/* Musical depth from normalized closeness, not physical metres or HRTF audio. */
const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, low, high, fallback) => Math.max(low, Math.min(high, finite(value, fallback)));
const mix = (from, to, amount) => from + (to - from) * amount;
export const DEPTH_DEFAULTS = Object.freeze({depth_amount: 0.85, far_gain: 0.65, far_cutoff: 2200, far_clarity: 0});

export function depthProfile(closeness = 1, params = {}) {
  const near = clamp(closeness, 0, 1, 1);
  const amount = clamp(params.depth_amount, 0, 1, DEPTH_DEFAULTS.depth_amount);
  const farGain = clamp(params.far_gain, 0.1, 1, DEPTH_DEFAULTS.far_gain);
  const brightness = clamp(params.brightness, 0, 1, 0.6);
  const baseCutoff = 1800 + 10000 * brightness;
  const farCutoff = Math.min(baseCutoff, clamp(params.far_cutoff, 500, 8000, DEPTH_DEFAULTS.far_cutoff));
  // Preserve the selected sound at the near end. Most recession happens in
  // the lower half, without a discontinuity at the midpoint.
  const far = (1 - near) ** 2;
  const depth = far * amount;
  const claritySetting = clamp(params.far_clarity, 0, 1, 0);
  const clarity = far * claritySetting;
  return {
    closeness: near, amount, clarity,
    // Distance should colour a present instrument, not multiply the selected
    // Far level by another large fade. Leave loudness mainly to that control.
    directGain: mix(1, mix(.9, 1, claritySetting), depth),
    roomSend: mix(1, mix(1.12, .7, claritySetting), depth),
    levelGain: mix(1, farGain, depth),
    cutoffHz: amount === 0 ? baseCutoff : baseCutoff * Math.pow(farCutoff / baseCutoff, depth),
    attackExtra: 0.035 * depth * (1 - .7 * claritySetting),
  };
}
