// Visual controls only; shared settings, independent envelopes for each phone.
export const DEFAULT_MOVEMENT_LOOK=Object.freeze({sensitivity:2,rise:.04,fade:.4,hold:.74,minimum:30,position:.1,expansion:.6,spread:24,attraction:.7});
export function normalizeMovementLook(value={}){
 const next={...DEFAULT_MOVEMENT_LOOK};
 for(const [key,min,max] of [['sensitivity',.5,4],['rise',0,.6],['fade',.1,2],['hold',0,.8],['minimum',30,120],['position',0,.8],['expansion',0,1.2],['spread',0,30],['attraction',.1,1]])
  if(Number.isFinite(value?.[key]))next[key]=Math.max(min,Math.min(max,value[key]));
 return next;
}
export function loadMovementLook(){
 try{return normalizeMovementLook(JSON.parse(localStorage.getItem('airfield.number-look.v1'))?.movement);}
 catch{return normalizeMovementLook();}
}
