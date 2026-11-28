import {fieldVoicing,fieldUpperNotes,fieldBurstPlan} from './synth-field-gesture.js';
import {fieldPacketPitch} from './synth-field-packets.js';
import {HarmonicMemory} from './harmonic-structure.js';
import {SCALE_NOTES} from './piano-scales.js';
import {PacketNotes,noteFor} from './packet-notes.js';

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const nearest=(ns,n)=>ns.reduce((a,b)=>Math.abs(b-n)<Math.abs(a-n)?b:a,ns[0]);
import {COMPARISON_DEFAULTS} from './whatsapp-phrase-defaults.js';
export {COMPARISON_DEFAULTS};
export const SECTIONS=[{id:'all',name:'Whole comparison',start:0,end:29},{id:'ordinary',name:'Ordinary bursts',start:0,end:5},{id:'typing',name:'Fast typing',start:4.7,end:8},{id:'short',name:'Short send',start:7.8,end:11},{id:'long',name:'Long send',start:15.8,end:20},{id:'photo',name:'Photo send',start:21.8,end:27}];

// Explicit musical fixtures, not detector output or estimates of typed content.
export function cueFixture(options=COMPARISON_DEFAULTS){
 const gap=clamp(options.cueGap,.25,1),cues=[
  {id:'short-send',at:8,type:'send',size:'short',bytes:520},
  {id:'long-send',at:16,type:'send',size:'long',bytes:850},
  {id:'photo-send',at:22,type:'photo',bytes:180000},
 ];
 for(const [name,start,end] of [['short',5,7.9],['long',12,15.9]])for(let at=start,i=0;at<end;at+=gap,i++)cues.push({id:`typing-${name}-${i}`,at,type:'typing',bytes:[96,164,112,208,144][i%5]});
 return cues.sort((a,b)=>a.at-b.at);
}
export function positionAt(t,o){return clamp(o.distance+(o.travel?.28*Math.sin(t*Math.PI/14):0),0,1);}
export function makeScene(sound,packet,options=COMPARISON_DEFAULTS){
 const o={...COMPARISON_DEFAULTS,...options},cues=cueFixture(o),music=sound.music,frames=[],normal=[];
 const bursts=[{id:'ordinary-1',at:.7,bytes:180,direction:'up'},{id:'ordinary-2',at:1.55,bytes:3200,direction:'down'},{id:'ordinary-3',at:2.35,bytes:78,direction:'up'},{id:'ordinary-4',at:3.25,bytes:11000,direction:'down'},{id:'ordinary-5',at:4.1,bytes:700,direction:'up'},{id:'ordinary-6',at:19.2,bytes:420,direction:'down'},{id:'ordinary-7',at:20.2,bytes:5400,direction:'down'}];
 const activity=[...bursts,...cues].sort((a,b)=>a.at-b.at),memory=new HarmonicMemory(),state={studio:{shared:music},nodes:[{id:'dub',params:sound.harmony}]};
 const mapper=new PacketNotes('synth',1,0);let eventIndex=0,stage=0,band=null,bedBand=null;
 for(let i=0;i<29*50;i++){
  const at=i/50,position=positionAt(at,o);let fieldActivity=false;
  while(eventIndex<activity.length&&activity[eventIndex].at<=at){stage=memory.touch(state,activity[eventIndex++].at);fieldActivity=true;}
  if(band===null||position<band/5-.025||position>(band+1)/5+.025)band=Math.min(4,Math.floor(position*5));
  if(bedBand===null||position<(bedBand-.5)/8-.012||position>(bedBand+.5)/8+.012)bedBand=Math.round(position*8);
  const plan={bedNotes:fieldVoicing(music,stage,bedBand),bedUpperNotes:fieldUpperNotes(music,stage,bedBand),...fieldBurstPlan(music,stage,bedBand,position,0,sound.synth.phrase_style,band),stage,bedBand,band};
  frames.push({at,position,plan,fieldActivity});
  const rawEvents=bursts.map((e,j)=>({...e,id:j+1,sourceId:e.id})).filter(e=>e.at<=at&&e.at>at-.04);
  const sample={identity:'simulated-whatsapp',fresh:true,rawEvents};
  const hits=mapper.take(sample,at,{...packet,enabled:true},position,(bytes,d,p,pos)=>fieldPacketPitch(music,plan,bytes,d,p,pos));
  for(const h of hits){
   // Respect the selected foreground style: the original contour must not
   // become the more restrained packet palette merely by opening this page.
   if(!packet.enabled){Object.assign(h,fieldBurstPlan(music,stage,bedBand,position,normal.length,sound.synth.phrase_style,band));h.note=h.synthNotes[0];h.originalField=true;}
   normal.push(h);
  }
 }
 const frameAt=at=>frames[Math.min(frames.length-1,Math.max(0,Math.round(at*50)))];
 return {options:o,music,cues,frames,normal,frameAt,seconds:29,packet};
}
export function phraseContext(scene,cue,heard=[]){
 if(scene.contextFor){const c=scene.contextFor(cue);return {...c,recent:heard.slice(-8).map(n=>nearest(c.allowed,n))};}
 if(scene.voice==='piano')return pianoPhraseContext(scene.packet,scene.position,cue,heard);
 const {plan,position}=scene.frameAt(cue.at),p=scene.packet;
 const bytes=Number.isFinite(cue.bytes)?Math.max(0,cue.bytes):0;
 const anchor=fieldPacketPitch(scene.music,plan,bytes,'up',p,position).note;
 const bounds=[...plan.dubNotes,...plan.synthNotes];
 const lo=Math.min(...bounds),hi=Math.max(...bounds),scale=SCALE_NOTES[scene.music.scale]||SCALE_NOTES.minor_pentatonic;
 const allowed=Array.from({length:hi-lo+1},(_,i)=>lo+i).filter(n=>scale.includes(((n-scene.music.root)%12+12)%12));
 const chordPCs=[...new Set(plan.bedNotes.map(n=>n%12))];
 const chord=allowed.filter(n=>chordPCs.includes(n%12));
 const recent=heard.slice(-8).map(n=>nearest(allowed,n));
 const button=clamp(Math.floor(Math.log2(1+bytes/32)*2),0,7);
 return {anchor,allowed,chord:chord.length?chord:[anchor],recent,button,bed:plan.bedNotes,position};
}
// Piano owns its own register, scale and packet map. No Synth field voicing or
// sound is needed for this playing style.
export function pianoPhraseContext(packet,position,cue,heard=[]){
 const p={...packet,anchor:'distance'},bytes=Number.isFinite(cue.bytes)?Math.max(0,cue.bytes):0;
 const anchor=noteFor(bytes,'up',p,position).note,scale=SCALE_NOTES[p.scale];
 const lo=Math.max(p.voice_min,anchor-12),hi=Math.min(p.voice_max,anchor+12);
 const allowed=Array.from({length:hi-lo+1},(_,i)=>lo+i).filter(n=>scale.includes(((n-p.root)%12+12)%12));
 const third=scale.includes(3)?3:scale.includes(4)?4:scale[1],fifth=scale.includes(7)?7:scale.includes(6)?6:scale[3];
 const pcs=[0,third,fifth].map(n=>(n+p.root)%12),chord=allowed.filter(n=>pcs.includes(n%12));
 return {anchor,allowed,chord:chord.length?chord:[anchor],recent:heard.slice(-8).map(n=>nearest(allowed,n)),
  button:clamp(Math.floor(Math.log2(1+bytes/32)*2),0,7),bed:chord.length?chord:[anchor],position};
}
export function rulePhrase(context,count,tension){
 const {allowed,chord,anchor,button,recent}=context;let previous=recent.at(-1)??anchor;
 const notes=[];
 for(let i=0;i<count;i++){
  if(i===0&&context.startAnchor!==false){notes.push(anchor);previous=anchor;continue;}
  const colour=allowed.filter(n=>!chord.includes(n));let palette=tension>.2&&i===count-1&&colour.length?colour:allowed;
  if(notes.length>=2&&notes.at(-1)===notes.at(-2)&&palette.length>1)palette=palette.filter(n=>n!==notes.at(-1));
  const target=(context.startAnchor===false?recent.at(-1)??anchor:anchor)+((button%3)-1)*(2+i)+tension*(i+1);
  const ranked=palette.map(n=>({n,cost:Math.abs(n-target)+.6*Math.abs(n-previous)+(n===previous?4:0)+(Math.abs(n-previous)>7?8:0)})).sort((a,b)=>a.cost-b.cost||a.n-b.n);
  previous=ranked[0].n;notes.push(previous);
 }
 return notes;
}
export function chordSymbol(bed){
 const pcs=[...new Set(bed.map(n=>n%12))],names=['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];let best;
 for(const root of pcs)for(const [suffix,shape] of [['',[0,4,7]],['m',[0,3,7]],['sus2',[0,2,7]],['sus4',[0,5,7]],['dim',[0,3,6]]]){
  const score=shape.reduce((s,n)=>s+(pcs.includes((root+n)%12)?1:0),0)+(root===bed[0]%12?.1:0);
  if(!best||score>best.score)best={score,name:names[root]+suffix};
 }
 return best.name;
}
// Both live playback and the audition use these same bounds and articulations.
export function typingRequest(context,cue,options,phraseStart){
 const o={...COMPARISON_DEFAULTS,...options},tension=o.tension*Math.min(1,.45+(cue.at-phraseStart)/4);
 const radius=3+clamp(o.freedom,0,1)*21;
 const allowed=context.allowed.filter(n=>Math.abs(n-context.anchor)<=radius);
 return {context:{...context,allowed,tension,startAnchor:!context.recent.length},cue,
  count:clamp(Math.round(o.phraseNotes),2,15),seconds:clamp(o.phraseSeconds,.35,1.8),temperature:o.temperature};
}
export function typingHits(request,result,options){
 const {context,cue,count,seconds}=request,o={...COMPARISON_DEFAULTS,...options};
 if(!result.notes?.length)throw Error('The model returned no notes for this typing cue.');
 if(result.notes.some(n=>!context.allowed.includes(n)))throw Error('The model left the distance palette.');
 const spacing=seconds/count;
 return result.notes.slice(0,count).map((note,i)=>({at:cue.at+i*spacing,note,kind:'typing',cue:cue.id,
  duration:Math.min(.23,spacing*.8),release:o.release,velocity:(.3+.16*i/count+.16*context.tension)*o.foreground,group:'typing'}));
}
export function actionHits(context,cue,options){
 const o={...COMPARISON_DEFAULTS,...options},hits=[];
 const chord=[...new Set(context.chord)].sort((a,b)=>a-b),last=context.recent.at(-1)??context.anchor;
 const upper=nearest(chord,last),ordered=[...chord.filter(n=>n!==upper),upper];
 if(cue.type==='send'){
  // Size refers to the observed exchange, never to known text length/content.
  const size=Number.isFinite(cue.bytes)?clamp((cue.bytes-500)/350,0,1):.25,long=size>.65;
  const n=clamp(Math.round((3+2*size)*o.sendFullness),2,5),voicing=ordered.slice(-n);
  for(let strike=0;strike<(long?2:1);strike++)for(const note of voicing)hits.push({at:cue.at+strike*.38,note,kind:long?'long':'short',cue:cue.id,group:'send',duration:.24+.21*size,release:.75+.55*size,velocity:(.38+.19*size)*o.foreground*(strike?.7:1)/Math.sqrt(voicing.length/2)});
 }else{
  const notes=chord.slice(-5),span=.9*o.photoSpread;
  for(const [i,note] of notes.entries())hits.push({at:cue.at+i*span/Math.max(1,notes.length-1),note,kind:'photo',cue:cue.id,group:'photo',duration:.5,release:2.1,velocity:(.36+.07*i/notes.length)*o.foreground});
 }
 return hits;
}
export async function compileTake(scene,method,generate){
 const {options:o}=scene,hits=[],interrupts=[],receipts=[];
 let memoryStart=0,phraseStart=null,lastTyping=-Infinity;
 for(const cue of scene.cues){
  // Remove unplayed notes before asking the model to continue: unheard notes
  // must not become a motif. The renderer releases the previous phrase here.
  for(let i=hits.length-1;i>=0;i--)if(hits[i].kind==='typing'&&hits[i].at>=cue.at)hits.splice(i,1);
  interrupts.push(cue.at);
  if(cue.at-lastTyping>3){memoryStart=cue.at;phraseStart=null;}
  const heard=hits.filter(h=>h.at>=memoryStart&&h.at<cue.at&&h.kind==='typing').map(h=>h.note),context=phraseContext(scene,cue,heard);
  if(cue.type==='typing'){
   phraseStart??=cue.at;lastTyping=cue.at;
   const request=typingRequest(context,cue,o,phraseStart),c=request.context;
   const result=method==='rules'?{notes:rulePhrase(c,request.count,c.tension),inferenceMs:0}:await generate(method,request);
   hits.push(...typingHits(request,result,o));
   receipts.push({cue:cue.id,method,...result,allowed:c.allowed,anchor:c.anchor,tension:c.tension,startAnchor:c.startAnchor});
  }else{
   hits.push(...actionHits(context,cue,o));
   memoryStart=cue.at;phraseStart=null;
  }
 }
 return {method,hits:hits.sort((a,b)=>a.at-b.at),interrupts,receipts};
}
