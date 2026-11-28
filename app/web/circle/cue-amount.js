import {estimateTextCharacters} from '../text-length-estimate.js';

// Same source amounts and frozen estimate as Piano Send / Photo. Never infer
// text length from a packet, a reply, grouped cues, or another app's traffic.
export function cueAmount(action){
 const source=action.amountSource??action.members?.[0]??action;
 if(source.service!=='whatsapp')return '';
 const amount=name=>source.amounts?.find(([label])=>label===name)?.[1];
 if(source.kind==='text_send'){
  // Only the explicitly authored demo examples carry this field. Never turn
  // a requested example length into a fabricated encrypted-byte measurement.
  if(source.demoExample===true&&Number.isSafeInteger(source.demoCharacters)&&source.demoCharacters>0)
   return `${source.demoCharacters} characters · demo`;
  if(source.characterEstimateEligible===false)return 'Size unknown';
  const {characters}=estimateTextCharacters(amount('Outgoing exchange'));
  return characters===null?'Size unknown':`≈ ${characters} characters`;
 }
 if(['photo_like_send','media_upload'].includes(source.kind)){
  const bytes=amount('Upload');
  return Number.isFinite(bytes)&&bytes>0?
   `${bytes<10000?'< 0.01':(bytes/1e6).toFixed(2)} MB uploaded`:'Size unknown';
 }
 if(source.kind==='send_candidate')return 'Size unknown';
 return '';
}

// When a delivered batch or merged label contains several cues, use the one
// the accepted Piano attack actually references. A later chord in the same
// gesture cannot change an already chosen amount. No sound-side changes.
export class PianoCueAmounts{
 constructor(){this.notes=new Map();this.chosen=new Map();this.identity=null;}
 observe(note){
  if(!['send','photo','video'].includes(note.kind)||!Number.isFinite(note.sourceMs))return;
  const identity=note.phone+'/'+note.epoch;
  if(identity!==this.identity){this.notes.clear();this.chosen.clear();this.identity=identity;}
  const key=[note.kind,note.sourceMs,note.flow].join('/');
  if(!this.notes.has(key))this.notes.set(key,{...note});
  while(this.notes.size>128)this.notes.delete(this.notes.keys().next().value);
 }
 annotate(groups,identity){
  if(identity!==this.identity)return groups;
  const visible=new Set(groups.map(a=>a.key));
  for(const key of this.chosen.keys())if(!visible.has(key))this.chosen.delete(key);
  return groups.map(group=>{
   if(group.service!=='whatsapp')return group;
   let source=this.chosen.get(group.key);
   if(!source)for(const note of this.notes.values()){
    source=(group.members||[group]).find(a=>
     (['photo','video'].includes(note.kind)?['photo_like_send','media_upload'].includes(a.kind):['text_send','send_candidate'].includes(a.kind))&&
     a.time===note.sourceMs&&(note.flow===null||String(a.flow)===note.flow));
    if(source){this.chosen.set(group.key,source);break;}
   }
   return source?{...group,amountSource:source}:group;
  });
 }
}
