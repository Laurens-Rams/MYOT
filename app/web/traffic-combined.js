import {grooveBar,PhraseLevel} from './drum-expressive.js';
import {TrafficDrumSustain} from './traffic-playing.js';
import {kitSettings} from './traffic-kit.js';
import {pocketBar} from './drum-pocket.js';
import {probabilityBar,responsiveBar} from './drum-probability.js';

// Traffic earns the build level independently of proximity. Expressive drums
// also let distance raise the intervening kicks without inventing burst credit.
export class TrafficDrumCombined extends TrafficDrumSustain {
 update(sample,now,timing,beats=1,params={}){
  this.params=kitSettings(params);
  if(this.params.combined_response==='packets'){this.level=this.sustained=this.progress=this.required=this.window=0;this.active=true;return false;}
  if(this.params.combined_response==='expressive'){this.expressive??=new PhraseLevel(this.started??now);this.expressive.update(sample,now,timing,beats,params);for(const k of ['level','active','sustained','progress','required','window'])this[k]=this.expressive[k];return false;}
  const result=super.update(sample,now,timing,beats);
  this.required=this.params.combined_build_s;return result;
 }
 pulseLevel(e){
  if(e.up+e.down<256||e.at<this.lastBurst)return 0;
  if(e.at-this.lastBurst>.6+1e-9)this.runStart=e.at;
  this.lastBurst=e.at;this.sustained=Math.max(0,e.at-this.runStart);
  const base=e.up+e.down>=5000?2:1,max=this.params.combined_max_level;
  return Math.min(max,base+Math.floor((this.sustained+1e-9)/this.params.combined_build_s*(max-base)));
 }
}

export function combinedBar(bar,level,timing,params={}){
 if(params.combined_response==='packets')return [];
 if(params.combined_response==='expressive')return grooveBar(bar,level,timing,params);
 if(['responsive','arrival'].includes(params.combined_response))return responsiveBar(bar,level,timing,params);
 if(params.combined_response==='probability')return probabilityBar(bar,level,timing,params);
 if(params.combined_response==='pocket')return pocketBar(bar,level,timing,params);
 const p=kitSettings(params),events=[];
 const add=(note,beat,velocity,gain)=>{if(gain>0)events.push({type:'note',note,at:timing.timeFor(bar*4+beat),velocity:Math.max(1,Math.min(120,Math.round(velocity*gain))),foundation:true});};
 // The same four kicks remain at every level, including quiet.
 for(const beat of [0,1,2,3])add(36,beat,112,p.kick_gain*p.combined_pulse_gain);
 const hats=level>=4?[0,.5,1,1.5,2,2.5,3,3.5]:level>=3?[.5,1.5,2.5,3.5]:level>=1?[1.5,3.5]:[];
 for(const beat of hats)add(38,beat,beat%1?60:38,p.hat_gain);
 if(level>=2)for(const beat of [1,3])add(37,beat,level>=4?86:76,p.snare_gain);
 return events.sort((a,b)=>a.at-b.at);
}

export function queueCombinedAccents(track,response){
 for(const hit of response){
  // Traffic strengthens a clocked kick, never weakens it or adds a flam.
  const same=track.events.find(e=>e.note===hit.note&&Math.abs(e.at-hit.at)<.08);
  if(same){
   if(hit.layered)same.velocity=Math.max(same.velocity,hit.velocity);
   else if(hit.answer&&same.foundation&&same.note!==36){track.events=track.events.filter(e=>e!==same);track.events.push(hit);}
   else same.velocity=Math.max(same.velocity,hit.velocity);
   continue;
  }
  // Let one traffic colour replace the quiet foundation hat in its slot.
  if(!hit.layered)track.events=track.events.filter(e=>!(e.foundation&&Math.abs(e.at-hit.at)<.08&&
   ((e.note===38&&hit.type!=='bass'&&hit.note!==36)||e.note===37&&[37,41].includes(hit.note))));
  track.events.push(hit);
 }
}
