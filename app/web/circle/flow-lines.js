import {serviceForHost} from '../app-services.js';

// Service identification belongs to Patch. The circle owns only these visual inks.
// Brand palette accents, plus a darker Spotify variant to distinguish WhatsApp.
// Sources and original palette choices:
// ../outputs/brand-colour-sources.json. Multicolour brands need an accent choice;
// Instagram's brand spectrum is projected along a connection, not a logo copy.
const colours = {
  'VPN':'#c4b5fd',
  'WhatsApp':'#25d366', 'Instagram':'#ff0069', 'Google Maps':'#fbbc04',
  'YouTube':'#ff0033', 'Spotify':'#14833b', 'TikTok':'#25f4ee', 'Snapchat':'#fffc00',
  'Signal':'#3b45fd', 'Telegram':'#229ed9', 'Discord':'#5865f2', 'Messenger':'#0866ff',
  'Reddit':'#ff4500', 'Pinterest':'#e60023', 'LinkedIn':'#0a66c2', 'X':'#ffffff',
  'Netflix':'#e50914', 'Twitch':'#9146ff', 'SoundCloud':'#ff5500', 'Slack':'#36c5f0',
  'Zoom':'#0b5cff', 'Dropbox':'#0061fe', 'ChatGPT':'#ffffff', 'Apple Music':'#fa243c',
  'Gmail':'#fc413d', 'Google Drive':'#0ebc5f', 'Google Meet':'#fec700',
  'Google Photos':'#3186ff', 'Microsoft Teams':'#6264a7', 'Outlook':'#0078d4'
};
export function serviceId(label) {
  return typeof label === 'string' ? label.toLowerCase().replaceAll(' ', '_') : null;
}
export const SERVICE_STYLES = Object.freeze({
  ...Object.fromEntries(Object.entries(colours).map(([label,colour])=>[serviceId(label),{label,colour}])),
  instagram:{label:'Instagram',colour:colours.Instagram,
    gradient:['#ffd600','#ff7a00','#ff0069','#d300c5','#7638fa'],gradientStops:[0,.04,.18,.55,1],
    labelGradient:['#ff0069','#d300c5','#7638fa']},
  spotify:{label:'Spotify',colour:colours.Spotify,
    gradient:['#1ed760','#14833b'],gradientStops:[0,.22],labelColour:'#14833b'},
  unknown:{label:'Other / unidentified',colour:'#8c9aaf'}
});
// Keep the warm tip short; most of the Instagram link is pink and purple.
export function serviceInk(ctx,service,x1,y1,x2,y2) {
  const style=SERVICE_STYLES[service] || SERVICE_STYLES.unknown;
  if (!style.gradient) return style.colour;
  const ink=ctx.createLinearGradient(x1,y1,x2,y2);
  style.gradient.forEach((colour,index)=>ink.addColorStop(style.gradientStops?.[index]??index/(style.gradient.length-1),colour));
  return ink;
}

export function serviceLabelInk(ctx,service,x1,y1,x2,y2){
  const style=SERVICE_STYLES[service]||SERVICE_STYLES.unknown;
  if(style.labelColour)return style.labelColour;
  if(!style.labelGradient)return serviceInk(ctx,service,x1,y1,x2,y2);
  const ink=ctx.createLinearGradient(x1,y1,x2,y2);
  style.labelGradient.forEach((colour,index)=>ink.addColorStop(index/(style.labelGradient.length-1),colour));
  return ink;
}

// These accents describe an already supplied cue; they never infer an action
// from a service name or recolour an entire connection as an exact action.
export function cueColour(action){
  if(action.service==='google_maps'){
    if(action.kind==='maps_search')return '#ea4335';
    if(action.kind==='maps_typing')return '#4285f4';
  }
  return (SERVICE_STYLES[action.service]||SERVICE_STYLES.unknown).colour;
}
export function cueLabelInk(ctx,action,x1,y1,x2,y2){
  return action.service==='google_maps' ? cueColour(action)
    : serviceLabelInk(ctx,action.service,x1,y1,x2,y2);
}

export function serviceCssInk(style,labels=false){
  if(labels&&style.labelColour)return style.labelColour;
  const colours=labels&&style.labelGradient||style.gradient;
  if(!colours)return style.colour;
  const stops=labels&&style.labelGradient?null:style.gradientStops;
  return 'linear-gradient(90deg,'+colours.map((c,i)=>c+' '+100*(stops?.[i]??i/(colours.length-1))+'%').join(',')+')';
}

export function serviceTextInk(service){
  const colour=(SERVICE_STYLES[service]||SERVICE_STYLES.unknown).colour;
  const [r,g,b]=colour.slice(1).match(/../g).map(h=>{
    const v=parseInt(h,16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
  });
  return .2126*r+.7152*g+.0722*b>.179?'#06090f':'#ffffff';
}

export function namedService(host, outer=false) {
  return outer ? null : serviceId(serviceForHost(host));
}

export const flowKey=e=>e[2]==null||e[15]==='bin'||e[15]==='annotation'?null:JSON.stringify([e[4],e[2],e[16]??0]);
const opens=e=>e[4]==='tcp'&&e[8].includes('SYN')&&!e[8].includes('ACK');
const closes=e=>e[4]==='tcp'&&e[8].some(f=>f==='FIN'||f==='RST');
const idleMs=e=>e[4]==='udp'?15000:120000;

export class FlowNames {
  constructor(){this.flows=new Map();}
  clear(){this.flows.clear();}
  observe(event){
    const e=[...event],key=flowKey(e);
    if(key===null)return e;
    let state=this.flows.get(key);
    if(!state||opens(e)||e[0]-state.last>idleMs(e))state={last:e[0],ttl:idleMs(e),evidence:null};
    const names=e[3]==='up'?e[10].filter(n=>n[0]==='SNI'):[];
    if(names.length){
      const services=new Set(names.map(n=>namedService(n[1],n[2])));
      const service=services.size===1?[...services][0]:null;
      const conflict=state.evidence && (state.evidence.service!==service || state.evidence.ambiguous);
      state.evidence=Object.freeze({service:conflict?null:service,
        ambiguous:!!conflict||services.size>1||names.some(n=>n[2]),
        name:names[0][1],packet:e[1],at:e[0],transport:e[4]});
    }
    e[17]=state.evidence;state.last=e[0];
    // Touch order gives a bounded least-recently-observed cache.
    this.flows.delete(key);
    if(!closes(e))this.flows.set(key,state);
    if(this.flows.size>4096)this.flows.delete(this.flows.keys().next().value);
    return e;
  }
  prune(now){for(const[key,state]of this.flows)if(now-state.last>state.ttl)this.flows.delete(key);}
}

export function serviceStyle(e){return SERVICE_STYLES[e?.[17]?.service]||SERVICE_STYLES.unknown;}

// Visit every event even when drawing is thinned, so omitted marks never create
// a made-up adjacency. Each segment joins actual successive same-flow packets.
export function connectionSegments(events, limit = 12000, namedOnly = false) {
  const last = new Map();
  const segments = [];
  const candidates = namedOnly
    ? events.reduce((count, event) => count + Number(Boolean(event[17]?.service)), 0)
    : events.length;
  const step = Math.max(1, Math.ceil(candidates / limit));
  let total = 0;
  for (const [index, event] of events.entries()) {
    const key = flowKey(event);
    if (key === null) continue;
    const previous = last.get(key);
    // An unidentified packet still breaks adjacency between two named packets.
    last.set(key, event);
    if (!previous || opens(event) || closes(previous)) continue;
    const gap = event[0] - previous[0];
    if (gap < 0 || gap > idleMs(event)) continue;
    const service = event[17]?.service;
    if (namedOnly && (!service || previous[17]?.service !== service)) continue;
    const sampleIndex = namedOnly ? total : index;
    total++;
    if (sampleIndex % step === 0) segments.push([previous, event]);
  }
  return {segments, total, thinned: step > 1};
}
