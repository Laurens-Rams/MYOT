import {COMPARISON_DEFAULTS} from './whatsapp-phrase-defaults.js';
import {PIANO_TOUCHES,TYPING_TEXTURES} from './piano-performance.js';
import {SEND_GESTURES} from './piano-send.js';
export const WHATSAPP_METHODS={rules:'Rules · packet motif',genie:'Original Piano Genie',rnn:'ImprovRNN · chord-led melody'};
const KEY='airfield-piano-whatsapp-v1';
export const LIVE_DEFAULTS=Object.freeze({...COMPARISON_DEFAULTS,enabled:false,method:'genie',ordinaryRate:2,ordinaryLevel:.55,backgroundMode:'gentle',touch:'lyrical',expression:.75,sendAccent:1.6,callFilterMax:1,trafficFallback:true,trafficFallbackLevel:.65,
 videoSend:true,videoThresholdMB:8,recordingPlaying:'jazz',recordingLevel:.8,recordingPace:1,callLayers:true,callTrigger:'strong',cameraRiseMbps:.6,audioAttackKbps:24.5,callLevel:.85,callDirectionClarity:1,callShoutEnabled:false,callShoutKbps:null,callShoutPhone:null,
 roleTrial:'current',melodyFar:55,melodyNear:96,chordFar:36,chordNear:65,layered:false,progression:false,quietStyle:'chords',typingTexture:'chordal',typingVoices:3,typingPedal:.65,sendGesture:'rising',sendCharactersMax:100,sendMaxChords:8,sendMaxVoices:8,sendReach:3,sendSpeed:1,sendRun:1,sendRepeatBuild:.65,sendRepeatWindow:3});
const bounds={cameraRiseMbps:[.05,5],audioAttackKbps:[1,200],melodyFar:[21,84],melodyNear:[48,108],chordFar:[24,60],chordNear:[48,84],trafficFallbackLevel:[0,1.5],videoThresholdMB:[1,64],callFilterMax:[0,1],phraseSeconds:[.35,1.8],phraseNotes:[2,15],tension:[0,1],temperature:[0,1],freedom:[0,1],foreground:[.1,1.5],release:[.05,.8],sendFullness:[.6,1.5],photoSpread:[.3,1.7],ordinaryRate:[.5,8],ordinaryLevel:[0,1],expression:[0,1],sendAccent:[.5,2.5],
 recordingLevel:[0,1.5],recordingPace:[.5,1.5],callLevel:[0,1.5],callDirectionClarity:[0,1],typingVoices:[1,3],typingPedal:[0,1],sendCharactersMax:[25,200],sendMaxChords:[1,15],sendMaxVoices:[3,15],sendReach:[1,3],sendSpeed:[.7,1.5],sendRun:[0,1],sendRepeatBuild:[0,1],sendRepeatWindow:[.5,6]};
export function cleanLiveSettings(value={}){
 const p={...LIVE_DEFAULTS,enabled:value.enabled===true};
 if(value.roleTrial==='roles')p.roleTrial='roles';
 p.layered=value.layered===true;p.progression=value.progression===true;
 if(value.quietStyle==='flowing')p.quietStyle='flowing';
 if(value.recordingPlaying==='quiet')p.recordingPlaying='quiet';
 if(typeof value.callShoutPhone==='string'&&value.callShoutPhone.length&&Number.isFinite(value.callShoutKbps)&&value.callShoutKbps>0){
  p.callShoutPhone=value.callShoutPhone;p.callShoutKbps=value.callShoutKbps;p.callShoutEnabled=value.callShoutEnabled===true;
 }
 if(value.callTrigger==='lines')p.callTrigger='lines';
 p.callLayers=value.callLayers!==false;p.videoSend=value.videoSend!==false;
 p.trafficFallback=value.trafficFallback!==false;
 if(Object.hasOwn(WHATSAPP_METHODS,value.method))p.method=value.method;
 if(Object.hasOwn(PIANO_TOUCHES,value.touch))p.touch=value.touch;
 if(Object.hasOwn(TYPING_TEXTURES,value.typingTexture))p.typingTexture=value.typingTexture;
 if(Object.hasOwn(SEND_GESTURES,value.sendGesture))p.sendGesture=value.sendGesture;
 if(['gentle','packets'].includes(value.backgroundMode))p.backgroundMode=value.backgroundMode;
 for(const [key,[min,max]] of Object.entries(bounds))if(Number.isFinite(value[key]))p[key]=Math.max(min,Math.min(max,value[key]));
 for(const key of ['melodyFar','melodyNear','chordFar','chordNear','phraseNotes','typingVoices','sendCharactersMax','sendMaxChords','sendMaxVoices'])p[key]=Math.round(p[key]);p.melodyNear=Math.max(p.melodyFar+12,p.melodyNear);p.chordNear=Math.max(p.chordFar+12,p.chordNear);return p;
}
let value;
globalThis.addEventListener?.('storage',event=>{
 if(event.storageArea===globalThis.localStorage&&(event.key===KEY||event.key===null))value=undefined;
});
export function whatsappSettings(){
 if(value)return value;
 try{value=cleanLiveSettings(JSON.parse(globalThis.localStorage?.getItem(KEY)||'{}'));}catch{value=LIVE_DEFAULTS;}
 return value;
}
export function saveWhatsAppSettings(patch){value=cleanLiveSettings({...whatsappSettings(),...patch});globalThis.localStorage?.setItem(KEY,JSON.stringify(value));return value;}
