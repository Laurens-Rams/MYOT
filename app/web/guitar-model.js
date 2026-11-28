import {GUITAR_PERFORMANCE_DEFAULTS} from './guitar-performance-defaults.js';
import {SCALE_NOTES} from './piano-scales.js';
import {instagramFeedControl} from './instagram-activity-model.js';
export const GUITAR_DEFAULTS={...GUITAR_PERFORMANCE_DEFAULTS,wide_distance:false,far_note:24,near_note:96,guitar_zone:.5,range_tone:1,chop_division:'16n',chop_gate:.45,chop_fade:.25,build_s:3.5,gap_s:1.1,reset_s:1.2,quiet_release:.18,min_strength:.08,sweep_span:6,palm_mute:.65,sweep_wah:0,pick_slide:0,octave_shift:'original',distortion_style:'overdrive',distortion_mix:0,input:'instagram',gesture:'brush',direction:'low_to_high',response:.8,test_step:.18,test_decay:2,distance_amount:.7,register:48,chord_every:8,strum_ms:24,sample:'acoustic',volume:.65,brightness:.65,attack:.004,decay:1.8,dynamics:.6,double:.3,width:.65,harmony:.2,octave:.12,drive:.18,chop:.12,repeats:1,echo:.18,feedback:.28,space:.25,atmosphere:.08};
export const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,Number.isFinite(v)?v:lo));
// No held meter or repeated network poll can create another strike. Arm on
// the first snapshot, so selecting this instrument never replays an old swipe.
export class ScrollInput {
 constructor(){this.key=null;this.last=-Infinity;this.clock=-Infinity;this.intensity=0;}
 observe(data,eligible){
  const cue=instagramFeedControl(data,eligible,'instagram');
  const key=data?.stream_id,clock=data?.now_ms,matched=data?.instagram_feed?.matched_ms;
  this.intensity=cue.available?(cue.strength||0)/100:0;
  if(!eligible||!cue.available){this.key=null;return null;}
  if(key!==this.key||clock<this.clock){this.key=key;this.last=Number.isFinite(matched)?matched:-Infinity;this.clock=clock;return null;}
  this.clock=clock;
  if(!cue.on||!Number.isFinite(matched)||matched<=this.last)return null;
  this.last=matched;return {strength:this.intensity,id:key+':'+matched};
 }
}
// Phrase memory bridges brief receiver zeros; it never invents note triggers.
export class ScrollPhrase {
 constructor(){this.reset();}
 reset(){this.last=-Infinity;this.build=0;this.strength=0;}
 state(now,params={}){
  const p={...GUITAR_DEFAULTS,...params},age=(now-this.last)/1000;
  if(age>=p.gap_s+p.reset_s){this.build=0;this.strength=0;}
  return {active:age<=p.gap_s,build:this.build,strength:this.strength};
 }
 strike(strength,now,params={}){
  const p={...GUITAR_DEFAULTS,...params};this.state(now,p);
  if(strength<p.min_strength||now-this.last<65)return null;
  const gap=(now-this.last)/1000;
  if(gap<=p.gap_s)this.build=clamp(this.build+gap/p.build_s*(.7+.3*clamp(strength)));
  this.strength=Math.max(clamp(strength),this.strength*.92);
  this.last=now;return this.state(now,p);
 }
}
export function guitarPalette(music={},distance=.5,p=GUITAR_DEFAULTS,index=0,harmony=null){
 const scale=SCALE_NOTES[music.scale]||SCALE_NOTES.major,root=Number(music.root)||0;
 const pool=Array.from({length:70},(_,i)=>i+36).filter(n=>scale.includes(((n-root)%12+12)%12));
 const base=clamp(p.register+24*clamp(distance)*p.distance_amount,40,88);
 if(harmony?.tones?.length){
  const chord=pool.filter(n=>harmony.tones.includes(n%12));
  if(chord.length>=6){let start=chord.findIndex(n=>n>=base);start=clamp(start<0?chord.length-6:start,0,chord.length-6);return chord.slice(start,start+6);}
 }
 let start=pool.findIndex(n=>n>=base);if(start<0)start=pool.length-12;
 // A related four-chord path, advancing only on accepted strikes, never polls.
 const degree=p.chord_every>0?[0,3,5,4][Math.floor(index/p.chord_every)%4]:0;
 start=Math.min(pool.length-12,start+degree);
 return [0,4,6,7,9,11].map(step=>pool[Math.min(pool.length-1,start+step)]);
}
// Keep a broad guitar register in the middle. Only the end zones stretch
// towards the bass floor and high-string ceiling; existing notes never retune.
export function guitarDistanceProfile(distance,params={}){
 const p={...GUITAR_DEFAULTS,...params},d=clamp(distance),edge=(1-clamp(p.guitar_zone,.1,.8))/2;
 const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
 return p.wide_distance?{far:smooth((edge-d)/edge),near:smooth((d-(1-edge))/edge)}:{far:0,near:0};
}
export function guitarDistanceParams(params={},distance=.5){
 const p={...GUITAR_DEFAULTS,...params};if(!p.wide_distance)return p;
 const profile=guitarDistanceProfile(distance,p),far=profile.far*p.range_tone,near=profile.near*p.range_tone;
 const normalHigh=p.octave_shift==='down_two'?30:p.octave_shift==='down_one'?55:85;
 return {...p,range_highpass:normalHigh+(12-normalHigh)*far,brightness:clamp(p.brightness-.12*far+.4*near,-.5,1.1),
  attack:Math.max(p.attack,.025*near),width:p.width*(1-.5*far),harmony:p.harmony*(1-.35*far),octave:p.octave*(1-.65*far),distortion_mix:p.distortion_mix*(1-.3*near)};
}
export function guitarDistancePalette(music={},distance=.5,params={},index=0,harmony=null){
 const p={...GUITAR_DEFAULTS,...params},shift=({down_two:-24,down_one:-12})[p.octave_shift]||0;
 const middle=guitarPalette(music,.5,p,index,harmony).map(n=>n+shift),profile=guitarDistanceProfile(distance,p);
 if(!profile.far&&!profile.near)return middle;
 const scale=SCALE_NOTES[music.scale]||SCALE_NOTES.major,root=Number(music.root)||0;
 const allowed=n=>harmony?.tones?.length?harmony.tones.includes(n%12):scale.includes(((n-root)%12+12)%12);
 const pool=Array.from({length:97},(_,i)=>i+12).filter(allowed),indices=middle.map(n=>pool.indexOf(n));
 // The unchanged middle voicing is the anchor, including the shared chord.
 if(indices.some(i=>i<0))return middle;
 const low=indices[0],high=indices.at(-1);
 const farIndex=pool.findIndex(n=>n>=Math.min(p.far_note,middle[0]));
 const nearIndex=pool.findLastIndex(n=>n<=Math.max(p.near_note,middle.at(-1)));
 const move=Math.round((Math.max(0,farIndex)-low)*profile.far+(nearIndex-high)*profile.near);
 const bounded=clamp(move,-low,pool.length-1-high);
 return indices.map(i=>pool[i+bounded]);
}
export function planScroll(strength,index,params={},music={},distance=.5,expression={}){
 const p=guitarDistanceParams(params,distance),s=clamp(strength)**p.response,shift=({down_two:-24,down_one:-12})[p.octave_shift]||0;
 const notes=p.wide_distance?guitarDistancePalette(music,distance,p,index,expression.harmony).map(n=>n-shift):guitarPalette(music,distance,p,index,expression.harmony);
 let pos=Math.min(5,Math.floor(s*6));
 if(p.direction==='high_to_low'||p.direction==='alternate'&&index%2)pos=5-pos;
 let slots=p.gesture==='strum'?[0,1,2,3,4,5]:p.gesture==='brush'?[Math.min(pos,4),Math.min(pos,4)+1]:[pos];
 if(p.gesture==='strum'&&(p.direction==='high_to_low'||p.direction==='alternate'&&index%2))slots.reverse();
 const build=clamp(expression.build||0),sweeping=p.gesture==='sweep';
 if(sweeping){
  const count=1+Math.floor(build*(clamp(p.sweep_span,2,6)-1)+.001);
  const reverse=p.direction==='high_to_low'||p.direction==='alternate'&&index%2;
  // Contiguous strings, never a high-to-low wrap inside a stroke.
  const start=reverse?Math.max(count-1,pos):Math.min(6-count,pos);
  slots=Array.from({length:count},(_,i)=>start+(reverse?-i:i));pos=start;
 }
 const gain=(.72*(1-p.dynamics)+(.4+.5*s)*p.dynamics)/Math.sqrt(slots.length);
 const spacing=(sweeping?p.strum_ms*(1.6-.6*build):p.strum_ms)/1000;
 const hits=slots.map((slot,i)=>({note:notes[slot],slot,delay:i*spacing,gain:gain*(sweeping&&i===0?1.15:1),layer:'main'}));
 if(p.harmony>0){const slot=(pos+2)%6;hits.push({note:notes[slot],slot,delay:.015,gain:gain*p.harmony*.55,layer:'harmony'});}
 if(p.octave>0)hits.push({note:(notes[pos]+12+(p.wide_distance?shift:0)<=108?notes[pos]+12:notes[pos]),slot:pos,delay:.009,gain:gain*p.octave*.5,layer:'octave'});
 const beat=60/clamp(Number(music.bpm)||120,20,200);
 const count=Math.round(clamp(p.repeats,0,8)),step=Math.min(beat*({'8n':.5,'16n':.25,'32n':.125}[p.chop_division]||.25),2.4/Math.max(1,count));
 const answerAt=Math.max(step,hits.filter(h=>h.layer==='main').at(-1).delay+step*.5);
 for(let r=1;r<=count&&p.chop>0&&!expression.deferAnswers;r++)hits.push({note:notes[(pos+r)%6],slot:(pos+r)%6,delay:answerAt+step*(r-1),gain:(.65+.3*s)*p.chop*.8*(1-.85*p.chop_fade)**(r-1),duration:Math.max(.02,step*p.chop_gate),layer:'chop'});
 for(const hit of hits){hit.note+=shift;if(sweeping){hit.durationScale=1-p.palm_mute*(1-build)*.8;hit.wah=p.sweep_wah*(.3+.7*build);hit.slide=p.pick_slide*(.4+.6*build);}}
 return {hits,intensity:s,position:pos,build,slots,distance:clamp(distance),notes:notes.map(n=>n+shift)};
}
