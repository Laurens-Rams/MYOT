const clamp=(v,a,b,d)=>Number.isFinite(v)?Math.max(a,Math.min(b,v)):d;
export function shakeSettings(p={}){return {soundMinimum:clamp(p.soundMinimum,0,1,.15),shakerLevel:clamp(p.shakerLevel,0,2,1),shakerDivision:p.shakerDivision===.5?.5:.25,enabled:p.enabled!==false,largerOnly:p.largerOnly!==false,pianoMode:p.pianoMode==='chord'?'chord':'wheel',pianoGlide:clamp(p.pianoGlide,.08,1.8,.55),pianoTouch:clamp(p.pianoTouch,0,.4,0),mode:p.mode==='swell'?'swell':'bend',bend:clamp(p.bend,-12,12,5),rise:clamp(p.rise,.05,1,.2),amount:clamp(p.amount,0,1,.8),hold:clamp(p.hold,.3,8,2.4),release:clamp(p.release,.2,6,2),division:[.25,.5,.75,1].includes(p.division)?p.division:.5,tone:clamp(p.tone,0,1,.65),feedback:clamp(p.feedback,0,.65,.36),space:clamp(p.space,0,1,.35)};}

// A small-movement cutoff on the already accepted visual signal, not another detector.
export const shakeSoundMinimum=p=>p.largerOnly===false?0:clamp(p.soundMinimum,0,1,.15);
