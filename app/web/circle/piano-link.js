export function validPianoNote(n,now=Date.now()){
 return n?.schema==='circle-piano-note-v1'&&n.type==='note'&&typeof n.id==='string'&&n.id.length<160&&
  Number.isInteger(n.track)&&n.track>=1&&n.track<=5&&typeof n.phone==='string'&&n.phone.length<=128&&
  typeof n.epoch==='string'&&n.epoch.length<=256&&Number.isFinite(n.at)&&now-n.at<600&&n.at-now<600&&
  Array.isArray(n.notes)&&n.notes.length>0&&n.notes.length<=16&&n.notes.every(v=>Number.isInteger(v)&&v>=21&&v<=108)&&
  ['send','typing','photo','audio','video','recording','musical'].includes(n.kind)&&
  typeof n.phrase==='string'&&n.phrase.length<=384&&Array.isArray(n.packetIds)&&n.packetIds.length<=8&&n.packetIds.every(Number.isSafeInteger)&&
  (n.sourceMs===null||Number.isFinite(n.sourceMs)&&n.sourceMs>=0)&&
  (n.flow===null||typeof n.flow==='string'&&n.flow.length<=128)&&['left','right'].includes(n.hand)&&
  [n.duration,n.release,n.velocity,n.accent,n.progress,n.filter,n.cutoff,n.lineValue].every(Number.isFinite)&&
  n.duration>=.04&&n.duration<=8&&n.release>=0&&n.release<=8&&n.velocity>=0&&n.velocity<=1&&
  n.filter>=0&&n.filter<=1&&(n.effects===undefined||Number.isFinite(n.effects)&&n.effects>=0&&n.effects<=1)&&n.cutoff>=80&&n.cutoff<=20000&&n.progress>=0&&n.progress<=1&&n.accent>=0&&n.accent<=1&&n.lineValue>=0&&n.lineValue<=1;
}
export function validMusicEvent(n,now=Date.now()){
 if(n?.schema!=='circle-music-event-v2'||!['piano','synth','guitar','drums','neutral'].includes(n.instrument)||
   !Number.isInteger(n.track)||n.track<1||n.track>5||typeof n.phone!=='string'||n.phone.length>128||
   typeof n.epoch!=='string'||n.epoch.length>256||typeof n.id!=='string'||n.id.length>160||!Number.isFinite(n.at)||Math.abs(now-n.at)>1000)return false;
 if(n.type==='state')return ['phrase','phase','stage'].every(k=>typeof n[k]==='string'&&n[k].length<=384)&&
   ['strength','progress','chaos'].every(k=>Number.isFinite(n[k])&&n[k]>=0&&n[k]<=1)&&Number.isFinite(n.sourceMs)&&n.sourceMs>=0&&Number.isFinite(n.remaining)&&n.remaining>=0&&n.remaining<=30&&Number.isFinite(n.pan)&&Math.abs(n.pan)<=1;
 if(n.type!=='note'||!['send','typing','photo','audio','video','recording','musical','drum','guitar','kinetic'].includes(n.kind))return false;
 return validPianoNote({...n,schema:'circle-piano-note-v1',kind:['drum','guitar','kinetic'].includes(n.kind)?'musical':n.kind,notes:n.notes?.map(v=>Math.max(21,Math.min(108,v)))},now)&&
   Array.isArray(n.notes)&&n.notes.every(v=>Number.isInteger(v)&&v>=0&&v<=127)&&['packet','group','cue','accompaniment'].includes(n.trigger)&&
   (n.part===undefined||typeof n.part==='string'&&n.part.length<=40)&&(n.chaos===undefined||Number.isFinite(n.chaos)&&n.chaos>=0&&n.chaos<=1)&&
   (n.pan===undefined||Number.isFinite(n.pan)&&Math.abs(n.pan)<=1)&&
   (n.sourceEndMs===undefined||n.sourceEndMs===null||Number.isFinite(n.sourceEndMs)&&n.sourceEndMs>=0)&&
   (n.kind!=='kinetic'||n.instrument==='neutral'&&['up','down'].includes(n.direction))&&
   (!['drum','guitar'].includes(n.kind)||['maps','google_maps','instagram','spotify'].includes(n.service)||
    n.instrument==='guitar'&&n.part==='packet-bass'&&n.service==='unknown'&&n.trigger==='packet'&&n.packetIds.length>0);
}
