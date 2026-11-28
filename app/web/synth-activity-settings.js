import {actionSettings} from './synth-action-settings.js';
import {cleanLiveSettings,whatsappSettings} from './whatsapp-live-settings.js';
const KEY='airfield-synth-whatsapp-v1';
const clean=p=>{const o=cleanLiveSettings(p);return {...o,callTrigger:'lines',actionEffects:actionSettings(p.actionEffects,o),mediaVersion:1,videoSend:p.mediaVersion===1?o.videoSend:true,videoThresholdMB:p.mediaVersion===1?o.videoThresholdMB:8,bedBreathing:p.bedBreathing!==false,bedBreathSeconds:Number.isFinite(p.bedBreathSeconds)?Math.max(2,Math.min(12,p.bedBreathSeconds)):4,sendReach:Math.min(o.sendReach,1.5)};};
export function synthActivityDefaults(p=whatsappSettings()){
 return {...clean(p),enabled:false,method:'genie',roleTrial:'roles',layered:true,progression:true,
  ordinaryLevel:.3,ordinaryRate:1.5,phraseNotes:Math.max(2,Math.min(4,Math.round(p.phraseNotes*.6))),phraseSeconds:1.4,
  typingTexture:'single',typingVoices:2,sendMaxChords:5,sendMaxVoices:4,sendRun:.45,sendSpeed:.8,recordingPace:.7};
}
let saved=null;try{saved=JSON.parse(globalThis.localStorage?.getItem(KEY)||'null');}catch{}
let value;
export function synthActivitySettings(){return value??=(saved?clean(saved):synthActivityDefaults());}
export function saveSynthActivitySettings(patch){
 // Seed once, when selected, from the current Piano experiment. Subsequent
 // edits and switching back never alter either instrument's other settings.
 const previous=!saved&&patch.enabled?synthActivityDefaults():synthActivitySettings();
 value=clean({...previous,...patch});saved=value;
 globalThis.localStorage?.setItem(KEY,JSON.stringify(value));return value;
}
