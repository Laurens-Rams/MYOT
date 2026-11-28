// Gesture policy only: move Genie's allowed register, never supply a pitch.
// Count approaches and retreats separately so every second approach is direct.
export function resetMotion(track) {
  track.jumpCounts = [0, 0]; track.motionTarget = null;
  track.directTarget = null; track.pendingJump = false;
  track.jumpExpiresAt = -Infinity;
}
export function observeMotion(track, target) {
  const previous = track.motionTarget;
  track.motionTarget = target;
  if (Number.isFinite(track.directTarget) && Math.abs(target - track.directTarget) > .08) {
    track.directTarget = null; track.pendingJump = false;
  }
  if (previous == null || Math.abs(target - previous) < .35 - 1e-9) return false;
  const direction = target > previous ? 1 : 0;
  track.jumpCounts ??= [0, 0];
  if (++track.jumpCounts[direction] % 2 !== 0) return false;
  track.directTarget = target; track.pendingJump = true;
  return true;
}
export function motionLevel(track) {
  return Number.isFinite(track.directTarget) ? track.directTarget * 10 : track.level;
}
