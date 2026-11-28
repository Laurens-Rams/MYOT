import {PianoActivityEffects} from './piano-activity-effects.js';
import {WhatsAppCueGate} from './whatsapp-live-cues.js';
import {synthActivitySettings} from './synth-activity-settings.js';
import {ACTION_EFFECTS,actionTexture} from './synth-action-settings.js';
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
const ORDER=['call','recording','video','photo','send','typing'];
const level=(m,now)=>m.from+(m.goal-m.from)*smooth((now-m.at)/Math.max(.001,m.seconds));
const rest=managed=>({managed,gain:0,filter:0,texture:null,effect:null,condition:null,native:null,previous:false,live:false});
// A single per-phone cycle is shared by the browser texture, native racks and
// existing call filter. Repeated consumers and receiver polls cannot advance it.
export class SynthActionEffects {
 constructor({readSettings=synthActivitySettings,now=()=>performance.now()/1000}={}){this.readSettings=readSettings;this.now=now;this.activity=new PianoActivityEffects('synth');this.tracks=new Map();this.previews=new Map();this.playing=true;}
 clear(){this.activity.clear();this.tracks.clear();this.previews.clear();}
 stopPreview(){this.previews.clear();for(const m of this.tracks.values())for(const r of m.rules.values())if(r.preview){r.until=-Infinity;r.preview=null;}}
 setPlaying(playing){if(!playing)this.clear();this.playing=!!playing;}
 preview(when,track){const m=this.tracks.get(track);if(!this.playing||!m?.live)return {ok:false,message:'Start sound with a connected Synth Field phone first.'};const rule=this.readSettings().actionEffects?.rules.find(r=>r.when===when&&r.enabled&&r.effects.length);if(!rule)return {ok:false,message:'Enable this condition and choose an effect first.'};this.previews.set(track,{when,serial:Symbol(),until:this.now()+Math.max(3,rule.attack+2,rule.hold)});return {ok:true,message:`Trying the next ${ACTION_EFFECTS[rule.effects[(m.rules.get(when)?.count??0)%rule.effects.length]].label} on Phone ${track}.`};}
 read(state,track,now=this.now(),enabled=true){
  const prior=this.tracks.get(track);if(prior&&now<prior.now&&prior.now-now<.1)now=prior.now;
  const options=this.readSettings(),config=options.actionEffects,managed=!!(options.enabled&&config?.enabled),a=this.activity.read(state,track,now,enabled&&this.playing&&managed,options);
  if(!managed||!a.live){this.tracks.delete(track);this.previews.delete(track);return rest(managed);}
  let m=this.tracks.get(track);if(!m||m.identity!==a.identity||now<m.now){m={identity:a.identity,rules:new Map(),cues:new WhatsAppCueGate()};this.tracks.set(track,m);}m.now=now;m.live=true;
  const device=state.devices?.find(d=>d.track===track-1),data=state.wifi?.phones?.find(p=>p.id===device?.id)?.phone_activity;
  const cue=m.cues.update(data,true,a.identity,now,options).cue;
  let preview=this.previews.get(track);if(preview&&now>=preview.until){this.previews.delete(track);preview=null;}
  for(const rule of config.rules){
   let r=m.rules.get(rule.when);if(!r){r={count:0,down:false,from:0,goal:0,at:now,seconds:0,until:-Infinity};m.rules.set(rule.when,r);}
   const held=rule.when==='recording'||rule.when==='call',condition=rule.when==='recording'?a.recording:rule.when==='call'?(a.call||a.connecting):false;
   const pulse=cue?.type===rule.when,manual=preview?.when===rule.when,manualStart=manual&&r.preview!==preview.serial;
   if(manualStart)r.preview=preview.serial;
   const start=rule.enabled&&rule.effects.length&&((held&&condition&&!r.down)||(!held&&pulse)||manualStart);
   if(start){r.effect=rule.effects[r.count%rule.effects.length];r.count++;r.from=0;r.goal=rule.amount;r.at=now;r.seconds=rule.attack;r.until=manual?preview.until:now+rule.hold;}
   const down=rule.enabled&&rule.effects.length&&(held?condition||manual:now<r.until);
   if(!rule.enabled||!rule.effects.includes(r.effect)){r.effect=null;r.from=r.goal=0;}
   else if(!down&&r.goal!==0){r.from=level(r,now);r.goal=0;r.at=now;r.seconds=rule.release;}
   else if(down&&r.goal!==rule.amount){r.from=level(r,now);r.goal=rule.amount;r.at=now;r.seconds=rule.attack;}
   r.down=!!condition;r.gain=level(r,now);r.rule=rule;
  }
  for(const key of [...m.rules.keys()])if(!config.rules.some(r=>r.when===key))m.rules.delete(key);
  const active=ORDER.map(key=>m.rules.get(key)).find(r=>r?.effect&&(r.goal>0||r.gain>.0001));
  if(!active)return m.result={...rest(true),live:true};
  const {effect,gain,rule}=active,kind=ACTION_EFFECTS[effect].kind;
  return m.result={managed:true,live:true,effect,condition:rule.when,gain,cycle:active.count,preview:preview?.when===rule.when,filter:kind==='filter'?gain:0,texture:kind==='texture'?actionTexture(effect,rule.sounds[effect]):null,native:kind==='native'?effect:null,previous:kind==='previous'};
 }
}
export const synthActionEffects=new SynthActionEffects();
