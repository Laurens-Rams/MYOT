// Fresh bursts may lift one main-beat kick. Without a burst it stays quiet.
export const closeKickPattern=p=>p?.distance_sound==='two'&&p.close_kick_pattern===true;
// VRAC's -36..+12 dB parameter has 0 dB at normalized .5.
export const originalLevelCC=db=>Math.round(127*(Math.max(0,Math.min(1,(db+36)/48))**(Math.log(.5)/Math.log(.75))));
export function closeKickOriginal(event,timing,params,burstAmount=0){
 if(event.note!==36||!closeKickPattern(params))return undefined;
 const quiet=params.close_kick_quiet_db??-36,peak=params.close_kick_accent_db??12;
 return originalLevelCC(quiet+(peak-quiet)*Math.max(0,Math.min(1,burstAmount)));
}
