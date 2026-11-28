import {TEXTURES,TEXTURE_DEFAULTS,TEXTURE_STARTS,textureSettings} from './texture-settings.js';
export const ACTION_CONDITIONS={recording:'Voice-note recording',call:'Phone call · connecting or active',typing:'Typing cue',send:'Text Send',photo:'Photo-like Send',video:'Large-media Send'};
export const ACTION_EFFECTS={...Object.fromEntries(Object.entries(TEXTURES).filter(([id])=>id!=='off').map(([id,[label]])=>[id,{label,kind:'texture'}])),space:{label:'Huge stereo space',kind:'texture'},dark:{label:'Darkening filter · current call sound',kind:'filter'},previous:{label:'Previous recording rack · saved layers',kind:'previous'},pulses:{label:'Pulses · Ableton',kind:'native'},cuts:{label:'Cuts · Ableton',kind:'native'},freeze:{label:'Spectral freeze · Ableton',kind:'native'},crunch:{label:'Digital crunch · Ableton',kind:'native'}};
const bound=(n,lo,hi,fallback)=>Number.isFinite(n)?Math.max(lo,Math.min(hi,n)):fallback;
export function actionTexture(id,overrides={}){return textureSettings({...TEXTURE_DEFAULTS,mix:.65,space:.35,mode:id,...TEXTURE_STARTS[id],...overrides,enabled:true,hold:false});}
export function actionRule(when='recording',value={}){
 const held=['recording','call'].includes(when),defaults=when==='recording'?['tunnel','strum','haze']:when==='call'?['dark']:['haze'];
 const effects=[...new Set((Array.isArray(value.effects)?value.effects:defaults).filter(id=>Object.hasOwn(ACTION_EFFECTS,id)))];
 return {when,enabled:value.enabled!==false,effects,amount:bound(value.amount,0,1,1),attack:bound(value.attack,0,12,when==='recording'?8:when==='call'?2:.12),release:bound(value.release,0,8,when==='call'?2:.35),hold:bound(value.hold,.2,12,held?2:when==='typing'?1:when==='send'?2:4),sounds:Object.fromEntries(effects.filter(id=>ACTION_EFFECTS[id].kind==='texture').map(id=>[id,actionTexture(id,value.sounds?.[id])]))};
}
export function actionSettings(value,legacy={}){
 const rules=Array.isArray(value?.rules)?value.rules:[actionRule('recording'),actionRule('call',{amount:legacy.callFilterMax??1})],seen=new Set();
 return {enabled:value?.enabled!==false,rules:rules.filter(r=>r&&Object.hasOwn(ACTION_CONDITIONS,r.when)&&!seen.has(r.when)&&seen.add(r.when)).slice(0,6).map(r=>actionRule(r.when,r))};
}
export const hasNativeAction=options=>!!(options?.enabled&&options.actionEffects?.enabled&&options.actionEffects.rules.some(r=>r.enabled&&r.amount>0&&r.effects.some(id=>['native','previous'].includes(ACTION_EFFECTS[id]?.kind))));
