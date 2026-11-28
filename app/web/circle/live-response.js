export const AIRFIELD_POLL_MS = 150;
export const LIVE_CATCHUP_MS = 64;

// Count request/processing time inside the healthy polling interval. Call only
// after the previous read finishes: no overlapping reads or catch-up queue.
// Slow/unavailable feeds keep a full retry pause instead of retrying immediately.
export function livePollWait(interval, elapsed) {
  return interval >= 500 ? interval : Math.max(25, interval - Math.max(0, elapsed));
}
