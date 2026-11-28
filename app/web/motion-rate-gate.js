// Gate for the short robust trend, tuned against two still records and the later swipe capture.
// This is a control threshold, not a physical movement classifier.
export const MOTION_RATE_ON = 7;
export const MOTION_RATE_OFF = 3;
export const MOTION_RATE_FULL = 10;
export function gateMotionRate(raw, active = false) {
  if (!Number.isFinite(raw) || raw < 0) return null;
  return (active ? raw > MOTION_RATE_OFF : raw >= MOTION_RATE_ON) ? raw : 0;
}
