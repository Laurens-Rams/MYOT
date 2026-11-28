import {loadNeutralSettings} from './neutral-sound.js';
// Keep Neutral controls browser-local; project them into the output mapper.
// Clear Glitch has its own native amount, independent of the profile selector.
export function neutralEffectState(state,p=loadNeutralSettings()){
 const graph=state?.graph?.graph;if(!graph)return state;
 const params={enabled:true};
 for(const [prefix,kind] of [['output_fx_','effect'],['output_glitch_','glitch']]){
  Object.assign(params,{[prefix+'amount']:p[kind+'Amount'],[prefix+'profile']:p[kind+'Profile'],[prefix+'source']:p[kind+'Source'],[prefix+'threshold']:p[kind+'Threshold'],[prefix+'attack_s']:p[kind+'Attack'],[prefix+'decay_s']:p[kind+'Decay']});
 }
 return {...state,graph:{...state.graph,graph:{...graph,nodes:[...graph.nodes.filter(n=>n.id!=='neutral'),{id:'neutral',type:'neutral',params}]}}};
}
