const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
// The playing guitar publishes six attacks with pan -0.35 … +0.35 and their
// existing 42 ms delays. Keep six launch points along one visible string,
// not rounded pan signs
// (all six of those real readings round to zero). This never schedules audio.
export const guitarStringIndex=note=>Math.round((clamp(Number.isFinite(note.pan)?note.pan:0,-.35,.35)/.35+1)*2.5);
export function guitarEmission(phrase,note,continuity=0){
 if(note.part==='packet-bass')return {anchor:note.anchor||phrase.anchor,continuation:false,string:0,length:34+30*clamp(note.velocity,0,1),offset:0,across:0,fan:(note.pan||0)*.42};
 const previous=continuity>0&&note.part!=='string'?phrase.notes.filter(n=>n.part==='string'&&n.at<=note.at).at(-1):null;
 const first=note.part==='string'&&Number.isFinite(note.sourceMs)?phrase.notes.find(n=>n.part==='string'&&n.sourceMs===note.sourceMs):previous?(Number.isFinite(previous.sourceMs)?phrase.notes.find(n=>n.part==='string'&&n.sourceMs===previous.sourceMs&&n.at<=previous.at):null)||previous:null;
 const anchor=first?.anchor||note.anchor||phrase.anchor;
 const velocity=clamp((first||note).velocity,0,1),pitch=clamp(((first||note).notes[0]-36)/60,0,1);
 const length=(30+58*velocity+25*pitch)*(note.part==='string'||previous?1.17:.61);
 const string=note.part==='string',slot=guitarStringIndex(note);
 return {anchor,continuation:!!previous,string:slot,length,offset:string?(slot/5-.5)*length*.84:Math.round(clamp(note.pan||0,-1,1))*length*.29,
  across:0,fan:string?(slot%2?Math.PI:0)+(slot/5-.5)*1.2:(note.pan||0)*.42};
}

// Local offsets are applied after lane compression, like the string itself.
export function guitarOrigin(emission,scale=1){
 const a=emission.anchor,axis=(a.angle??0)+Math.PI/2,u=emission.offset,v=emission.across;
 return {x:(a.sourceX??a.x)+(Math.cos(axis)*u-Math.sin(axis)*v)*scale,
  y:(a.sourceY??a.y)+(Math.sin(axis)*u+Math.cos(axis)*v)*scale};
}
