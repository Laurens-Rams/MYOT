// One accepted shake signal for circle growth and music, also while settings are open.
import {PhoneRadioMotion} from './phone-radio-motion.js';
import {VisualShakeGate,shakeSettings} from './circle/centre-shake.js';
import {positionSettings} from './circle/position-settings.js';
import {nearPositionWeight} from './circle/single-phone-motion.js';
export class CircleShakeSource {
 constructor({state,visuals}){this.state=state;this.visuals=visuals;this.voices=new Map();}
 read(now){
  const s=this.state(),v=this.visuals()||{},settings=shakeSettings(v),position=positionSettings(v),seen=new Set();
  const live=!!s&&s.running!==false&&!s.connection_lost&&!s.output?.panic;
  const devices=s?.wifi?.phones?s.wifi.phones.map(w=>({...s.devices?.find(d=>d.id===w.id),id:w.id,track:w.track,wifi:w})):s?.devices||[];
  const rows=[];
  for(const d of devices){if(!Number.isInteger(d.track)||d.track<0||d.track>4)continue;const w=d.wifi||{},track=d.track+1;
   const identity=[d.id,w.association_epoch,w.reception_resets].join('/');seen.add(track);let voice=this.voices.get(track);
   if(!voice||voice.identity!==identity){voice={identity,radio:new PhoneRadioMotion(),gate:new VisualShakeGate(),trigger:0,active:false};this.voices.set(track,voice);}
   const frame=voice.radio.update({id:d.id,associated:w.associated,association_epoch:w.association_epoch,reception_resets:w.reception_resets,motion:w.motion,csi_spatial:w.csi_spatial,movement_settings:w.movement_settings},live,now);
   const valid=live&&w.associated&&w.registered!==false&&!w.waiting_to_rejoin&&w.calibrated&&!w.calibration?.capture&&w.signal_fresh&&!w.held&&Number.isFinite(w.closeness);
   const close=valid?nearPositionWeight(Math.round(w.closeness*100)/100,position.positionNear/100,position.positionFull/100):0;
   const active=voice.gate.update(frame,valid&&close>0,settings);
   if(active&&!voice.active)voice.trigger++;voice.active=active;
   rows.push({track,id:d.id,identity,active,trigger:voice.trigger,level:active&&Number.isFinite(frame.controlLevel)?Math.max(0,Math.min(1,frame.controlLevel*settings.shakeSensitivity))*close:0,rate:frame.rateFresh?frame.controlRate:null,at:now});
  }
  for(const track of this.voices.keys())if(!seen.has(track))this.voices.delete(track);
  return rows;
 }
}
