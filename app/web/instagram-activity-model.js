// Direct service contact and measured traffic, separate from inferred chat actions.
import {applyAppOpeningGuard,openingSuppressed,openingWindows} from './app-opening-policy.js';
export const DOWNLOAD_BURST_BYTES = 64 * 1024;
export const CONTACT_AGE_MS = 2000;
export const instagramCueNotes = {
  feed: 'Scroll-like means a content download and a separate Instagram exchange occurred close together. The 0–100 strength rises with repeated matches. Quiet means no recent matching traffic. A return swipe can be quiet, and Reels or Stories can match.',
  media: 'A fresh phone handshake named an Instagram content server. A feed, Reel, Story or chat can use that server.',
  downloads: 'At least 64 KiB arrived on Instagram connections in one second. The feed can also load while untouched.',
  call: 'Setup is a Meta call negotiation. Path contact is a checked round trip. Media active is a matched audio or video stream. Media likely has its own verified call connection, with the app inferred from nearby Meta setup.',
  audio: 'Audio-like traffic on a connection matched to the Meta call. ↑ is from this phone. ↓ is to this phone. The outgoing rate takes priority when both are active.',
  video: 'Video-like traffic on a connection matched to the Meta call. ↑ is from this phone. ↓ is to this phone. Video packets can continue briefly after a camera switch.'
};

export function metaCallCues(data,running,settings={}) {
  data=applyAppOpeningGuard(data);
  const now=data?.now_ms, v=data?.meta_call_evidence, t=v?.sample_ms;
  const since=data?.patchCueSince??-Infinity;
  const available=!!(running && data?.stream_id && ['active','held','waiting'].includes(data.state) &&
    data.capture_health?.capture_ready!==false && ['meta-call-traffic-v1','meta-call-traffic-v2'].includes(v?.schema) && v.available===true &&
    Number.isFinite(t) && Number.isFinite(now) && since<t && t<=now && now-t<=1000);
  const rate=(k,show)=>{
    const up=v?.[k+'_mbps'], down=v?.schema==='meta-call-traffic-v2'?v[k+'_in_mbps']:null;
    const direction=Number.isFinite(up)&&up>0?'↑':Number.isFinite(down)&&down>0?'↓':null;
    const on=available && v.call===true && !!direction;
    const mbps=on?(direction==='↑'?up:down):null;
    return {available,on,mbps,direction:on?direction:null,
      detail:on?(show?direction+' '+Math.round(mbps*1000)+' kb/s':direction):available?'':'—',title:instagramCueNotes[k]};
  };
  const audio=rate('audio',settings.audioShowValue!==false), video=rate('video',settings.showValue!==false);
  const setup=available && v.call===true && v.setup===true && Number.isFinite(v.setup_ms) &&
    since<v.setup_ms && v.setup_ms<=now && now-v.setup_ms<=2000;
  const path=available && v.schema==='meta-call-traffic-v2' && v.call===true && Number.isFinite(v.path_ms) &&
    since<v.path_ms && v.path_ms<=now && now-v.path_ms<=2000;
  const on=setup||path||audio.on||video.on;
  const phase=audio.on||video.on?(v.media_link==='concurrent_ice'?'Media likely':'Media active'):
    path?(v.path_link==='concurrent_ice'?'ICE contact':'Path contact'):setup?'Setup':'';
  return {call:{available,on,detail:available?phase:'—',title:instagramCueNotes.call},audio,video};
}

// Each sample is labelled with the time the receiver produced this reading.
// Keeping it separate from the Internet byte bins also keeps the WhatsApp
// overlays, their stream identities and their saved settings independent.
export function instagramCallPlotInput(data,running) {
  if (!data) return data;
  const v=data.meta_call_evidence, cues=metaCallCues(data,running);
  const t=cues.call.available?v.sample_ms:data.now_ms;
  const signal=k=>({valid:cues[k].on,mbps:cues[k].mbps,
    stream:'meta-'+k+'-'+cues[k].direction,direction:cues[k].direction,reason:instagramCueNotes[k]});
  return {stream_id:data.stream_id&&data.stream_id+'/meta-call',state:data.state,now_ms:data.now_ms,
    bins:Number.isFinite(t)?[{t,state:cues.call.available?'active':'unavailable',audio:signal('audio'),video:signal('video')}]:[]};
}

export function instagramCallContext(data,previous) {
  if (data?.selected==='instagram') return true;
  if (data?.selected!=='neutral' || previous && previous!=='Instagram') return false;
  const idle=data.inactivity??data.bins?.at(-1)?.inactivity;
  if (idle?.service==='instagram' || previous==='Instagram') return true;
  return data.decoder?.names?.some(h=>h?.group==='instagram_endpoints' && h.late===false &&
    h.source==='connection handshake' && Number.isFinite(h.t) && h.t<=data.now_ms && data.now_ms-h.t<=15000)??false;
}

export function instagramContentHandshake(item) {
  if (item?.source !== 'connection handshake' || item.group !== 'instagram_endpoints' || item.late !== false) return false;
  const host = typeof item.name === 'string' ? item.name.toLowerCase().replace(/\.$/, '') : '';
  return host === 'cdninstagram.com' || host.endsWith('.cdninstagram.com');
}

// Shared per-phone control for Patch, Details and a future instrument parameter.
// Null means the reader cannot score this phone. Zero means no supported pulse.
export function instagramFeedControl(data, running, app=data?.selected, since=data?.patchCueSince??-Infinity) {
  data=applyAppOpeningGuard(data);
  const v=data?.instagram_feed, now=data?.now_ms;
  const labels={scroll_like:'Scroll-like',quiet:'Quiet',loading:'Loading',unclear:'Unclear',unavailable:'Waiting'};
  const waiting={state:'unavailable',available:false,on:false,strength:null,detail:'Waiting',title:instagramCueNotes.feed};
  if (app!=='instagram' || !running || !data?.stream_id || !['active','held','waiting'].includes(data.state) ||
      data.capture_health?.capture_ready===false || data.reader_recovery?.state==='recovering' ||
      v?.schema!=='instagram-feed-v1' || !Object.hasOwn(labels,v.state) ||
      !Number.isFinite(now) || !Number.isFinite(v.sample_ms) || now<v.sample_ms || now-v.sample_ms>750 ||
      v.sample_ms<=since) return waiting;
  const on=v.state==='scroll_like', n=v.strength;
  if (v.state==='unavailable' || (n!==null && (!Number.isInteger(n) || n<0 || n>100)) ||
      (on && (!(n>0) || !Number.isFinite(v.matched_ms) || v.matched_ms>v.sample_ms ||
        v.matched_ms<=since || now-v.matched_ms>=(v.release_ms??850))) ||
      (!on && n!==null && n!==0) || (v.state==='quiet' && n!==0)) return waiting;
  return {state:v.state,available:n!==null,on,strength:n,detail:labels[v.state],title:instagramCueNotes.feed};
}

// This verified per-phone signal can arrive before the main service label switches.
// Keep its zero visible briefly so a performer can see the release.
export class InstagramFeedMeter {
  update(data,running,app) {
    const feed=instagramFeedControl(data,running,'instagram',-Infinity);
    const now=data?.now_ms;
    if(!feed.available || data?.stream_id!==this.stream || now<this.clock)this.lastMatch=null;
    if(feed.on)this.lastMatch=data.instagram_feed.matched_ms;
    this.stream=data?.stream_id;
    this.clock=now;
    const recent=this.lastMatch!=null && now>=this.lastMatch && now-this.lastMatch<=2400;
    return {...feed,visible:app==='instagram'||(feed.available&&recent)};
  }
}

export function instagramTrafficCues(data, running) {
  const now = data?.now_ms;
  const usable = !!(running && data?.stream_id && Number.isFinite(now) &&
    ['active','held','waiting'].includes(data.state) && data?.capture_health?.capture_ready !== false);
  const since = data?.patchCueSince ?? -Infinity;
  const names = data?.decoder?.names;
  const mediaAvailable = usable && Array.isArray(names);
  const mediaOn = mediaAvailable && names.some(item => instagramContentHandshake(item) &&
    !openingSuppressed(data,'instagram',item.t,now) &&
    Number.isFinite(item.t) && since < item.t && item.t <= now && now-item.t <= CONTACT_AGE_MS);

  const bins = usable && Array.isArray(data.bins) ? data.bins.slice(-4) : [];
  const last = bins.at(-1)?.t;
  const complete = bins.length === 4 && now >= last && now-last <= 1500 &&
    !openingWindows(data,'instagram').some(w=>last>=w.from&&last-1000<w.until) &&
    bins.every((bin,index) => bin.t === last-250*(3-index) && bin.t-250 >= since &&
      typeof bin.state==='string' && bin.state !== 'unavailable' &&
      Number.isFinite(bin.bytes?.instagram?.[1]) && bin.bytes.instagram[1] >= 0);
  const incoming = complete ? bins.reduce((n,bin)=>n+bin.bytes.instagram[1],0) : null;
  const burst = complete && incoming >= DOWNLOAD_BURST_BYTES;
  return {
    media:{available:mediaAvailable, on:mediaOn, detail:mediaAvailable ? '' : '—', title:instagramCueNotes.media},
    downloads:{available:complete, on:burst, incoming,
      detail:burst ? (incoming >= 1000000 ? (incoming/1000000).toFixed(1)+' MB/s' : Math.round(incoming/1000)+' kB/s') : complete ? '' : '—',
      title:instagramCueNotes.downloads}
  };
}
