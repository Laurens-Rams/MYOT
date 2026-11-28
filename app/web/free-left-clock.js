// Adapt the original clock, keeping its rhythm, motion, scale and voicing rules.
// The left hand has its own clock history and a separate model voice.
export function freeLeftState(state, root) {
  const graph=state.graph.graph, params=graph.nodes.find(n=>n.type==='blues')?.params||{};
  const register=params.register??36;
  return {...state,graph:{...state.graph,
    graph:{...graph,edges:graph.edges.filter(e=>e.target!=='piano'),nodes:graph.nodes.map(node=>
      node.type==='genie'?{...node,params:{...node.params,root,note_min:register,note_max:register+24,chord_register:register}}:node)},
    tracks:state.graph.tracks.map(track=>({...track,piano_active:!!track.blues_active}))}};
}

export function makeFreeLeftClock(Clock, parent, onReset) {
  const clock=new Clock({withJam:false,onReset,onHit:event=>{
    const beat=parent.jam.beatAt(event.at);
    parent.jam.leftCount++;
    parent.onHit({...event,voice:'left',group:'blues',originalLeft:true,
      velocity:event.velocity*(parent.settings.blues.volume??.7),
      deadlineAt:parent.jam.timeFor((Math.floor((beat+1e-8)/4)+1)*4)});
  }});
  return followRoot(clock,parent);
}

export function freeRightState(state,root) {
  const graph=state.graph.graph;
  return {...state,graph:{...state.graph,graph:{...graph,
    edges:graph.edges.filter(e=>e.target!=='piano'),nodes:graph.nodes.map(node=>
      node.type==='genie'?{...node,params:{...node.params,root}}:node)}}};
}

export function makeFreeRightClock(Clock,parent,onReset) {
  const clock=new Clock({withJam:false,onReset,onHit:event=>{
    const beat=parent.jam.beatAt(event.at);
    parent.onHit({...event,genieHand:'right',deadlineAt:parent.jam.timeFor((Math.floor((beat+1e-8)/4)+1)*4)});
  }});
  return followRoot(clock,parent);
}

function followRoot(clock,parent) {
  // Future scheduled notes must use the root at their attack, including just
  // beyond a bar boundary. A Travel phrase cannot retain the previous root.
  const hit=clock.hit.bind(clock);
  clock.hit=(track,at,...args)=>{
    const root=parent.jam.genieAt(at).root;
    if(clock.settings.genie.root!==root){clock.settings.genie={...clock.settings.genie,root};track.travel=null;}
    return hit(track,at,...args);
  };
  return clock;
}
