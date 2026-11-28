import {loadNeutralApps,neutralAppProfile} from './neutral-app-textures.js';
import {drumTextureBlend} from './drum-texture-activity.js';
import {synthActionEffects} from './synth-action-effects.js';
import {TEXTURE_INSTRUMENTS,textureLibrary} from './texture-settings.js';
const modules=new WeakMap();
export class TextureRoutes {
 constructor({actions=synthActionEffects,now=()=>performance.now()/1000,readNeutralApps=loadNeutralApps}={}){this.readNeutralApps=readNeutralApps;this.actions=actions;this.now=now;this.routes=[];this.drumActivity=new Map();this.settings=textureLibrary();this.playing=false;this.bypassed=false;}
 routeState(instrument){return this.readRoute?.(instrument)??this.current;}
 identity(phone,s=this.current){return `${s?.graph?.session}|${s?.devices?.find(d=>d.track===phone-1)?.id}|${s?.graph?.graph?.studio?.assignments?.[phone-1]}|${s?.graph?.tracks?.find(t=>t.track===phone)?.generation}`;}
 setDrumActivity(phone,status,now=this.now()){
  this.drumActivity.set(phone,{at:now,identity:this.identity(phone,this.routeState('drums')),seconds:status?.activitySeconds??0,gate:status?.activityGain??0,phase:status?.voiceEngaged?'voice':status?.phase});
  for(const r of this.routes)if(r.instrument==='drums'&&r.phone===phone)this.update(r);
 }
 connect(ctx,source,instrument,phone){
  if(!TEXTURE_INSTRUMENTS[instrument]||!ctx.audioWorklet||typeof AudioWorkletNode==='undefined')return source;
  const normal=this.makeRoute(ctx,source,instrument,phone,false);return instrument==='synth'?this.makeRoute(ctx,normal,instrument,phone,true):normal;
 }
 makeRoute(ctx,source,instrument,phone,action){
  const input=ctx.createGain(),dry=ctx.createGain(),wet=ctx.createGain(),output=ctx.createGain();wet.gain.value=0;source.connect(input);input.connect(dry);dry.connect(output);wet.connect(output);
  const r={ctx,input,dry,wet,output,instrument,phone,action};this.routes.push(r);this.update(r);return output;
 }
 async prepare(ctx){await Promise.all(this.routes.filter(r=>r.ctx===ctx&&(r.params?.enabled||r.instrument==='neutral')&&r.active).map(r=>this.ensure(r)));}
 async ensure(r){if(r.node||r.loading)return r.loading;if(r.disposed||r.ctx.state==='closed')return;
  r.loading=(async()=>{let ready=modules.get(r.ctx);if(!ready){ready=r.ctx.audioWorklet.addModule(new URL('./texture-worklet.js',import.meta.url).href);modules.set(r.ctx,ready);}await ready;if(r.disposed||r.ctx.state==='closed')return;
   const enabled=r.active&&r.params.enabled;
   r.node=new AudioWorkletNode(r.ctx,'airfield-textures',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{...r.neutralMeta,settings:{...r.params,enabled},bpm:this.current?.graph?.graph?.studio?.shared?.bpm??120,lease:enabled?1.2:0}});r.node.onprocessorerror=()=>this.fail(r,'Texture processing stopped; original sound restored. Reload to retry.');r.input.connect(r.node);r.node.connect(r.wet);this.update(r);
  })().catch(e=>this.fail(r,e.message));return r.loading;
 }
 fail(r,message){r.failed=true;r.error=message;r.node?.disconnect();r.node=null;this.update(r);globalThis.dispatchEvent?.(new CustomEvent('airfield-texture-error',{detail:message}));}
 configure(settings,bypassed=false){this.settings=textureLibrary(settings);for(const k of Object.keys(this.settings))this.settings[k].hold=settings?.[k]?.hold===true;this.bypassed=bypassed;for(const r of this.routes)this.update(r);}
 state(state,playing,{routeState=null}={}){this.current=state;this.readRoute=routeState;this.playing=!!playing;if(!playing)this.drumActivity.clear();this.actions.setPlaying?.(this.playing&&!this.bypassed);for(const r of this.routes)this.update(r);}
 update(r){if(r.disposed||r.ctx.state==='closed')return;const s=this.routeState(r.instrument),g=s?.graph?.graph,i=r.phone-1,device=s?.devices?.find(d=>d.track===i),track=g?.nodes?.find(n=>n.id===`track-${r.phone}`),assignment=g?.studio?.assignments?.[i];
  // The outgoing route owns its effect memory until its final gain reaches zero.
  // App selection alone must not bypass or reset an audible texture.
  const identity=this.identity(r.phone,s);
  const active=this.playing&&!this.bypassed&&s?.running!==false&&!s?.connection_lost&&s?.source?.state!=='error'&&!s?.output?.panic&&!track?.params?.muted&&!device?.muted&&device?.admitted!==false&&device?.wifi?.associated!==false&&s?.graph?.tracks?.find(t=>t.track===r.phone)?.fresh!==false&&g?.nodes?.find(n=>n.id===r.instrument)?.params?.enabled!==false&&assignment===r.instrument;
  const action=r.action?this.actions.read(s,r.phone,this.now(),active):null;
  let appProfile=null;
  if(r.instrument==='neutral'){
   const prefs=this.readNeutralApps();
   // The outgoing instrument retains the last chosen texture until its audio
   // route finishes fading. Current app selection belongs to the incoming one.
   const outgoing=this.current?.graph?.graph?.studio?.assignments?.[i]!=='neutral';
   appProfile=outgoing&&r.lastAppProfile?r.lastAppProfile:neutralAppProfile(s,r.phone,prefs);
   if(!outgoing)r.lastAppProfile=appProfile;
   r.neutralMeta={profileKey:appProfile.key,fadeSeconds:prefs.fade};
  }
  const p=r.action?(action?.texture||{enabled:false}):appProfile?.settings||this.settings[r.instrument],blend=r.action?(action?.gain??0):r.instrument==='drums'?drumTextureBlend(this.drumActivity.get(r.phone),p,this.now(),identity):1; r.params=p;
  const reset=r.identity!==identity||r.active&&!active;r.identity=identity;r.active=active;
  if(active&&(p.enabled||r.instrument==='neutral')&&!r.failed&&!r.node&&!r.loading)void this.ensure(r);
  const on=!!(active&&(p.enabled||r.instrument==='neutral')&&r.node&&(r.instrument!=='drums'||p.control!=='maps'||blend>.001));
  const wet=on?blend:0,at=r.ctx.currentTime;
  if(r.wetLevel!==wet){
   r.dry.gain.setTargetAtTime(1-wet,at,.015);r.wet.gain.setTargetAtTime(wet,at,.015);r.wetLevel=wet;
  }
  if(!r.node)return;
  const bpm=g?.studio?.shared?.bpm??120,last=r.controls;
  const changed=!last||last.on!==on||last.bpm!==bpm||last.profile!==r.neutralMeta?.profileKey||
   last.fade!==r.neutralMeta?.fadeSeconds||last.params!==p&&(
    Object.keys(last.params).length!==Object.keys(p).length||Object.keys(p).some(key=>last.params[key]!==p[key]));
  if(reset||changed){
   r.node.port.postMessage({...r.neutralMeta,settings:{...p,enabled:on&&p.enabled},bpm,lease:on?1.2:0,reset:!!(reset||last?.on&&!on)});
   r.controls={on,bpm,profile:r.neutralMeta?.profileKey,fade:r.neutralMeta?.fadeSeconds,params:p};
   r.renewedAt=at;
  }else if(on&&at-r.renewedAt>=.35){
   r.node.port.postMessage({lease:1.2});r.renewedAt=at;
  }
 }
 disconnect(ctx){this.routes=this.routes.filter(r=>{if(r.ctx!==ctx)return true;r.disposed=true;for(const n of [r.input,r.dry,r.wet,r.output,r.node])n?.disconnect();return false;});}
}
