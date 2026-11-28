import {referenceBar} from './drum-reference-rhythm.js';
const unit=x=>Math.max(0,Math.min(1,x));
// Reuse the actual old level-8 native phrase, including its low percussion.
export function actionPercussion({pos,bar,amount=0,build=false}){
 if(amount<=0)return [];
 return referenceBar(bar,{width:.7}).filter(h=>Math.round(h.beat*4)===pos).map(h=>({...h,
  velocity:Math.round(h.velocity*unit(amount)),build,responsive:!build,role:build?'typing-level8':'search-level8',origin:build?'typing-section':'search-section'}));
}
export function actionTextures({building,pos,bar,progress=0,movement=0,tension=0,options}){
 const hits=[],p=unit(progress),m=unit(movement),t=unit(tension);
 const phrase=(sample,beats,amount,offsetBeats,section,extra={})=>hits.push({type:'maps-sample',sample,phrase:true,beats,amount,offsetBeats,sourceBpm:125,velocity:90,section,responsive:!building,role:'action-texture',tension:p,...extra});
 if(building){
  if(options.typingLevel<=0||options.typingTexture<=0)return hits;
  if(pos===0){
   const a=options.typingLevel*options.typingTexture;
   if(options.connectedActions){
    // Build with the percussion already used during exploration. Keep only
    // the airy part of Tension; its separate synth/bass loop changed styles.
    if(options.performanceLayers!==false)phrase('machined',4,a*(.35+.4*p),(bar%4)*4,'typing',{treatment:options.panningTreatment||0,treatmentDepth:.3+.7*p,movement:.25+.75*p});
    phrase('tensionTop',4,a*(.12+.25*p),(bar%8)*4,'typing',{highOnly:true});
   }else{
    phrase('tensionTop',4,a*(.18+.38*p),(bar%8)*4,'typing');
    phrase('tensionSynth',4,a*options.typingEdge*(.28+.55*p),(bar%8)*4,'typing');
   }
  }
  return hits;
 }
 // Contrasting foregrounds; a new burst can change the next phrase family.
 if(m<.2||options.searchVariation<=0||options.performanceLayers===false)return hits;
 const family=((bar%4)+4)%4,a=options.searchLayer*options.searchVariation*m;
 if(pos===0&&family===0)phrase('carbon',4,a*(.28+.22*t),(bar%4)*4,'search',{tension:t,movement:m});
 if(pos===8&&family===2)phrase('machined',2,a*(.3+.2*t),((bar+1)%4)*4+2,'search',{tension:t,movement:m});
 return hits;
}
