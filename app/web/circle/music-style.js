export const MUSIC_COLOURS={piano:'#ffffff',synth:'#c8c5ed',guitar:'#edc8d5',kick:'#ff9866',hat:'#72edff',snare:'#ff79c5',clap:'#ba98ff',tom:'#669eff',rim:'#c1ee70',cymbal:'#ffda68',bass:'#ac8aff',texture:'#70caba'};
export const musicInstrument=n=>n.instrument||'piano';
export function musicColour(n){return n.kind==='video'?'#ff6472':MUSIC_COLOURS[n.instrument==='drums'?n.part:n.instrument||'piano']||MUSIC_COLOURS.texture;}
export function musicWeight(n){return n.trigger==='accompaniment'?.36:1;}
export function musicRgb(n){const c=musicColour(n);return [1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255);}
export function drumLife(n){return ({hat:.22,rim:.27,snare:.4,clap:.34,tom:.5,kick:.58,cymbal:.7,bass:.65,texture:.4})[n.part]||.35;}
