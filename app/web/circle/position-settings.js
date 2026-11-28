// Circle display controls only. Never written back into the radio/audio mapping.
export const positionDefaults=Object.freeze({positionFollow:true,positionLean:.65,positionTravel:.18,positionSensitivity:2,positionSmooth:.7,positionHold:1.8,positionNear:50,positionFull:75,positionKalman:true});
const limits={positionLean:[0,2],positionTravel:[0,.45],positionSensitivity:[.5,4],positionSmooth:[.1,2.5],positionHold:[0,4],positionNear:[0,90],positionFull:[5,100]};
export function positionSettings(value={}){
 const result={...positionDefaults};
 for(const [key,[min,max]]of Object.entries(limits))if(Number.isFinite(value?.[key]))result[key]=Math.max(min,Math.min(max,value[key]));
 for(const key of ['positionFollow','positionKalman'])if(typeof value?.[key]==='boolean')result[key]=value[key];
 result.positionFull=Math.max(result.positionNear+5,result.positionFull);
 return result;
}
