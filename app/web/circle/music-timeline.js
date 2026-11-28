import {musicColour} from './music-style.js';
import {interactionLabelPolicy,musicMarkerTitle} from './interaction-labels.js';
import {dialFont} from './turn-layout.js';
import {CIRCLE_MAX_PERIOD_MS} from './circle-time.js';
const clamp=n=>Math.max(0,Math.min(1,n||0)),TAU=Math.PI*2;
const identity=n=>n.phone+'/'+n.epoch;
const mode=n=>n.instrument==='guitar'?'guitar':n.voice?'voice':n.typing?'typing':n.phase==='search'?'search':n.phase==='drop'?'drop':'panning';
// Musical states come from the playing engine, never inferred by this display.
export class MusicTimeline{
 constructor(){this.clear();}
 clear(instrument){if(!instrument){this.rows=[];this.current=new Map();this.sequence=0;}else {this.rows=this.rows.filter(r=>r.instrument!==instrument);for(const[k,r]of this.current)if(r.instrument===instrument)this.current.delete(k);}}
 finish(instrument,time){for(const [key,r]of this.current){if(r.instrument!==instrument)continue;if(!r.ended){r.end=Math.max(r.end,Number.isFinite(time)?time:r.end);r.ended=true;r.phase='ended';r.markers.push({at:r.end,text:r.mode==='typing'?'Typing end':'End'});}this.current.delete(key);}}
 accept(n,c){return c.active&&identity(n)===c.identity&&n.track===c.track;}
 observe(n,c){
  if(!this.accept(n,c))return false;
  const key=n.instrument+'/'+n.track,type=mode(n),old=this.current.get(key),same=old&&old.identity===identity(n)&&old.phrase===n.phrase&&old.mode===type&&old.service===n.service;
  if(!same&&old){old.end=n.sourceMs;old.ended=true;old.markers.push({at:n.sourceMs,text:old.mode==='typing'?'Typing end':'End'});}
  let r=same?old:null;if(r&&!this.rows.includes(r))this.rows.push(r);
  if(!r){if(['ended','rest'].includes(n.phase)&&type==='guitar')return false;
   r={id:'music/'+ ++this.sequence,identity:identity(n),instrument:n.instrument,service:n.service,mode:type,phrase:n.phrase,start:n.sourceMs,end:n.sourceMs,samples:[],markers:[],phase:null};this.rows.push(r);this.current.set(key,r);
   if(type!=='panning')r.markers.push({at:n.sourceMs,text:type==='guitar'?'Guitar start':type==='typing'?'Typing start':type==='voice'?'Voice search':type==='search'?'Search wait':'Drop'});
  }
  if(type==='panning'&&n.service==='spotify'&&n.phase==='bursts'&&n.strength>.08){
   // A local caption for each activity episode (or four seconds of sustained
   // motion), not a global meter relocated to twelve o'clock each turn.
   const previous=r.markers.at(-1),fresh=!previous||previous.text!=='Panning'||n.sourceMs-(r.lastPanning??-Infinity)>900||n.sourceMs-previous.at>=4000;
   if(fresh)r.markers.push({at:n.sourceMs,text:'Panning',strength:n.strength,end:n.sourceMs});
   else {previous.strength=Math.max(previous.strength,n.strength);previous.end=n.sourceMs;}
   r.lastPanning=n.sourceMs;
  }
  if(type==='guitar'&&r.phase&&n.phase!==r.phase){r.markers.push({at:n.sourceMs,text:n.phase==='playing'?'Resume':n.phase==='paused'?'Pause':'New phrase next'});}
  if(type==='guitar'&&n.phase==='playing'&&r.stage&&n.stage!==r.stage)r.markers.push({at:n.sourceMs,text:n.stage});
  r.end=Math.max(r.end,n.sourceMs);r.phase=n.phase;r.stage=n.stage;r.strength=n.strength;r.progress=n.progress;r.chaos=n.chaos;r.remaining=n.remaining;r.wall=n.at;r.ended=n.phase==='ended';
  // Keep the same bounded history per minute on longer turns. Existing short
  // views retain their budgets; note timing/lifetimes are independent of this.
  const capacity=Math.max(1,Math.min(CIRCLE_MAX_PERIOD_MS,c.period||60000)/60000);
  r.samples.push({at:n.sourceMs,strength:n.strength,progress:n.progress,chaos:n.chaos,playing:n.phase==='playing'||type!=='guitar'&&n.phase!=='rest'});r.samples=r.samples.slice(-Math.ceil(600*capacity));r.markers=r.markers.slice(-Math.ceil(24*capacity));
  this.rows=this.rows.slice(-Math.ceil(32*capacity));return true;
 }
 note(n,c){
  if(!this.accept(n,c)||!['piano','synth',undefined].includes(n.instrument))return;
  const instrument=n.instrument||'piano',key=instrument+'/'+n.track,old=this.current.get(key),at=n.sourceNowMs??n.sourceMs;
  if(n.kind==='typing'&&Number.isFinite(at)){
   const continuing=old?.mode==='typing'&&!old.ended&&n.at<(old.until??0)+900;
   const event={...n,instrument,sourceMs:at,phrase:continuing?old.phrase:n.phrase||n.id,phase:'playing',typing:true,strength:n.velocity,progress:n.progress,chaos:0,stage:'Typing',remaining:0};
   this.observe(event,c);const row=this.current.get(key);if(row){row.until=n.at+Math.min(3000,(n.duration+n.release)*1000+500);row.noteBased=true;}
  }else if(['send','photo'].includes(n.kind)&&old?.noteBased&&!old.ended){old.end=at;old.ended=true;old.markers.push({at,text:'Typing end'});}
 }
 frame(now,c){
  // Pausing new musical input must not erase previously shown phrase captions.
  const turn=Math.floor(c.time/c.period)*c.period;
  for(const r of this.rows){
   if(r.ended)continue;
   const expired=r.noteBased?now>r.until:now-r.wall>1500;
   if(expired){r.ended=true;r.phase='ended';r.markers.push({at:r.end,text:r.mode==='typing'?'Typing end':'Signal paused'});}
   else if(r.noteBased)r.end=Math.min(c.time,r.end+Math.max(0,now-(r.frameWall??now)));
   r.frameWall=now;
  }
  this.rows=this.rows.filter(r=>r.identity===c.identity&&r.end>=turn);
  return this.rows;
 }
}
export function drawMusicTimeline(ctx,rows,{time,period,trafficRange,layout,face='pixel',points=[],performance,captionActions=[],instagramScrollTrace}){
 const policy=interactionLabelPolicy(performance);
 const turn=Math.floor(time/period)*period,inner=trafficRange?.inner??140,outer=trafficRange?.outer??380;
 const angle=t=>(t-turn)/period*TAU-Math.PI/2,point=(t,r)=>({x:450+Math.cos(angle(t))*r,y:450+Math.sin(angle(t))*r});
 ctx.save();ctx.sceneGroup='music';ctx.lineCap='round';ctx.lineJoin='round';
 for(const row of rows){
  if(row.end<turn||row.start>time)continue;
  if(row.mode==='guitar'&&instagramScrollTrace!==undefined)continue;
  // Maps has one data-driven yellow trace; retain its typing/search/voice music.
  if(row.mode==='panning'&&row.service!=='spotify')continue;
  const colour=row.instrument==='drums'?row.mode==='typing'?'#a9c6eb':['search','drop','voice'].includes(row.mode)?'#e8b6b1':'#e6d18d':musicColour(row),radius=Math.min(outer-22,Math.max(inner+58,inner+(outer-inner)*({guitar:.48,typing:.65,panning:.58,search:.58,drop:.58,voice:.65}[row.mode]??.55)));
  ctx.strokeStyle=colour;ctx.fillStyle=colour;ctx.sceneKey=row.id;ctx.sceneDepth=7;
  const samples=row.samples.filter(s=>s.at>=turn&&s.at<=time);
  for(let i=1;i<samples.length;i++){
   const a=samples[i-1],b=samples[i],active=a.playing&&b.playing;
   ctx.globalAlpha=active?.68:.24;ctx.lineWidth=active?1+clamp(b.progress)*2.1:.7;ctx.setLineDash(active?[]:[2,5]);
   ctx.beginPath();ctx.arc(450,450,radius,angle(a.at),angle(b.at));ctx.stroke();
   if(active&&row.mode==='typing'){const p=point(b.at,radius),q=point(b.at,radius+3+9*clamp(b.progress));ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.stroke();}
  }
  ctx.setLineDash([]);ctx.globalAlpha=1;
  const markers=row.markers.filter(m=>m.at>=turn&&m.at<=time&&(row.mode!=='panning'||m.text==='Panning')),chosen=markers.slice(-16);if(!chosen.length&&!row.ended&&row.mode!=='panning')chosen.push({at:Math.max(turn,row.start),text:row.mode==='guitar'?row.stage:'Typing'});
  for(const marker of chosen){
   const key=row.id+'/'+marker.at+'/'+marker.text;
   const label=layout?.labels.get(key)?.title??musicMarkerTitle(row,marker,captionActions);if(!label)continue;
   const panning=row.mode==='panning';
   if(panning&&!marker.anchor){
    let near=null,distance=751;for(const p of points){if(!p.arc||!p.burst||!(row.service==='spotify'?['spotify']:['google_maps','maps']).includes(p.burst.service))continue;const d=Math.max(0,p.burst.start-marker.at,marker.at-p.burst.end);if(d<distance){near=p;distance=d;}}
    marker.anchor={radius:near?.arc.radius??radius};
   }
   const localRadius=marker.anchor?.radius??radius,dot=point(marker.at,localRadius);ctx.fillStyle=colour;ctx.beginPath();ctx.arc(dot.x,dot.y,1.8,0,TAU);ctx.fill();
   const font=dialFont(face,10);ctx.font=font;ctx.textBaseline='middle';ctx.textAlign='left';
   const width=Math.max(panning?104:0,ctx.measureText(label.toUpperCase()).width+10),height=panning?25:17;
   const candidates=[localRadius-22,localRadius+22,localRadius-46,localRadius+46].map(r=>{const p=point(marker.at,r);return{x:Math.max(8,Math.min(892-width,p.x-width/2)),y:p.y-height/2,width,height};}).filter(b=>!(b.x<548&&b.x+b.width>352&&b.y<515&&b.y+b.height>385));
   const box=layout?.label(key,key,'music',policy.musicMax,candidates)||(!layout?candidates[0]:null);if(!box)continue;
   box.title=label;
   if(panning){ctx.strokeStyle=colour;ctx.lineWidth=.8;ctx.globalAlpha=.65;ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(dot.x,dot.y);ctx.lineTo(Math.max(box.x,Math.min(box.x+box.width,dot.x)),Math.max(box.y,Math.min(box.y+box.height,dot.y)));ctx.stroke();ctx.setLineDash([]);ctx.globalAlpha=1;}
   ctx.beginSceneLabel?.(box);ctx.fillStyle='#06090f';ctx.fillRect(box.x,box.y,width,height);ctx.fillStyle=colour;ctx.font=font;
   if(panning){ctx.strokeStyle=colour;ctx.lineWidth=.8;ctx.strokeRect(box.x,box.y,width,height);}
   ctx.fillText(label.toUpperCase(),box.x+5,box.y+8.5);
   if(panning){const strength=clamp(marker.strength),value=Math.round(strength*100);ctx.font='500 9px "Space Grotesk", sans-serif';ctx.textAlign='right';ctx.fillText(value+'%',box.x+width-5,box.y+8.5);ctx.textAlign='left';ctx.globalAlpha=.2;ctx.fillRect(box.x+5,box.y+18,width-10,2);ctx.globalAlpha=.9;ctx.fillRect(box.x+5,box.y+18,(width-10)*strength,2);}
   ctx.globalAlpha=1;ctx.endSceneLabel?.();
  }
 }
 ctx.restore();ctx.sceneGroup=null;ctx.sceneKey=null;
}
