// Independent, browser-saved amount for the existing native Clear Glitch rack.
// It follows Groove drums assignments, without rewriting the shared drum kit.
export const DRUM_STUTTER_KEY='airfield-groove-stutter-v1';
export const DRUM_STUTTER_EVENT='airfield-drum-stutter-change';
export function drumStutterSettings(input={}){
 return {amount:Number.isFinite(input?.amount)?Math.max(0,Math.min(1,input.amount)):0,source:input?.source==='front'?'front':'manual',near:Number.isFinite(input?.near)?Math.max(0,Math.min(1,input.near)):0};
}
export function loadDrumStutter(storage=globalThis.localStorage){
 try{return drumStutterSettings(JSON.parse(storage?.getItem(DRUM_STUTTER_KEY)||'{}'));}
 catch{return drumStutterSettings();}
}
export function saveDrumStutter(input,storage=globalThis.localStorage){
 const settings=drumStutterSettings(input);
 storage?.setItem(DRUM_STUTTER_KEY,JSON.stringify(settings));
 globalThis.dispatchEvent?.(new CustomEvent(DRUM_STUTTER_EVENT));
 return settings;
}
export function drumStutterState(state,settings=loadDrumStutter()){
 const graph=state?.graph?.graph;if(!graph)return state;
 const {amount,source,near}=drumStutterSettings(settings);
 return {...state,graph:{...state.graph,graph:{...graph,nodes:graph.nodes.map(node=>node.id!=='drums'?node:{...node,params:{...node.params,output_glitch_amount:amount,output_glitch_source:source,output_glitch_min_amount:near}})}}};
}
