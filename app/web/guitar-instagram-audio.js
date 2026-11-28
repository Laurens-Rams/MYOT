import {GuitarTransformAudio} from './guitar-transform-audio.js';
import {transformMix} from './guitar-transform-model.js';
import {instagramGuitarPhrase} from './guitar-instagram-model.js';
export class InstagramGuitarAudio extends GuitarTransformAudio {
 playAction(type,p,music,harmony,distance,settings,variation=0,at=this.ctx.currentTime+.006){
  const hits=instagramGuitarPhrase(type,music,harmony,distance,variation);if(!hits.length)return [];
  // This is a separate finished voice: it never changes a scroll's build,
  // reply queue, gain envelope, phrase memory or chord-advance counter.
  // Action accents have their own calibrated output level. This is after the
  // amp character, so stronger accents do not increase the scroll distortion.
  this.set({...p,volume:(p.volume??.5)*settings.level*2},transformMix(0,distance,p),music.bpm);
  if(type==='typing')for(const v of this.voices)if(v.action==='typing'&&v.start>this.ctx.currentTime)this.release(v,this.ctx.currentTime);
  this.open(at);
  for(const h of hits){
   const gain=h.gain*(['receive','share'].includes(type)?.5:1);
   this.voice(this.bank.note(h.note),at+h.delay,this.pick,gain,{duration:h.duration,pan:h.pan});
   const newest=[...this.voices].at(-1);if(newest)newest.action=type;
   if(this.state.heavy>.001)this.voice(this.bank.note(h.note),at+h.delay+.009,this.power,gain*.65,{duration:h.duration,pan:-h.pan});
   this.visualNote({...h,time:at+h.delay,velocity:h.gain,part:`instagram-${type}`});
  }
  // Schedule the ending without cancelling the attack just scheduled by open().
  // Calling the ordinary live pause handler at that same future instant would
  // hold the gate at zero and leave only an echo after the notes had finished.
  const end=Math.max(at,...[...this.voices].filter(v=>!v.released).map(v=>v.end));
  this.finishing=true;this.finishAt=end+.65;this.gate.gain.setValueAtTime(1,end+.15);this.gate.gain.linearRampToValueAtTime(0,this.finishAt);
  return hits;
 }
}
