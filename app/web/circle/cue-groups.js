// A display grouping, not a claim that several detector cues were one action.
// Keep every source reading so inspection and packet matching remain exact.
import {CUE_LABELS,cueFamily,isVoice,isMainCue,isSpotifyAction} from './cue-labels.js';
export const cueGapMs=kind=>kind==='voice_note_recording_pulse'?15000:
  ['typing','typing_pulse','voice_note_pause_pulse','text_send','send','send_candidate'].includes(kind)?3000:2000;
export const cueTitle=(action,title=CUE_LABELS[action.kind]??action.label)=>action.displayTitle??title;
export const cueCurveKey=action=>'cue-curve/'+action.key;
const contextKinds=new Set(['call','audio','video','feed','downloads','maps_typing','maps_search','maps_loading','maps_exchanges','maps_strength','spotify_scroll','spotify_browse','spotify_control','spotify_loading','spotify_strength']);

export function groupActionCues(actions,time,period){
  const start=Math.floor(time/period)*period,groups=[],latest=new Map();
  const unique=new Map(actions.filter(a=>isMainCue(a)&&(a.until??a.time)>=start&&a.time<=time).map(a=>[a.key,{...a,time:Math.max(start,a.time)}]));
  for(const source of [...unique.values()].sort((a,b)=>a.time-b.time||a.key.localeCompare(b.key))){
    const action={...source};
    // Downloads and scroll/call readings can coexist. Their parallel cues must
    // not break one another's groups; a new direct action still starts a group.
    const groupingKey=action.service+'/'+(contextKinds.has(action.kind)?action.kind:'action');
    const prior=latest.get(groupingKey),last=prior?.members.at(-1);
    const end=last?Math.min(time,Math.max(last.time,last.until??last.time)):0;
    const sameFlow=(last?.flow??null)===(action.flow??null);
    const canShareFlow=!isVoice(action);
    const adjacent=last&&(isSpotifyAction(action.kind)?action.time-last.time<=750:action.time-end<=cueGapMs(action.kind));
    if(adjacent&&!action.scrollSession&&cueFamily(last.kind)===cueFamily(action.kind)&&(sameFlow||canShareFlow)){
      prior.members.push(action);prior.lastTime=action.time;
    }else{
      const group={...action,members:[action],lastTime:action.time};
      groups.push(group);latest.set(groupingKey,group);
    }
  }
  return groups;
}

// Budget white network labels by angular area, independent of turn duration.
export function labelSection(time,period){
  return Math.floor(((time%period+period)%period)/period*8);
}
