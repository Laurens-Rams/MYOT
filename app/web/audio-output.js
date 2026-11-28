import {ShakeRoutes} from './shake-routes.js';
import {envelopeValue,soundVoice} from './sound-transitions.js';
import {TextureRoutes} from './texture-routes.js';
import {detailModes} from './moving-details.js';
import {movementDistortion,setDistortion} from './movement-distortion.js';
// One reusable stereo pair per phone. Instruments retain their own sound design.
export const OUTPUT_KEY='airfield-audio-output-v1';
export const PHONE_COUNT=5;
export const OUTPUT_CHANNELS=PHONE_COUNT*2;
export function outputSettings(value={}){
 return {mode:'speakers',deviceId:'',
  label:'System audio',spatial:value.spatial!==false,
  spread:Number.isFinite(value.spread)?Math.max(0,Math.min(1,value.spread)):1,
  distance:Number.isFinite(value.distance)?Math.max(0,Math.min(1,value.distance)):.5,detailModes:detailModes(value.detailModes)};
}
function stored(){try{return outputSettings(JSON.parse(localStorage.getItem(OUTPUT_KEY)||'{}'));}catch{return outputSettings();}}
export class InstrumentOutput {
 constructor({settings=stored(),devices=globalThis.navigator?.mediaDevices,onError=()=>{}}={}){
  this.textures=new TextureRoutes();this.shake=new ShakeRoutes();this.drumBuses=new WeakMap();
  this.roomMicPhones=new Set();this.pianoGates=new Set();
  this.settings=outputSettings(settings);this.devices=devices;this.onError=onError;this.contexts=new Map();this.fadeRoutes=[];this.routeEnvelopes=new Map();this.trafficRoutes=[];this.traffic=new Map();this.movement=new Map();this.distortion=new Map();
 }
 scoped(instrument){
  const output=this;return new Proxy(this,{get(target,key){if(key==='connectPhone')return (ctx,source,phone,options={})=>output.connectPhone(ctx,source,phone,{...options,instrument});const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
 }
 get enabled(){return false;}
 createContext(){
  const context=new (globalThis.AudioContext||globalThis.webkitAudioContext)({latencyHint:'interactive'});
  this.lastSampleRate=context.sampleRate;
  return context;
 }
 async prepare(context){await this.textures.prepare(context);}
 connectBackground(context,source){source.connect(context.destination);}
 connectPhone(context,source,phone,{traffic=true,transition=true,texture=true,destination=null,instrument=null}={}){
  if(!Number.isInteger(phone)||phone<1||phone>PHONE_COUNT)throw Error('Choose a phone from 1 to 5.');
  if(traffic)source=this.trafficSource(context,source,phone);
  // The cue, packet, roll and voice layers belong to the same phone kit. Mix
  // at the insert, keeping the explicitly dry roll and the wet kit independent.
  if(instrument==='drums'&&transition&&!destination){
   let buses=this.drumBuses.get(context);
   if(!buses){buses=new Map();this.drumBuses.set(context,buses);}
   const key=phone*2+Number(texture),existing=buses.get(key);
   if(existing){source.connect(existing);return;}
   const bus=context.createGain();
   bus.channelCount=2;bus.channelCountMode='explicit';bus.channelInterpretation='speakers';
   source.connect(bus);buses.set(key,bus);source=bus;
  }
  if(texture)source=this.textures.connect(context,source,instrument,phone);
  if(transition){const gain=context.createGain();source.connect(gain);source=gain;const route={context,phone,gain,instrument};this.fadeRoutes.push(route);this.applyRouteEnvelope(route);}
  if(instrument==='piano'){
   const gate=context.createGain();gate.gain.value=this.roomMicPhones.has(phone)?0:1;
   source.connect(gate);source=gate;this.pianoGates.add({context,phone,gate});
  }

  source=this.shake.connect(context,source,phone);
  source.connect(destination||context.destination);
 }
 setRoomMicActive(phone,active){
  if(this.roomMicPhones.has(phone)===active)return;
  if(active)this.roomMicPhones.add(phone);else this.roomMicPhones.delete(phone);
  for(const route of this.pianoGates)if(route.phone===phone){
   route.gate.gain.setTargetAtTime(active?0:1,route.context.currentTime,active?.003:.025);
  }
 }
 setRouteEnvelope(phone,instrument,envelope){
  // Keep the unscoped form for external/silent test routes.
  if(envelope===undefined){envelope=instrument;instrument=null;}
  const key=`${phone}|${instrument? soundVoice(instrument):'*'}`;
  this.routeEnvelopes.set(key,envelope);
  for(const route of this.fadeRoutes)if(route.phone===phone&&soundVoice(route.instrument)===soundVoice(instrument))this.applyRouteEnvelope(route);
 }
 finishingFade(phone,instrument){
  return this.fadeRoutes.some(route=>{
   if(route.phone!==phone||soundVoice(route.instrument)!==instrument||route.context.state!=='running')return false;
   const e=route.scheduled;
   return e?.from>0&&e.to===0&&e.duration>0&&route.context.currentTime<e.start+e.duration;
  });
 }
 applyRouteEnvelope(route){
  const {context,phone,gain,instrument=null}=route;
  if(context.state==='closed')return;
  const e=this.routeEnvelopes.get(`${phone}|${instrument?soundVoice(instrument):'*'}`),now=performance.now(),at=context.currentTime;
  const param=gain.gain,previous=route.scheduled;
  const continuing=previous&&e?.duration>0;
  // Audio contexts and the page clock need not advance together. A reversal
  // must start at the gain actually playing, never jump to a page-clock estimate.
  const from=continuing?envelopeValue(previous,at):envelopeValue(e,now);
  if(continuing&&param.cancelAndHoldAtTime){
   param.cancelAndHoldAtTime(at);
   // An active ramp is already anchored by the hold. A completed ramp
   // needs a new anchor here or the next fade reaches back into the gap.
   if(at>=previous.start+previous.duration||at<=previous.start)param.setValueAtTime(from,at);
  }else{
   param.cancelScheduledValues(at);
   param.setValueAtTime(from,at);
  }
  const duration=e?Math.max(0,e.start+e.duration-now)/1000:0,to=e?.to??1;
  if(e)param.linearRampToValueAtTime(to,at+duration);
  route.scheduled={from,to,start:at,duration};
 }
 trafficSource(context,source,phone){
  if(!context.createOscillator)return source;
  const pulse=context.createGain(),depth=context.createGain(),osc=context.createOscillator();
  pulse.gain.value=1;depth.gain.value=0;osc.frequency.value=24;osc.type='sine';
  const distortion=movementDistortion(context,source);if(distortion)source=distortion.out;
  const presence=context.createBiquadFilter?.();
  if(presence){presence.type='peaking';presence.frequency.value=1700;presence.Q.value=.7;presence.gain.value=0;source.connect(presence);presence.connect(pulse);}
  else source.connect(pulse);
  osc.connect(depth);depth.connect(pulse.gain);osc.start();
  this.trafficRoutes.push({context,phone,pulse,depth,osc,presence,distortion});
  const value=this.traffic.get(phone);if(value)this.setTraffic(phone,value.burst,value.enabled);
  this.setMovement(phone,this.movement.get(phone)||0);
  this.setDistortion(phone,this.distortion.get(phone)||0);
  return pulse;
 }
 setDistortion(phone,energy=0){
  const amount=Number.isFinite(energy)?Math.max(0,Math.min(1,energy)):0;this.distortion.set(phone,amount);
  for(const route of this.trafficRoutes)if(route.phone===phone)setDistortion(route,amount);
 }
 setMovement(phone,energy=0){
  const amount=Number.isFinite(energy)?Math.max(0,Math.min(1,energy)):0;this.movement.set(phone,amount);
  for(const route of this.trafficRoutes)if(route.phone===phone&&route.presence&&route.context.state!=='closed'){
   const at=route.context.currentTime,p=route.presence;
   p.frequency.setTargetAtTime(900+1800*amount,at,.025);p.Q.setTargetAtTime(.7+1.3*amount,at,.025);
   p.gain.cancelScheduledValues(at);p.gain.setTargetAtTime(4*amount,at,.02);
   // The audio thread clears a stuck control even if the UI stops ticking.
   p.gain.setTargetAtTime(0,at+.25,.06);
  }
 }
 setTraffic(phone,burst=0,enabled=false){
  burst=Number.isFinite(burst)?Math.max(0,Math.min(1,burst)):0;this.traffic.set(phone,{burst,enabled});
  this.trafficRoutes=this.trafficRoutes.filter(route=>route.context.state!=='closed');
  for(const route of this.trafficRoutes)if(route.phone===phone){
   const amount=enabled?burst*.22:0,at=route.context.currentTime;
   route.pulse.gain.setTargetAtTime(1-amount,at,.025);route.depth.gain.setTargetAtTime(amount,at,.025);
  }
 }
 disconnect(context){
  for(const route of this.pianoGates)if(route.context===context){route.gate.disconnect();this.pianoGates.delete(route);}
  for(const bus of this.drumBuses.get(context)?.values()||[])bus.disconnect();
  this.drumBuses.delete(context);
  this.textures.disconnect(context);this.shake.disconnect(context);
  this.fadeRoutes=this.fadeRoutes.filter(r=>{if(r.context!==context)return true;try{r.gain.disconnect();}catch{}return false;});
  this.trafficRoutes=this.trafficRoutes.filter(voice=>{
   if(voice.context!==context)return true;
   try{voice.osc.stop();voice.osc.disconnect();voice.depth.disconnect();voice.pulse.disconnect();voice.presence?.disconnect();if(voice.distortion)for(const node of Object.values(voice.distortion))node.disconnect();}catch{}
   return false;
  });
 }
 save(settings){this.settings=outputSettings(settings);try{localStorage.setItem(OUTPUT_KEY,JSON.stringify(this.settings));}catch{}return this.settings;}
}
export const instrumentOutput=new InstrumentOutput();
