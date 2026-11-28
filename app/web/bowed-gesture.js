import {HarmonicGesture,musicFor,sharedHarmony} from './harmonic-structure.js';
import {fieldVoicing} from './synth-field-gesture.js';
import {SCALE_NOTES} from './piano-scales.js';
import {ResonatorEnvelope} from './drum-resonator.js';
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const pc=n=>((n%12)+12)%12;
export function bowedNotes(music,stage,position,params={},chord=[]){
 const min=clamp(Math.round(params.note_min??64),48,88),max=clamp(Math.round(params.note_max??81),min+1,96);
 const scale=new Set((SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic).map(n=>pc(n+(music.root||0))));
 const given=chord.filter(n=>scale.has(pc(n)));
 const harmony=new Set((given.length?given:fieldVoicing(music,stage,Math.round(clamp(position)*8))).map(pc));
 const all=Array.from({length:max-min+1},(_,i)=>min+i).filter(n=>scale.has(pc(n)));
 const tones=all.filter(n=>harmony.has(pc(n))),pool=tones.length?tones:all;
 if(!pool.length)return [];
 const target=min+(max-min)*clamp(position),nearest=(list,x)=>list.reduce((a,b)=>Math.abs(b-x)<Math.abs(a-x)?b:a,list[0]);
 const main=nearest(pool,target);
 const below=pool.filter(n=>n<=main-3&&n>=main-9);
 return below.length?[main,nearest(below,main-7)]:[main];
}
export class BowedGesture {
 constructor(now=0){this.started=now;this.reset(now);}
 reset(now){this.traffic=new HarmonicGesture(now);this.last=-Infinity;this.notes=[];this.position=null;this.motionAt=null;this.motionKey=null;this.envelope=new ResonatorEnvelope();this.active=false;this.key=null;}
 observe({state,track=1,position=.5,sample,reading,now,params={},chord=[]}){
  const music=musicFor(state,track),key=JSON.stringify([music.root,music.scale,params.bow_input,params.note_min,params.note_max]);
  if(this.key!==null&&this.key!==key)this.reset(now);
  this.key=key;let trigger=false,strength=0,movementGain=1,sustain=false,movementOnset=false;
  if(params.bow_input==='movement'){
   if(reading?.key!=null&&this.motionKey!==reading.key){this.envelope=new ResonatorEnvelope();this.motionAt=null;this.active=false;this.last=-Infinity;this.notes=[];this.position=null;this.motionKey=reading.key;}
   const fresh=reading?.ready&&now*1000<reading.until&&Number.isFinite(reading.at)&&Number.isFinite(reading.rate)&&(this.motionAt===null||reading.at>=this.motionAt);
   const newer=fresh&&(this.motionAt===null||reading.at>this.motionAt);
   const input=fresh?clamp((reading.rate-3)/17):null,previous=this.envelope.level;
   movementGain=this.envelope.update(input,{threshold:params.movement_threshold??.35,attack:params.movement_attack_s??.7,decay:params.movement_decay_s??3},now*1000);
   const drawing=fresh&&input>(params.movement_threshold??.35);
   trigger=drawing&&movementGain>0&&(newer||!this.active||!this.notes.length);
   movementOnset=trigger&&(!this.active||previous<=0);
   if(fresh)this.motionAt=reading.at;
   strength=drawing?input:0;
   sustain=movementGain>0&&this.active;
   if(trigger)this.active=true;
   if(movementGain<=0)this.active=false;
  }else{
   const previous=this.traffic.identity,pulse=this.traffic.take(sample,now,{gap:0});
   if(previous!==null&&previous!==this.traffic.identity){this.last=-Infinity;this.notes=[];}
   trigger=!!pulse;strength=pulse?clamp(Math.sqrt(pulse.bytes/(params.burst_reference??16000))):0;
  }
  const onset=params.bow_input==='movement'?movementOnset:trigger&&now-this.last>(params.burst_gap_ms??320)/1000;
  let stage=sharedHarmony.stage;
  if(trigger){
   // No free-running melody. A held bow renews; a distance step or new phrase
   // chooses another chord tone. Notes crossfade in the engine, never slide.
   if(onset)stage=sharedHarmony.touch(state,now);
   if(onset||!this.notes.length||Math.abs(position-this.position)>.065){
    this.notes=bowedNotes(music,stage,position,params,chord);this.position=position;
   }
   this.last=now;
  }
  return {trigger,onset,notes:this.notes,stage,strength,sustain,movementGain,holdMs:params.bow_input==='movement'?180:240+strength*180};
 }
}
