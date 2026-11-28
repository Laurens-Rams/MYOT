import {AppVoiceLimits,voiceConnection} from './app-voice-limits.js';
import {ServiceContacts} from './app-services.js';
import {patchInput} from './patch-input.js';
import {loadSwitchSettings} from './app-switch-settings.js';
import {loadSoundSettings} from './sound-transitions.js';
import {VoiceRevealSession} from './voice-reveal-session.js';
import {AppVoiceOutput} from './app-voice-output.js';
import {clipStore} from './song/voice-store.js';
export const VOICE_APPS=['Instagram','WhatsApp','Google Maps','YouTube','Spotify','TikTok','Snapchat','Signal','Telegram','Discord','Messenger','Reddit','Pinterest','LinkedIn','X','Netflix','Twitch','SoundCloud','Slack','Zoom','Dropbox','ChatGPT','Apple Music','Gmail','Google Drive','Google Meet','Google Photos','Microsoft Teams','Outlook'];
export class AppVoiceStore {
 constructor({store=clipStore}={}){this.store=store;this.cache=new Map();}
 async get(app){if(!this.cache.has(app))this.cache.set(app,this.store('get',`app-voice:${app}`).catch(e=>{this.cache.delete(app);throw e;}));return this.cache.get(app);}
 async put(app,value){if(!VOICE_APPS.includes(app))throw Error('Choose an app.');await this.store('put',`app-voice:${app}`,value);this.cache.set(app,Promise.resolve(value));}
}
export const appVoiceStore=new AppVoiceStore();
export class AppVoiceChanges {
 constructor(){this.previous=new Map();}
 update(rows,enabled){const starts=[];for(const r of rows){const old=this.previous.get(r.track);if(!r.ready){this.previous.delete(r.track);continue;}this.previous.set(r.track,r);if(enabled&&old?.identity===r.identity&&old.app!==r.app&&r.app)starts.push(r);}return starts;}
 reset(){this.previous.clear();}
}
export class AppVoices {
 constructor({api,owner,onStatus=()=>{},onError=()=>{},store=appVoiceStore,createSession=options=>new VoiceRevealSession(options),readInput=patchInput,settings=loadSoundSettings,limits=new AppVoiceLimits(),output=new AppVoiceOutput()}={}){Object.assign(this,{api,owner,onStatus,onError,store,createSession,readInput,settings,limits,output});this.services=new Map();this.sessions=new Map();this.changes=new AppVoiceChanges();this.requests=new Map();this.auto=new Map();this.tails=new Set();}
 layers(){return [...this.sessions.values(),...this.tails];}
 get enabled(){return this.layers().some(s=>s.enabled||s.starting);}
 update(state,{enabled=false}={}){
  this.state=state;const prefs=loadSwitchSettings(globalThis.localStorage),options=this.settings(),rows=[];
  for(let track=1;track<=5;track++){
   if(!this.services.has(track))this.services.set(track,new ServiceContacts());
   const input=this.readInput(state,track,false,this.services.get(track),prefs),d=input.device;
   const muted=d?.muted||state.graph?.graph?.nodes?.find(n=>n.id===`track-${track}`)?.params.muted;
   const simulated=(state.simulations||(state.simulation?[state.simulation]:[])).some(s=>s.track===track);
   const ready=input.measured&&d?.wifi?.associated!==false&&d?.admitted&&!muted&&!simulated&&!state.output?.panic&&!state.connection_lost;
   const identity=`${state.graph?.session}|${d?.id}|${input.data?.stream_id}|${d?.wifi?.association_epoch}|${d?.wifi?.reception_resets}`;
   const app=input.serviceView?.primary||null,row={track,identity,app,ready,...voiceConnection(state,d)};rows.push(row);
   if(row.phone&&row.app)this.limits.record(row);
   const active=this.auto.get(track);
   if(active){
    if(!enabled||!options.appVoices||!ready||active.identity!==identity)this.cancel(track);
    else if(active.app!==app)this.cancel(track,{hold:!!app,fade:!app});
   }
  }
  for(const s of this.layers())s.update(state);
  for(const s of this.tails)if(!s.enabled&&!s.starting){this.tails.delete(s);s.destroy();}
  const starts=this.changes.update(rows,enabled&&options.appVoices);
  for(const r of starts){this.auto.set(r.track,r);void this.play(r.track,r.app,{automatic:true}).catch(e=>this.onError(e.message));}
 }
 cancel(track,{hold=false,fade=false}={}){
  this.requests.set(track,(this.requests.get(track)||0)+1);this.auto.delete(track);
  for(const s of this.layers().filter(s=>s.voiceTrack===track)){
   if(hold&&s.enabled)continue;
   this.limits.release(s.voiceReservation);
   if(fade&&s.enabled)s.fadeOut(.15);else s.stop();
  }
 }
 fadePrevious(track,current=null){for(const s of this.layers())if(s.voiceTrack===track&&s!==current)s.fadeOut(.15);}
 async play(track,app,{automatic=false}={}){
  if(!Number.isInteger(track)||track<1||track>5)throw Error('Choose a phone from 1 to 5.');
  if(!automatic)this.auto.delete(track);
  const row=automatic?this.auto.get(track):null;if(automatic&&!row)return;
  const request=(this.requests.get(track)||0)+1;this.requests.set(track,request);
  for(const s of this.layers())if(s.voiceTrack===track&&s.starting){this.limits.release(s.voiceReservation);s.stop();}
  let token,session;
  try{
   const sample=await this.store.get(app);
   if(this.requests.get(track)!==request)return;
   if(!sample){
    this.fadePrevious(track);
    if(automatic){this.auto.delete(track);this.onStatus({track,phase:'missing',message:`${app}: add a recording in App voices.`});return;}
    throw Error(`Add a recording for ${app} first.`);
   }
   const options=this.settings();
   if(automatic){
    const allowance=this.limits.reserve(row,options);token=allowance.token;
    if(!token){this.auto.delete(track);this.fadePrevious(track);this.onStatus({track,phase:'limited',message:`Phone ${track} · ${allowance.reason}`});return;}
   }
   const previous=this.sessions.get(track);if(previous)this.tails.add(previous);
   session=this.createSession({api:this.api,appOutput:this.output,onStatus:s=>this.onStatus({...s,app:session.app})});session.owner=this.owner;session.app=app;session.voiceTrack=track;session.voiceReservation=token;this.sessions.set(track,session);session.update(this.state);
   await session.play(track,{sample,pitchOffset:options.appVoicePitchLift??4,quickSeconds:options.voiceMode==='quick'?options.voiceSeconds:null,journeySpeed:options.journeySpeed,maxSeconds:options.voiceMode==='quick'?null:options.journeyLimit,fadeInSeconds:.15});
   if(this.requests.get(track)!==request)return;
   if(session.enabled&&token)this.limits.commit(token);
   this.fadePrevious(track,session);
  }catch(error){if(this.requests.get(track)===request){this.fadePrevious(track);throw error;}}
  finally{this.limits.release(token);}
 }
 setPitch(value){for(const s of this.layers())s.setPitch(value);}
 setEffects(values){for(const s of this.layers())s.setEffects(values);}
 stop(){for(let t=1;t<=5;t++)this.cancel(t);this.changes.reset();this.output.close();}
 destroy(){this.stop();for(const s of this.layers())s.destroy();this.sessions.clear();this.tails.clear();}
}
