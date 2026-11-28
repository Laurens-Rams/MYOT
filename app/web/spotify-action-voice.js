const TAU=2*Math.PI;
// Action identity is in the attack, spectrum, register and rhythm. Distance
// still crossfades the warm dub component and the brighter close component.
export function spotifyActionTone(v,rate,frame){
 const age=(frame-v.start)/rate,phase=TAU*v.p,near=v.dub?0:1;
 if(v.spotifyVoice==='browse'){
  const index=(.9+near*1.6)*Math.exp(-age/.045);
  return .82*Math.sin(phase+index*Math.sin(phase*2))+.09*Math.sin(phase*3)*Math.exp(-age/.06);
 }
 const sheen=Math.exp(-age/.22),fm=(.12+near*.32)*sheen;
 return .66*Math.sin(phase+fm*Math.sin(phase*3))+
  (.15+near*.1)*Math.sin(phase*2)+(.1+near*.08)*Math.sin(phase*3)*(.4+.6*sheen)+
  near*.08*Math.sin(phase*5)*sheen;
}
export function spotifyActionEnvelope(v,frame,rate,held){
 const age=(frame-v.start)/rate,browse=v.spotifyVoice==='browse';
 if(!held&&v.spotifyStop===undefined)v.spotifyStop=frame;
 const release=Math.min(v.releaseCap??Infinity,browse?.035:.13);
 const tail=v.spotifyStop===undefined?1:Math.exp(-(frame-v.spotifyStop)/(rate*release));
 return v.energy*(1-Math.exp(-age/(browse?.0018:.003)))*Math.exp(-age/(browse?.13:.85))*tail;
}
