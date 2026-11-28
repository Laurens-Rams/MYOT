import {AutomaticPhones} from './circle/main-concentric-model.js';

// Use the same receiver membership and missing-phone grace as the visual count.
// A later track assignment, hostname or service change keeps the same visit.
export class FieldChimes {
 constructor(){this.roster=new AutomaticPhones();}
 update(state,now){
  const live=state?.running&&state.source?.mode==='wifi'&&state.source.state!=='error'&&
   !state.connection_lost&&!state.output?.panic&&Array.isArray(state.devices);
  const session=state?.graph?.session,previous=this.members;
  const continuous=live&&previous&&session===this.session;
  if(!continuous)this.roster=new AutomaticPhones();
  this.session=session;this.members=live?new Map():null;
  if(!live)return [];
  const devices=new Map(state.devices.filter(d=>!d.simulation).map(d=>[d.id,d]));
  const rows=state.wifi?.phones??Array.from(devices.values(),d=>({...d.wifi,id:d.id,registered:d.admitted}));
  const phones=[],departedIds=[];
  for(const p of rows){
   const admitted=p.registered??devices.get(p.id)?.admitted;
   if(p.associated&&admitted&&!p.waiting_to_rejoin)phones.push(p);
   else departedIds.push(p.id);
  }
  for(const id of this.roster.update({state:'connected',phones,departedIds},now)){
   const d=devices.get(id),last=previous?.get(id);
   const track=d?.admitted&&Number.isInteger(d.track)?d.track+1:last?.track;
   const muted=!!(d?.muted||state.graph?.graph?.nodes?.find(n=>n.id==='track-'+track)?.params?.muted);
   this.members.set(id,{id,track,muted:d?muted:last?.muted});
  }
  if(!continuous)return [];
  const changes=[];
  for(const [id,old] of previous)if(!old.muted&&!this.members.has(id))changes.push({...old,joined:false});
  for(const [id,next] of this.members)if(!next.muted&&!previous.has(id))changes.push({...next,joined:true});
  return changes;
 }
}

const hz=note=>440*2**((note-69)/12);
export function playFieldChime(ctx,output,joined,root,volume,delay=0){
 const tonic=72+root+(root<5?12:0);
 const notes=joined?[tonic,tonic+7]:[tonic+7,tonic];
 notes.forEach((note,i)=>{
  const start=ctx.currentTime+delay+i*.085,end=start+(i?.215:.13);
  const osc=ctx.createOscillator(),amp=ctx.createGain();
  osc.type='sine';osc.frequency.value=hz(note);amp.gain.value=0;
  osc.connect(amp);amp.connect(output);
  amp.gain.setValueAtTime(0,start);
  amp.gain.linearRampToValueAtTime(volume*(i?.26:.32),start+.009);
  amp.gain.setTargetAtTime(0,start+.019,i?.035:.024);
  osc.onended=()=>{osc.disconnect();amp.disconnect();};osc.start(start);osc.stop(end);
 });
}

// Compatibility export for the immediate Neutral layer and audio fixtures.
export {NeutralPacketTone,neutralChordNotes} from './neutral-grains.js';
