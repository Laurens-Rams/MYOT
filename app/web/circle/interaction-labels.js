import {CUE_LABELS,cueFamily,isSpotifyAction} from './cue-labels.js';
import {labelSection} from './cue-groups.js';
import {cueAmount} from './cue-amount.js';

// Display budgets only. Keep every detector reading, packet and note upstream.
export function interactionLabelPolicy(presentation){
 const count=Math.max(1,Math.min(5,Math.round(presentation?.count??1)));
 return {count,domains:count===1,max:[0,24,12,10,8,6][count],
  perSection:count===1?3:count<4?2:1,gap:count===1?3000:3000+count*750,
  musicMax:count===1?8:count===2?3:2,connectionSize:count===1?10:8};
}
const main=new Set(['text_send','send','send_candidate','receive','photo_like_send','media_upload','typing','typing_pulse',
 'voice_note_recording_pulse','voice_note_pause_pulse','call','audio','video','call_answered','video_call_answered','feed','maps_typing','maps_search',
 'spotify_scroll','spotify_browse','spotify_control','spotify_loading','maps_voice','withheld']);
const family=a=>['typing','typing_pulse'].includes(a.kind)?'typing':['call','audio'].includes(a.kind)?'call':cueFamily(a.kind);
const pickupPriority=a=>a.kind==='video_call_answered'?2:a.kind==='call_answered'?1:0;
const importance=a=>a.evidenceOnly?0:['call','audio','video','voice_note_recording_pulse','voice_note_pause_pulse'].includes(a.kind)?4:
 2;
export const mainInteractionTitle=a=>a.demoExample&&a.service==='whatsapp'&&a.kind==='text_send'?
 `Message sent · ${cueAmount(a)}`:a.evidenceOnly?a.label:['call','audio'].includes(a.kind)?'Calling':a.kind==='video'?'Video call':CUE_LABELS[a.kind];

export function selectInteractionLabels(actions,presentation,period,memory=null){
 const policy=interactionLabelPolicy(presentation),selected=[],sections=Array(8).fill(0),recent=new Map(),sectionFamilies=new Set();
 // Prioritise intentional interactions, then preserve their earliest anchors.
 // Alternating typing/send cues cannot defeat each family's own spacing.
 const admitted=memory?.admittedCues??new Set();
 // Within a sector, move each Spotify label to its latest observed gesture.
 const newest=new Map();
 for(const a of actions) if(isSpotifyAction(a.kind)) {
  const k=a.kind+'/'+labelSection(a.time,period);
  if(!newest.has(k) || newest.get(k).time<a.time)newest.set(k,a);
 }
 const candidates=actions.filter(a=>main.has(a.kind)&&(!isSpotifyAction(a.kind)||newest.get(a.kind+'/'+labelSection(a.time,period))===a)).sort((a,b)=>pickupPriority(b)-pickupPriority(a)||
   Number(admitted.has(b.key))-Number(admitted.has(a.key))||importance(b)-importance(a)||a.time-b.time||String(a.key).localeCompare(String(b.key)));
 for(const action of candidates){
  const section=labelSection(action.time,period),key=action.service+'/'+family(action),local=section+'/'+key,times=recent.get(key)||[];
  // Two explicitly authored size examples must remain distinct in the quick
  // overview, where both fall into the same angular label sector.
  if(selected.length>=policy.max||!action.demoExample&&(!action.scrollSession&&sectionFamilies.has(local)||sections[section]>=policy.perSection||!action.scrollSession&&times.some(t=>Math.abs(t-action.time)<policy.gap)))continue;
  selected.push({...action,displayTitle:mainInteractionTitle(action)});sectionFamilies.add(local);sections[section]++;times.push(action.time);recent.set(key,times);
 }
 if(memory)memory.admittedCues=new Set(selected.map(a=>a.key));
 return selected.sort((a,b)=>a.time-b.time);
}

export function musicMarkerTitle(row,marker,actions=[]){
 const spotify=row.service==='spotify';
 if(marker.text==='Panning'&&!spotify)return '';
 const text=spotify?({'Typing start':CUE_LABELS.spotify_browse,Typing:CUE_LABELS.spotify_browse,Panning:'Activity','Search wait':CUE_LABELS.spotify_control,Drop:CUE_LABELS.spotify_control})[marker.text]:({ 'Typing start':'Typing',Typing:'Typing','Guitar start':'Scrolling',Resume:'Scrolling',Pause:'Paused',
  Panning:'Panning','Voice search':'Voice search','Search wait':'Search',Drop:'Search' })[marker.text];
 if(!text)return '';
 const service=row.service||(row.instrument==='guitar'?'instagram':row.instrument==='drums'?'google_maps':'whatsapp');
 return actions.some(a=>a.service===service&&mainInteractionTitle(a)===text&&Math.abs(a.time-marker.at)<3000)?'':text;
}
