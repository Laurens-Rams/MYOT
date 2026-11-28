// Native drums have less mixer headroom than the browser Piano/Guitar voices.
export const VOLUME_MAX={piano:2,guitar:2,drums:1.2};
export const drumVolume=value=>Number.isFinite(value)?Math.max(0,Math.min(VOLUME_MAX.drums,value)):0;
