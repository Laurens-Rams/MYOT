import {instrumentSelection} from './instrument-title.js';
import {serviceId,SERVICE_STYLES} from './flow-lines.js';
import {CIRCLE_HISTORY_MS} from './circle-time.js';

const NEUTRAL_CONFIRM_MS=1500,REPEAT_MERGE_MS=8000;
// This feed carries saved routing and app estimates, not the audio browser's
// switch events. Missing readings are not switches. Snapshot only named choices.
export class InstrumentHistory {
  constructor(){this.reset();}
  reset(identity=null){this.identity=identity;this.events=[];this.current=null;this.previous=null;this.neutral=null;this.last=null;this.sequence=0;}
  observe(context,view,time,identity){
    if(identity&&this.identity!==identity)this.reset(identity);
    if(Number.isFinite(time)&&this.last!==null&&time<this.last)this.reset(identity);
    const selected=instrumentSelection(context,view);
    if(!Number.isFinite(time)||!selected){this.neutral=null;return;}
    const oldTime=this.last;this.last=time;
    if(['neutral','none'].includes(selected.id)){
      if(!this.neutral||oldTime===null||time-oldTime>1500)this.neutral={time};
      if(this.current&&time-this.neutral.time>=NEUTRAL_CONFIRM_MS){
        this.current.end=this.neutral.time;this.previous=this.current;this.current=null;
      }
      return; // Never paint a free-standing Neutral/Silent instrument name.
    }
    this.neutral=null;
    const service=serviceId(view?.primary);
    if(!service||service==='unknown'||!SERVICE_STYLES[service])return;
    if(this.current?.instrument===selected.id&&this.current.service===service){
      this.current.observedThrough=time;return;
    }
    if(!this.current&&this.previous?.instrument===selected.id&&this.previous.service===service&&time-this.previous.end<REPEAT_MERGE_MS){
      this.current=this.previous;this.current.end=null;this.current.observedThrough=time;return;
    }
    if(this.current){this.current.end=time;this.previous=this.current;}
    const event={key:'instrument/'+(++this.sequence)+'/'+time,time,end:null,observedThrough:time,
      selectionEvidence:view?.selectionEvidence,service,name:selected.name,instrument:selected.id,automatic:selected.automatic,initial:this.events.length===0};
    this.events.push(event);this.current=event;
    while(this.events.length>1&&this.events[0].end!==null&&this.events[0].end<time-CIRCLE_HISTORY_MS)this.events.shift();
  }
  read(){return this.events.map(e=>({...e}));}
}

export function instrumentIntervals(events,time,period){
  const start=Math.floor(time/period)*period;
  return events.filter(e=>e.service&&SERVICE_STYLES[e.service]&&!['neutral','none'].includes(e.instrument)&&e.time<=time&&(e.end??Infinity)>start).map(e=>
    ({...e,from:Math.max(start,e.time),to:Math.min(time,e.end??time),continued:e.time<start,key:e.key+'/'+start}));
}

// An instrument and its source app share one action and one layout reservation.
// No independent instrument layer can outlive or detach from the app label.
export function pairedAppLabels(appLabels,events,time,period){
  const intervals=instrumentIntervals(events,time,period);
  const pairedServices=new Set(intervals.map(e=>e.service)),usedTotals=new Set();
  const pairs=intervals.map(e=>{
    const total=!usedTotals.has(e.service)?appLabels.find(a=>a.service===e.service&&a.traffic):null;
    if(total)usedTotals.add(e.service);
    return {key:e.key,kind:'app_instrument',label:SERVICE_STYLES[e.service].label,service:e.service,time:e.from,end:e.end,
      selectionEvidence:e.selectionEvidence,instrument:{id:e.instrument,name:e.name},traffic:total?.traffic,packetIds:total?.packetIds||[],amounts:total?.amounts||[],
      detail:`${SERVICE_STYLES[e.service].label} · ${e.name}. Saved Mind Your Own Traffic instrument selection associated with the app estimate when observed${e.continued?'; continuing from the previous revolution':''}. Missing readings and brief Neutral returns do not create new labels. This is not an audio-playback event or proof of a screen opening.`};
  });
  return [...pairs,...appLabels.filter(a=>!pairedServices.has(a.service))];
}
