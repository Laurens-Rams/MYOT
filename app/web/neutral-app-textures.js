import {textureSettings} from './texture-settings.js';
export const NEUTRAL_APPS_KEY='airfield-neutral-app-textures-v1';
const sizeFor=seconds=>Math.sqrt(Math.max(0,(seconds-.25-1)/29));
const preset=(label,mode,variation,mix,activity,space,seconds)=>({label,settings:textureSettings({enabled:true,mode,variation,mix,activity,space,size:sizeFor(seconds),reverb:3})});
export const NEUTRAL_APP_PRESETS={
 base:{label:'My regular Neutral'},
 blocks_b:preset('Blocks B · pitch clusters','blocks',1,.93,.49,.20,1.3),
 blocks_d:preset('Blocks D · crushed clusters','blocks',3,.97,.56,.27,4.4),
 arp_b:preset('Arpeggio B · octave chain','arp',1,1,.45,.23,2.2),
 arp_d:preset('Arpeggio D · crushed chain','arp',3,.77,.39,.43,2.2),
 glide_c:preset('Glide C · original to high','glide',2,.88,.45,.16,1.3),
};
export const NEUTRAL_APPS=[
 ['slack','Slack','blocks_b'],['youtube','YouTube','arp_b'],['linkedin','LinkedIn','blocks_b'],['tiktok','TikTok','blocks_d'],
 ['gmail','Gmail','arp_d'],['outlook','Outlook','arp_d'],['apple_maps','Apple Maps','glide_c'],
 ['browser','Chrome / Safari · shared browser profile','glide_c'],['email','Other email programs','arp_d'],
 ['spotify','Spotify','arp_b'],['discord','Discord','blocks_d'],['telegram','Telegram','blocks_b'],['signal','Signal','blocks_b'],['chatgpt','ChatGPT','glide_c'],['other','Other identified services','blocks_b'],
];
export function neutralAppSettings(value={}){return {enabled:value.enabled!==false,appLevel:Math.max(0,Math.min(1,Number.isFinite(value.appLevel)?value.appLevel:.8)),fade:Math.max(.1,Math.min(5,Number.isFinite(value.fade)?value.fade:1.1)),mapping:Object.fromEntries(NEUTRAL_APPS.map(([id,,p])=>[id,Object.hasOwn(NEUTRAL_APP_PRESETS,value.mapping?.[id])?value.mapping[id]:p])),profiles:Object.fromEntries(Object.entries(NEUTRAL_APP_PRESETS).filter(([id])=>id!=='base').map(([id,p])=>[id,textureSettings({...p.settings,...value.profiles?.[id],hold:false})]))};}
export function loadNeutralApps(storage=globalThis.localStorage){try{return neutralAppSettings(JSON.parse(storage?.getItem(NEUTRAL_APPS_KEY)||'{}'));}catch{return neutralAppSettings();}}
export function saveNeutralApps(patch,storage=globalThis.localStorage){const old=loadNeutralApps(storage),next=neutralAppSettings({...old,...patch,mapping:{...old.mapping,...patch.mapping},profiles:{...old.profiles,...patch.profiles}});storage?.setItem(NEUTRAL_APPS_KEY,JSON.stringify(next));globalThis.dispatchEvent?.(new CustomEvent('airfield-neutral-app-textures'));return next;}
const aliases={'Google Chrome':'browser','Chrome':'browser','Safari':'browser','Email':'email','Mail':'email'};
export function neutralAppProfile(state,track,settings=loadNeutralApps()){
 const row=state?.app_selection?.tracks?.find(r=>r.track===track),route=state?.interaction?.routes?.find(r=>r.track===track);
 // Only the existing selected service is consumed. Generic Google/Apple traffic
 // is never promoted to a browser, email client or Apple Maps claim.
 const name=row?.measured?row.serviceView?.primary:route?.valid&&route.selection_source==='app-title'?route.service_name:null;
 if(!settings.enabled||!name||['Instagram','WhatsApp','Google Maps','Neutral','App unknown'].includes(name))return {key:'base',service:null,profile:'base'};
 const id=NEUTRAL_APPS.find(([,label])=>label===name)?.[0]||aliases[name]||'other',profile=settings.mapping[id];
 return {key:profile==='base'?'base':`${id}/${profile}`,service:name,profile,settings:settings.profiles[profile]};
}
