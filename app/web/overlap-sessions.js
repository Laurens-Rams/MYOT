// Instruments that used one switchable processor need distinct live sessions
// during overlap. Some families keep prepared streams silent between apps;
// a full stop still releases them. Controllers retain UI and ownership.
export class OverlapSessions {
 constructor(ids,create,{onStatus=()=>{},keepOutput=false}={}){Object.assign(this,{ids,create,onStatus,keepOutput});this.sessions=new Map();this.states=new Map();this.statuses=new Map();}
 get enabled(){return [...this.sessions.values()].some(s=>s.enabled);}
 get starting(){return [...this.sessions.values()].some(s=>s.starting);}
 ready(id){return !!this.sessions.get(id)?.enabled;}
 session(id){
  if(!this.sessions.has(id)){
   const s=this.create(id,status=>{this.statuses.set(id,status);this.publish(status);});s.owner=this.owner;this.sessions.set(id,s);
  }
  return this.sessions.get(id);
 }
 update(readState){
  for(const id of this.ids){
   const state=readState(id);this.states.set(id,state);
   if(state.graph.graph.studio.assignments.includes(id)||this.sessions.has(id))this.session(id).update(state);
  }
 }
 start(){return Promise.all(this.ids.map(id=>{
  const state=this.states.get(id),wanted=state?.graph?.graph?.studio?.assignments.includes(id)&&state.graph.graph.nodes.find(n=>n.id===id)?.params.enabled!==false;
  if(wanted)return this.session(id).start();
  const s=this.sessions.get(id);if(s?.enabled||s?.starting)s.stop({keepOutput:this.keepOutput});
 }));}
 warm(ids){return Promise.all(ids.filter(id=>this.ids.includes(id)).map(id=>this.session(id).warm?.()));}
 publish(latest){
  const all=[...this.statuses.values()],active=all.filter(s=>s.enabled||s.starting);
  const status=latest.state==='error'?latest:active.find(s=>s.starting)||active[0]||latest;
  const microphone=this.statuses.get('stringbass')?.microphone;
  this.onStatus({...status,microphone,enabled:this.enabled,starting:this.starting,
   inputs:all.flatMap(s=>s.inputs||[]),positions:all.flatMap(s=>s.positions||[])});
 }
 async startMicrophone(){await this.sessions.get('stringbass')?.startMicrophone();}
 stopMicrophone(){for(const s of this.sessions.values())s.stopMicrophone?.();}
 stop(){for(const s of this.sessions.values())s.stop();}
 destroy(){for(const s of this.sessions.values())s.destroy();this.sessions.clear();this.states.clear();this.statuses.clear();}
}
