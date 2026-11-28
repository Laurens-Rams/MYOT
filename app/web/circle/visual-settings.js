import {resetDuration} from './turn-exit.js';
import {centreModes,shakeDefaults,shakeSettings} from './centre-shake.js';
import {contactDefaults,contactSettings} from './contact-settings.js';
import {responseDefaults,responseSettings} from './musical-response.js';
import {particleParts} from './scene-parts.js';
import {positionDefaults,positionSettings} from './position-settings.js';
import {strengthCeiling} from './burst-slots.js';
export const visualDefaults=Object.freeze({resetDuration:resetDuration.defaultSeconds,centreMode:'none',...shakeDefaults,...contactDefaults,...positionDefaults,...responseDefaults,...Object.fromEntries(particleParts.map(([key])=>[key,false])),particlesBlue:false,particlesWhite:false,blueBurstSize:1.1,whiteBurstSize:1.1,strongBurstBoost:.45,blueGrainMix:0,whiteGrainMix:0,backgroundGrains:.5,backgroundGrainMotion:1,crispGrains:true,indicatorDensity:1.5,indicatorShedding:.6,indicatorTrailLife:1.2,indicatorTrailFall:1,indicatorGrainSize:.7,indicatorGrainMix:0,indicatorBeatSize:.4,indicatorBeatLight:.04,indicatorBeatTravel:1.5,indicatorBeatLength:.7,indicatorWidth:2.4,indicatorBend:.7,softMixVersion:1,hybridLinks:true,surfaceDust:0,surfaceDustSpread:4.5,connectionParticleAmount:1,connectionParticleSpread:1,connectionBody:.32,particleBed:.7,gatherArrival:1,lineShading:1,shapeParticleDensity:1.25,shapeParticleSize:1.7,shapeParticleMotion:.6,sceneMode:'3d',renderQuality:'high',circleSize:1,sceneDepth:1,sceneOrbit:1,sceneOrbitSpeed:1,particleAmount:1,particleDrift:1,particleSpread:1,musicalParticleSize:1,guitarVisualSize:1.8,drumVisualSize:1.2,drumParticleAmount:.55,drumBalanceVersion:1,pianoSparks:true,pianoStrength:1,pianoBloom:.65,pianoGrain:.12,pianoGrainSpeed:.2,pianoBloomThreshold:.65,pianoBloomRadius:1,autoBurstRange:true,sectorTint:.04,trafficReach:1,innerEdge:140,outerEdge:380,showRing:false,showEvidence:false,showConnectionEvents:false,showAppAmounts:true,showOtherContacts:true,showAnalyticsContacts:true,showLocalDetails:true,hideAcknowledgements:false,whiteInward:false,whiteCueLabels:false,whiteLabelsPerSection:2,strengthCeiling:1,showJoinSidebar:true,joinQR:true,joinQRAfterJoin:true,qrStyle:'hybrid',qrShape:'dashes',qrDashGap:.065,qrDashGlitch:.3,qrOverlayMix:.35,qrWanderReach:3,qrWanderAmount:.75,qrWanderTime:3,qrWanderActivity:.012,qrGlitchStrength:.7,qrGlitchRate:1.5,qrGlitchDensity:.55,qrMatrixStrength:.55,qrMatrixSpeed:.6,qrMatrixTrail:5,qrSize:220,qrGrainMotion:1,qrGrainSpeed:1,qrModuleSize:.94,qrLooseGrains:0,qrJoinDuration:1.6,centreStyle:'grains',centreGrainSize:.75,centreMovingGrains:.18,centreEdgeGrains:2,centreLooseGrains:.15,centreWander:.35,grainMotion:1,centreColour:'#ffffff'});
const key='circle-visuals.v3';
export function normalizeVisuals(value={}) {
  const result={...visualDefaults};
  if(!value||typeof value!=='object')return result;
  Object.assign(result,shakeSettings(value),positionSettings(value),responseSettings(value),contactSettings(value));
  if(centreModes.includes(value.centreMode))result.centreMode=value.centreMode;
  result.softMixVersion=value.softMixVersion===1?1:0;
  if(typeof value.hybridLinks==='boolean')result.hybridLinks=value.hybridLinks;
  for(const [name,min,max]of [['surfaceDust',0,2],['surfaceDustSpread',0,12],['connectionParticleAmount',0,2],['connectionParticleSpread',0,2],['connectionBody',0,1],['particleBed',0,2],['gatherArrival',0,2]])if(Number.isFinite(value[name]))result[name]=Math.max(min,Math.min(max,value[name]));
  for(const [key]of particleParts)if(typeof value[key]==='boolean')result[key]=value[key];
  for(const [name,min,max]of [['lineShading',0,1.5],['shapeParticleDensity',.5,2],['shapeParticleSize',.6,4],['shapeParticleMotion',0,4]])if(Number.isFinite(value[name]))result[name]=Math.max(min,Math.min(max,value[name]));
  if(['balanced','high','maximum'].includes(value.renderQuality))result.renderQuality=value.renderQuality;
  if(['2d','3d'].includes(value.sceneMode))result.sceneMode=value.sceneMode;
  for(const [name,min,max]of [['resetDuration',resetDuration.min,resetDuration.max],['circleSize',.6,2.5],['pianoGrainSpeed',0,1],['sceneDepth',0,3],['sceneOrbit',0,4],['sceneOrbitSpeed',.25,3],['particleAmount',0,8],['guitarVisualSize',.5,3],['drumVisualSize',.5,3],['drumParticleAmount',0,2],['musicalParticleSize',.5,4],['particleDrift',0,3]])if(Number.isFinite(value[name]))result[name]=Math.max(min,Math.min(max,value[name]));
  // Scale existing Circle-only drum footprints once; audio settings never enter here.
  if(value.drumBalanceVersion!==1&&Number.isFinite(value.drumVisualSize))result.drumVisualSize=Math.max(.5,result.drumVisualSize*.6);
  if(typeof value.pianoSparks==='boolean')result.pianoSparks=value.pianoSparks;
  if(Number.isFinite(value.pianoStrength))result.pianoStrength=Math.max(.5,Math.min(3,value.pianoStrength));
  // Preserve approximate cloud reach once; future Piano changes are independent.
  result.particleSpread=Number.isFinite(value.particleSpread)
    ?Math.max(0,Math.min(6,value.particleSpread))
    :Math.min(6,Math.round(result.particleDrift*result.pianoStrength*20)/20);
  for(const [name,max] of [['pianoBloom',4],['pianoGrain',1],['pianoBloomThreshold',1],['pianoBloomRadius',3]])if(Number.isFinite(value[name]))result[name]=Math.max(0,Math.min(max,value[name]));
  result.strengthCeiling=strengthCeiling(value.strengthCeiling);
  if(!Number.isFinite(value.pianoBloomRadius)&&Number.isFinite(value.halo))result.pianoBloomRadius=Math.max(0,Math.min(3,value.halo));
  for(const [name,max] of [['sectorTint',.12],['trafficReach',1],['grainMotion',2],['centreMovingGrains',1]])
    if(Number.isFinite(value[name]))result[name]=Math.max(0,Math.min(max,value[name]));
  if(['grains','pixel','clean','mono'].includes(value.centreStyle))result.centreStyle=value.centreStyle;
  for(const name of ['showEvidence','showJoinSidebar','joinQR','joinQRAfterJoin','crispGrains','autoBurstRange','showRing','showConnectionEvents','showAppAmounts','showOtherContacts','showAnalyticsContacts','showLocalDetails','hideAcknowledgements','whiteInward','whiteCueLabels'])if(typeof value[name]==='boolean')result[name]=value[name];
  if(Number.isFinite(value.whiteLabelsPerSection))result.whiteLabelsPerSection=Math.round(Math.max(0,Math.min(6,value.whiteLabelsPerSection)));
  if(Number.isFinite(value.innerEdge))result.innerEdge=Math.max(70,Math.min(300,value.innerEdge));
  if(Number.isFinite(value.outerEdge))result.outerEdge=Math.max(240,Math.min(425,value.outerEdge));
  result.innerEdge=Math.min(result.innerEdge,result.outerEdge-110);
  if(/^#[\da-f]{6}$/i.test(value.centreColour))result.centreColour=value.centreColour;
  for(const [name,min,max] of [['qrSize',160,440],['qrGrainMotion',0,2],['qrGrainSpeed',0,3],['qrModuleSize',.85,1],['qrLooseGrains',0,1],['qrJoinDuration',.5,3],['centreEdgeGrains',0,2],['centreLooseGrains',0,1],['centreWander',0,1],['indicatorBeatSize',0,1],['indicatorBeatLight',0,.5],['indicatorBeatTravel',0,6],['indicatorBeatLength',.2,.95],['centreGrainSize',.25,2],['backgroundGrainMotion',0,4],['indicatorDensity',.5,3],['indicatorShedding',0,2],['indicatorTrailLife',.2,4],['indicatorTrailFall',0,3],['backgroundGrains',0,2],['indicatorGrainSize',.35,1.5],['blueBurstSize',.5,3],['whiteBurstSize',.5,3],['strongBurstBoost',0,2],['indicatorWidth',1,6],['indicatorBend',0,2]])if(Number.isFinite(value[name]))result[name]=Math.max(min,Math.min(max,value[name]));
  if(['dashes','squares'].includes(value.qrShape))result.qrShape=value.qrShape;
  if(['grains','glitch','matrix','hybrid','wander','wanderHybrid'].includes(value.qrStyle))result.qrStyle=value.qrStyle;
  for(const [name,min,max]of [['qrDashGap',0,.14],['qrDashGlitch',0,1],['qrOverlayMix',0,1],['qrWanderReach',0,8],['qrWanderAmount',0,1],['qrWanderTime',1,8],['qrWanderActivity',.005,.2],['qrGlitchStrength',0,1],['qrGlitchRate',0,3],['qrGlitchDensity',0,1],['qrMatrixStrength',0,1],['qrMatrixSpeed',0,3],['qrMatrixTrail',1,12]])if(Number.isFinite(value[name]))result[name]=Math.max(min,Math.min(max,value[name]));
  // Retired outer QR dust stays off; keep all other chosen QR settings.
  result.qrLooseGrains=0;
  for(const [name,legacy] of [['blueGrainMix','particlesBlue'],['whiteGrainMix','particlesWhite'],['indicatorGrainMix','particlesIndicator']]){
    result[name]=Number.isFinite(value[name])?Math.max(0,Math.min(1,value[name])):typeof value[legacy]==='boolean'?(value[legacy]?(name==='indicatorGrainMix'?.7:1):0):result[name];
    result[legacy]=result[name]>0;
  }
  // Decorative dust stays retired; intentional particle surfaces remain editable.
  result.surfaceDust=0;
  return result;
}
export function softParticleMix(previous={}){
 return {...previous,softMixVersion:1,sceneMode:'3d',renderQuality:'high',particlesBlue:true,particlesWhite:true,particlesLinks:false,particlesLabels:false,particlesCentre:false,hybridLinks:true,surfaceDust:0,surfaceDustSpread:4.5,connectionBody:.32,particleBed:.7,gatherArrival:1,shapeParticleDensity:1.25,shapeParticleSize:1.7,shapeParticleMotion:.6};
}
export function loadVisuals({persist=true}={}){
  try{
    const current=localStorage.getItem(key);
    if(current){let value=normalizeVisuals(JSON.parse(current));if(value.softMixVersion!==1){value=softParticleMix(value);if(persist)saveVisuals(value);}return value;}
    // Preserve this viewer's appearance while bringing the inner traffic closer
    // and exposing both edges. Mind Your Own Traffic storage is never read or written here.
    const previous=JSON.parse(localStorage.getItem('circle-visuals.v2')||localStorage.getItem('circle-visuals.v1'));
    const migrated=normalizeVisuals({...previous,innerEdge:140,outerEdge:340+40*(previous?.trafficReach??1)});
    const styled=softParticleMix(migrated);if(persist)saveVisuals(styled);return styled;
  }catch{return {...visualDefaults};}
}
export function saveVisuals(value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
