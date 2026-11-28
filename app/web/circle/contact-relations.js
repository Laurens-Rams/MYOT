// Display grouping only. Never used for recognition, actions or instruments.
import {serviceForHost} from '../app-services.js';
import {serviceId,SERVICE_STYLES} from './flow-lines.js';
export const within=(h,d)=>h===d||h.endsWith('.'+d);
export const validHost=s=>typeof s==='string'&&s.length<=253&&s.split('.').length>=2&&s.split('.').every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p))?s.toLowerCase():'';
const families={
 meta:{label:'Meta services / media',apps:['instagram','whatsapp','messenger','facebook'],domains:['facebook.com','facebook.net','fbcdn.net','fbsbx.com','fb.com','meta.com']},
 google:{label:'Google shared services',apps:['google_maps','youtube','gmail','google_drive','google_meet','google_photos','google'],domains:['google.com','googleapis.com','gstatic.com','googlevideo.com','googleusercontent.com','ggpht.com']},
 apple:{label:'Apple system services',apps:['apple_music'],domains:['apple.com','icloud.com','aaplimg.com','mzstatic.com']}
};
export function contactService(h){
 if(['chatgpt.com','chat.openai.com','oaistatic.com','oaiusercontent.com'].some(d=>within(h,d)))return 'ChatGPT';
 if(within(h,'revolut.com'))return 'Revolut';
 if(within(h,'spotifycdn.com'))return 'Spotify';
 return serviceForHost(h);
}
export function endpoint(h){
 h=validHost(h);if(!h)return null;
 const service=contactService(h);
 if(service)return {key:'service/'+serviceId(service),label:service,service:serviceId(service)};
 for(const [family,rule]of Object.entries(families))if(rule.domains.some(d=>within(h,d)))return {key:'family/'+family,label:rule.label,family};
 const common=['cloudfront.net','amazonaws.com','akamai.net','akamaiedge.net','akamaihd.net','cloudflare.com','fastly.net'];
 return {key:'host/'+h,label:h,infrastructure:common.some(d=>within(h,d))};
}
export function relation(fact,current){
 if(fact.service&&fact.service===current)return {kind:'app',caption:'App service · seen',red:false,ink:SERVICE_STYLES[current]?.colour||'#8dd8c4',reason:'The observed hostname maps to the selected service.'};
 const family=families[fact.family];
 if(family){
  const related=family.apps.includes(current);
  return {kind:related?'related':'shared',caption:related?'Related · '+(SERVICE_STYLES[current]?.label||current):'Shared infrastructure · seen',red:false,ink:related?(SERVICE_STYLES[current]?.colour||'#8dd8c4'):'#a6b4c6',reason:related?'A shared provider used by this app family. The originating app is not proven.':'Shared provider infrastructure; it cannot establish which app caused the contact.'};
 }
 if(fact.infrastructure)return {kind:'shared',caption:'Shared infrastructure · seen',red:false,ink:'#a6b4c6',reason:'A general hosting/CDN endpoint, not evidence of a separate app.'};
 return {kind:'other',caption:fact.category==='local'?'Device disclosed · seen':fact.category==='discovery'?'Local discovery · seen':fact.category==='tracker'?fact.trackerCaption+' · seen':fact.category==='dns'?'DNS lookup · seen':current?'Other service · seen':'Service contact · seen',red:fact.category==='tracker'||fact.category==='local'||fact.category==='discovery'||Boolean(current),reason:'An observed contact/disclosure. Background activity or an embedded service are both possible; the phone screen and originating app are not observed.'};
}
