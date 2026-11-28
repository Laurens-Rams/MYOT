// Per-app base ranges keep ordinary Instagram transfers out of the chat range.
// Each burst retains its own optional adaptive multiplier for its whole life.
// Close collision positions belong to a level; they never borrow a stronger one.
export const PAYLOAD_SLOT_FLOORS=Object.freeze([0,16,32,64,128,256,512,1024,2048,4096,8192,16384,32768,65536]);
const general=Object.freeze({name:'General',factor:1});
export const APP_PAYLOAD_SCALES=Object.freeze({
 whatsapp:Object.freeze({name:'WhatsApp',factor:.25}),
 instagram:Object.freeze({name:'Instagram',factor:16}),
 google_maps:Object.freeze({name:'Google Maps',factor:4})
});
export const payloadScale=service=>APP_PAYLOAD_SCALES[service]||general;
export const strengthCeiling=value=>[.5,1,2,4].includes(value)?value:1;
export const rangeMultiplier=value=>Number.isFinite(value)?Math.max(.5,Math.min(65536,value)):1;
export const scaledPayload=(bytes,service,ceiling=1)=>Math.max(0,Number.isFinite(bytes)?bytes:0)/(payloadScale(service).factor*rangeMultiplier(ceiling));
export const payloadFloors=(service,ceiling=1)=>PAYLOAD_SLOT_FLOORS.map(n=>n*payloadScale(service).factor*rangeMultiplier(ceiling));
export function payloadSlot(bytes,service=null,ceiling=1){
  const value=scaledPayload(bytes,service,ceiling);
  return Math.max(0,PAYLOAD_SLOT_FLOORS.findLastIndex(floor=>value>=floor));
}
export function payloadSlotLabel(bytes,service=null,ceiling=1){
  const level=payloadSlot(bytes,service,ceiling),floors=payloadFloors(service,ceiling),last=floors.length-1;
  const units=n=>n>=1048576?n/1048576+' MiB':n>=1024?n/1024+' KiB':n+' B';
  return level===0?'under '+units(floors[1]):level===last?units(floors[last])+' and above':units(floors[level])+'–under '+units(floors[level+1]);
}
export const PAYLOAD_SLOT_LABELS=Object.freeze(PAYLOAD_SLOT_FLOORS.map(bytes=>payloadSlotLabel(bytes)));
export const slotEnds=()=>Object.fromEntries(['up','down'].map(dir=>[dir,PAYLOAD_SLOT_FLOORS.map(()=>Array(3).fill(-Infinity))]));
export function slotOffset(level,position){
  return (level===0?[0,.5,1]:level===PAYLOAD_SLOT_FLOORS.length-1?[0,-.5,-1]:[0,-1,1])[position];
}
