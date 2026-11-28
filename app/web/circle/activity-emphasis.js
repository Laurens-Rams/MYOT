import {actionPackets} from './actions.js';
import {scaledPayload} from './burst-slots.js';

const lifts={typing:2.1,typing_pulse:2.1,text_send:3.6,send:3.6,send_candidate:3,receive:2.8,
  photo_like_send:3.2,media_upload:3.2,voice_note_recording_pulse:3.2,voice_note_pause_pulse:2.6};
const callKinds=new Set(['call','audio','video']);
const prefer=(a,b)=>!a || b.lift>a.lift ? b : a;

// Exact references identify a supporting burst. Call lamps only establish a
// same-service period; keep that weaker relationship explicit in inspection.
export function activityEmphasis(groups,actions=[],time=Infinity) {
  const matched=new Map(),result=new Map();
  function add(burst,evidence){
    if(burst?.service===evidence.action.service)matched.set(burst,prefer(matched.get(burst),evidence));
  }
  for(const action of actions) {
    if(action.time>time)continue;
    if(lifts[action.kind]){
      for(const packet of actionPackets(action,groups))
        add(groups.owners.get(packet),{action,lift:lifts[action.kind],basis:'packet',packet:packet[1]});
    }else if(callKinds.has(action.kind)&&Number.isFinite(action.until)){
      const end=Math.min(time,action.until);
      if(end<action.time)continue;
      for(const burst of groups.bursts){
        if(burst.service!==action.service||burst.end<action.time||burst.start>end)continue;
        if(burst.packets.some(p=>p[6]>0&&p[0]>=action.time&&p[0]<=end))
          add(burst,{action,lift:1.8,basis:'context'});
      }
    }
  }
  if(!matched.size)return result;
  for(const link of groups.links){
    const a=matched.get(link.from),b=matched.get(link.to);
    const evidence=a&&b?prefer(a,b):a||b;
    if(evidence)result.set(link,evidence);
  }
  return result;
}

export function connectionWidth(bytes,emphasis=null,service=null,ceiling=1,arrivalBytes=null){
  const strength=Math.min(1,Math.log2(1+scaledPayload(bytes,service,ceiling)/256)/Math.log2(1025));
  // Keep ordinary exchanges fine while giving high-volume transfers more width.
  // The explicit activity accent remains separate from measured byte volume.
  const base=Math.min(15.5,.65+14.85*strength**2.2+(emphasis?.lift||0)*(.8+.2*strength));
  // Instagram's incoming endpoint gains a bounded rate accent. One MiB in a
  // one-second window reaches the full six-unit lift at its retained 1× range.
  // This is observed decoder arrival, not scroll speed or recovered link speed.
  const rate=service==='instagram'&&Number.isFinite(arrivalBytes)
    ? Math.min(1,scaledPayload(arrivalBytes,service,ceiling)/65536)**.8 : 0;
  return base+6*rate;
}
