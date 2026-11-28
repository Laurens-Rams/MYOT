// A reversible listening experiment, saved only in this browser. Original
// shared kit/kick settings are never overwritten by the comparison.
export const MAPS_BURST_KEY='airfield-maps-burst-lab-v1';
export const MAPS_BURST_DEFAULTS={modelChoiceVersion:1,mrt2Trial:false,drumJourney:false,liveRaveTimbres:false,liveDrumFills:true,enabled:false,phrasePanning:false,panningVersion:0,packetPanningVersion:0,groovePanningVersion:0,handpanVersion:0,handpanMode:false,handpanLayer:false,handpanLevel:.78,handpanHats:.16,panningColourBeats:16,panningAlternates:true,panningKickVariation:true,panningReply:.72,packetNotes:0,curatedPanning:false,paletteVersion:0,packetChop:.45,packetCut:.24,packetGlitch:.28,typingToms:0,rollingLevel:1,layeredPanning:false,packetWindow:6,packetThreshold:.9,rollGap:3,rollMemory:12,rollBuildBeats:24,rollReturnBeats:4,carbonDrop:false,carbonBass:1,carbonPercussion:1,selectedPanning:false,selectedPanningLevel:.85,brokenReturn:false,shiftingCurrent:false,shiftingCurrentLevel:1,rollingPan:false,panningChop:false,panningChopLevel:1,panningRhythm:0,panningHat:.8,panningSnare:.35,burstToms:0,machinedBreaks:false,developingAdds:false,additionChoice:0,additionLevel:.6,addCarbon:false,addMachined:false,addDry:false,addGlitch:false,percussionAfter:.75,variationAfter:4,resetAfter:2,bass:.58,originalBass:.25,upper:.24,glitch:.38,tone:.48,half:true,cues:true,buildBeats:16,dropBeats:16,higher:.65,originalResponse:true,typingLevel:.65,searchLevel:.7,typingVrac:false,typingDoubles:true,searchStyle:1,searchLayer:.7,searchMotion:.75,typingPhrase:0,performanceLayers:true,performanceMix:.55,tensionTime:12,burstRelease:.25,searchBody:.85,typingEdge:.25,pulsarRoles:true,roleLevel:.48,roleHigh:.7,roleWobble:.6,roleThree:.65,roleGlass:.45,roleRepeat:.65,roleEnding:true,connectedActions:false,searchBass:.25,roleAudition:0,panningTreatment:0,panningTreatmentDepth:1,kickAccents:.85,voiceReference:true,voiceReferenceLevel:1,voiceSource:1,voiceRolling:false,voiceKick:true,voiceTempo:144,voiceBeats:16,voiceBody:.72,typingGlass:.2,typingTexture:.7,typingPercussion:.7,searchVariation:.8,musicalDrop:true,searchHook:.55,packetPresence:.65};
let current=null,manual=null,serial=0;
const clean=p=>{const next=Object.fromEntries(Object.entries(MAPS_BURST_DEFAULTS).map(([k,v])=>[k,typeof v==='boolean'?typeof p?.[k]==='boolean'?p[k]:v:Number.isFinite(p?.[k])?k==='rollingLevel'?Math.max(0,Math.min(2,p[k])):k==='voiceTempo'?(p[k]===0?0:144):k==='voiceSource'?Math.max(0,Math.min(6,Math.round(p[k]))):['panningRhythm','panningTreatment'].includes(k)?Math.max(0,Math.min(3,Math.round(p[k]))):k==='additionChoice'?Math.max(0,Math.min(7,Math.round(p[k]))):k==='packetWindow'?Math.max(2,Math.min(16,p[k])):k==='packetThreshold'?Math.max(.2,Math.min(8,p[k])):k==='rollGap'?Math.max(.5,Math.min(8,p[k])):k==='rollBuildBeats'?Math.max(8,Math.min(48,Math.round(p[k]/4)*4)):k==='rollReturnBeats'?Math.max(2,Math.min(8,Math.round(p[k]))):k==='rollMemory'?Math.max(2,Math.min(30,p[k])):k==='panningColourBeats'?Math.max(0,Math.min(64,p[k])):k==='percussionAfter'?Math.max(.5,Math.min(4,p[k])):k==='variationAfter'?Math.max(3,Math.min(12,p[k])):k==='resetAfter'?Math.max(.5,Math.min(5,p[k])):k==='tensionTime'?Math.max(4,Math.min(20,Math.round(p[k]))):k==='roleAudition'?Math.max(0,Math.min(6,Math.round(p[k]))):k==='typingPhrase'?Math.max(0,Math.min(2,Math.round(p[k]))):k==='searchStyle'?Math.max(0,Math.min(4,Math.round(p[k]))):['buildBeats','dropBeats','voiceBeats'].includes(k)?Math.max(4,Math.min(32,Math.round(p[k]/4)*4)):Math.max(0,Math.min(1,p[k])):v]));next.packetThreshold=Math.min(next.packetThreshold,next.packetWindow*.8);next.rollMemory=Math.max(next.rollMemory,Math.ceil(next.rollGap+.25));return next;};
// One-time, reversible move to the palette Laurens selected on 18 November.
// Preserve every unrelated saved parameter; later slider edits are never reset.
export function selectedDrumPalette(p={}){return {...p,paletteVersion:1,curatedPanning:true,enabled:true,layeredPanning:true,developingAdds:true,additionChoice:0,performanceLayers:true,
 addMachined:true,additionLevel:.14,upper:0,selectedPanning:false,selectedPanningLevel:.12,brokenReturn:false,
 addCarbon:false,addDry:false,addGlitch:false,panningChop:false,shiftingCurrent:false,panningRhythm:0,machinedBreaks:false,burstToms:0,
 packetChop:.45,packetCut:.24,packetGlitch:.28,rollingPan:true,rollingLevel:1.45,panningHat:.5,
 typingToms:.35,typingTexture:0,typingPercussion:0,pulsarRoles:false,roleAudition:0};}
// Keep the saved mix and old colour levels recoverable. Only the approved
// panning arrangement and its buildup duration move to the new version.
export function shortPanningPalette(p={}){return {...p,panningVersion:1,phrasePanning:true,panningReply:.72,rollBuildBeats:12};}
export function packetPanningPalette(p={}){return {...p,packetPanningVersion:1,packetNotes:.38,rollBuildBeats:20,rollGap:.75};}
export function groovePanningPalette(p={}){return {...p,groovePanningVersion:1,packetNotes:0,panningAlternates:true,panningKickVariation:true};}
export function handpanPalette(p={}){return {...p,handpanVersion:1,handpanMode:true,handpanLevel:.78,handpanHats:.16,panningColourBeats:16,rollGap:1.1,rollMemory:2};}
export function mapsBurstSettings(){
 if(!current){
  try{
   const raw=JSON.parse(globalThis.localStorage?.getItem(MAPS_BURST_KEY)||'null');
   const upgrade=raw&&raw.layeredPanning&&!(raw.paletteVersion>=1);
   const palette=upgrade?selectedDrumPalette(raw):raw;
   const shortUpgrade=palette?.curatedPanning&&palette.layeredPanning&&!(palette.panningVersion>=1);
   const short=shortUpgrade?shortPanningPalette(palette):palette;
   const packetUpgrade=short?.phrasePanning&&!(short.packetPanningVersion>=1);
   const packet=packetUpgrade?packetPanningPalette(short):short;
   const grooveUpgrade=packet?.phrasePanning&&!(packet.groovePanningVersion>=1);
   const groove=grooveUpgrade?groovePanningPalette(packet):packet;
   const handpanUpgrade=groove?.phrasePanning&&!(groove.handpanVersion>=1);
   current=clean(handpanUpgrade?handpanPalette(groove):groove);
   // The exhibition returned to its saved regular drums after the model trials.
   // Only pre-decision settings migrate. An explicit later opt-in survives reload.
   const finishModelTrial=raw && raw.modelChoiceVersion!==1;
   if(finishModelTrial)Object.assign(current,{modelChoiceVersion:1,mrt2Trial:false,drumJourney:false,liveRaveTimbres:false});
   if(handpanUpgrade&&!globalThis.localStorage.getItem(MAPS_BURST_KEY+'-before-handpan'))globalThis.localStorage.setItem(MAPS_BURST_KEY+'-before-handpan',JSON.stringify(groove));
   if(grooveUpgrade&&!globalThis.localStorage.getItem(MAPS_BURST_KEY+'-before-groove-panning'))globalThis.localStorage.setItem(MAPS_BURST_KEY+'-before-groove-panning',JSON.stringify(packet));
   if(packetUpgrade&&!globalThis.localStorage.getItem(MAPS_BURST_KEY+'-before-packet-panning'))globalThis.localStorage.setItem(MAPS_BURST_KEY+'-before-packet-panning',JSON.stringify(short));
   if(shortUpgrade){
    if(!globalThis.localStorage.getItem(MAPS_BURST_KEY+'-before-short-panning'))globalThis.localStorage.setItem(MAPS_BURST_KEY+'-before-short-panning',JSON.stringify(palette));
   }
   if(finishModelTrial||upgrade||shortUpgrade||packetUpgrade||grooveUpgrade||handpanUpgrade){
    if(upgrade&&!globalThis.localStorage.getItem(MAPS_BURST_KEY+'-before-selected-palette'))globalThis.localStorage.setItem(MAPS_BURST_KEY+'-before-selected-palette',JSON.stringify(raw));
    globalThis.localStorage.setItem(MAPS_BURST_KEY,JSON.stringify(current));
   }
  }catch{current??={...MAPS_BURST_DEFAULTS};}
 }
 return {...current};
}
export function setMapsBurstSettings(p){current=clean({...mapsBurstSettings(),...p});try{globalThis.localStorage?.setItem(MAPS_BURST_KEY,JSON.stringify(current));}catch{}return {...current};}
globalThis.addEventListener?.('storage',e=>{if(e.key===MAPS_BURST_KEY)current=null;});
export function testMapsBurstCue(kind,track,now=performance.now()/1000){manual={kind,track,at:now,id:++serial};}
export function mapsBurstTestCue(track,now){return manual?.track===track&&now>=manual.at&&now-manual.at<.4?{...manual}:null;}
