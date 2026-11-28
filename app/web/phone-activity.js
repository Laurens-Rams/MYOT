import {el} from './dom.js';
import {detailedTraffic,liveTrafficTail} from './traffic-detail.js';
import {activitySettings,loadActivitySettings,VideoTrace,AudioTrace,callTracePaths} from './phone-activity-model.js';
import {ChatCluePanel} from './chat-clue-preview.js';
import {instagramCallContext,instagramCallPlotInput,instagramCueNotes,InstagramFeedMeter} from './instagram-activity-model.js';
import {MapsActivityMeter,mapsCueNotes,mapsSummaryNotes} from './maps-activity-model.js';
import {playbackReadings, recentPlayback} from './spotify-playback.js';
import {SpotifyActivityMeter, spotifyActionLabels} from './spotify-activity-model.js';

export const APP_NAMES={instagram:'Instagram',google_maps:'Google Maps',whatsapp:'WhatsApp',spotify:'Spotify',neutral:'Neutral'};
export function bytes(value){
 const n=Math.max(0,Number(value)||0);
 return n>=1e6?`${(n/1e6).toFixed(1)} MB`:n>=1000?`${(n/1000).toFixed(1)} kB`:`${Math.round(n)} B`;
}
export function activityView(data,running=true,windowMs=10000){
 const live=running&&data&&['active','held','waiting'].includes(data.state);
 const traffic=live?data.traffic||{}:{};
 const clues=live&&data.protocol_evidence?.usable?data.protocol_evidence.recent||[]:[];
 const detail=clues.map(c=>c.label).filter(Boolean).join(' · ');
 const idle=live?(data.inactivity||data.bins?.at(-1)?.inactivity):null;
 const idleName=APP_NAMES[idle?.service]||'App';
 const delay=Math.ceil((idle?.delay_ms||8000)/1000);
 const instagramQuiet=live&&data.selected==='neutral'&&idle?.service==='instagram';
 const idleNote=idle&&idle.phase!=='off'?({checking:`${idleName} quiet · ${Math.ceil((idle.remaining_ms||0)/1000)}s until Neutral`,inactive:`Traffic timeout · ${delay}s`,return_check:`Checking ${idleName} return`,uncertain:data?.selected==='neutral'?'Neutral · unassigned traffic':'App held · unassigned traffic',unavailable:'Timeout reset · input gap',learning:'Waiting for substantial service activity',active:`Inactivity check ready · ${delay}s after a clear drop`})[idle.phase]:null;
 return {live,app:instagramQuiet?'Instagram · quiet':data?.selected?APP_NAMES[data.selected]||data.selected:'No app guess yet',
  detail:!running?'Reception stopped':!live?'Waiting for usable traffic':detail||((traffic.up||0)+(traffic.down||0)>0?`${bytes((traffic.up||0)+(traffic.down||0))}/s · ${traffic.packets||0} packets/s`:'No new payload'),
  note:!live?data?.reason||'Join a phone using the receiver.':instagramQuiet?'Last recognised service · instrument Neutral · screen not observed':idleNote||(data.state==='held'?'Last app guess held · screen not observed':'Service inferred from traffic · screen not observed'),
  up:traffic.up||0,down:traffic.down||0,packets:traffic.packets||0,
  bins:live?(data.bins||[]).filter(b=>b.t>data.now_ms-windowMs&&b.t<=data.now_ms):[],now:data?.now_ms||0};
}
// Fixed across phones and time: log compression keeps small transfers visible
// without a new peak resizing every other burst. Bin duration stays explicit.
export const GRAPH_RATE_MAX=10e6;
export function trafficLevel(binBytes,maximum=GRAPH_RATE_MAX,scale='log',binMs=250){
 const rate=Math.max(0,Number(binBytes)||0)*1000/binMs;
 return Math.min(1,scale==='linear'?rate/maximum:Math.log1p(rate/1000)/Math.log1p(maximum/1000));
}
export function graphPeak(bins){
 let peak=0;
 for (const bin of bins) {
  if (bin.state === 'unavailable') continue;
  const rate = Math.max(Number(bin.up)||0,Number(bin.down)||0)*1000/(bin.bin_ms||250);
  peak = Math.max(peak,rate);
 }
 return peak;
}
// Draw each burst separately. Quiet intervals and missing samples both lift
// the pen, while availability and the numeric reading distinguish the states.
export function areaPaths(bins,now,direction,width=600,height=100,windowMs=10000,maximum=GRAPH_RATE_MAX,scale='log',closed=true){
 const x=t=>Math.max(0,Math.min(width,(t-now+windowMs)*width/windowMs));
 let path='', open=false, start=0, end=0, bytes=0, duration=0;
 function flush(){
  const left=x(start), right=x(end), y=height*(1-trafficLevel(bytes,maximum,scale,duration));
  if (!open) path+='M'+left+','+height+' ';
  path+='L'+left.toFixed(1)+','+y.toFixed(1)+' L'+right.toFixed(1)+','+y.toFixed(1)+' ';
  open=true;
 }
 function close(){
  if (!duration) return;
  flush();
  path+='L'+x(end)+','+height+(closed?' Z ':' ');
  duration=0; open=false;
 }
 for (const bin of bins) {
  const ms=bin.bin_ms||250, left=bin.t-ms, value=Number(bin[direction])||0;
  if (bin.state==='unavailable' || value<=0) { close(); continue; }
  if (duration && left!==end) close();
  if (duration && ms===duration && value===bytes) { end=bin.t; continue; }
  if (duration) flush();
  start=left; end=bin.t; bytes=value; duration=ms;
 }
 close();
 return path.trimEnd();
}

// Use the receiver clock for short position steps between completed 250 ms
// batches. A delayed batch leaves at most one interval of empty space.
export function packetStepOffset(clock,end,windowMs){
 return -600*Math.min(250,Math.max(0,clock-end))/windowMs;
}
const svgNode=(tag,attrs={})=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);return n;};
export class PhoneActivityPanel{
 constructor(track,{onExpand,compact=false,cuePanel}={}){
  this.track=track;this.trace=new VideoTrace();this.audioTrace=new AudioTrace();
  this.app=el('strong',{class:'phone-activity-app'},'No app guess yet');
  this.detail=el('span',{class:'phone-activity-detail'},'Join a phone using the receiver.');
  this.note=el('small',{class:'phone-activity-note'});
  if (!compact) {
   this.feedControl=new InstagramFeedMeter();
   this.feedValue=el('strong',{});
   this.feedMeter=el('meter',{class:'feed-strength',min:0,max:100,'aria-label':'Feed activity strength out of 100'});
   this.feedInfo=el('div',{class:'phone-feed-control',hidden:'','aria-label':'Instagram feed motion'},
    el('span',{},'Instagram feed motion'),this.feedValue,this.feedMeter,el('small',{},instagramCueNotes.feed));
   this.spotifyControl=new SpotifyActivityMeter();
   this.spotifyValue=el('strong',{});
   this.spotifyMeter=el('meter',{class:'feed-strength',min:0,max:100,'aria-label':'Spotify activity strength out of 100'});
   this.spotifyCues=el('div',{class:'maps-primary-cues'});
   this.spotifyEvidence=el('small',{hidden:''});
   this.spotifyInfo=el('div',{class:'phone-feed-control',hidden:'','aria-label':'Spotify activity'},
    el('span',{},'Spotify'),this.spotifyCues,this.spotifyValue,this.spotifyMeter,this.spotifyEvidence,
    el('small',{},'Playback cues use packet sizes and timing on verified Spotify connections.'));
   this.mapsControl=new MapsActivityMeter();
   this.mapsValue=el('strong',{});
   this.mapsMeter=el('meter',{class:'feed-strength',min:0,max:100,'aria-label':'Maps activity strength out of 100'});
   this.mapsExchanges=el('span',{title:mapsSummaryNotes.exchanges});
   this.mapsLoading=el('span',{title:mapsSummaryNotes.download});
   this.mapsTyping=el('span',{title:mapsCueNotes.maps_typing},'Typing-like');
   this.mapsSearch=el('span',{title:mapsCueNotes.maps_search},'Search-like');
   this.mapsVoice=el('span',{title:mapsCueNotes.maps_voice},'Voice search-like');
   this.mapsLoad=el('span',{title:mapsCueNotes.maps_load});
   this.mapsInfo=el('div',{class:'phone-feed-control maps-activity-control',hidden:'','aria-label':'Google Maps traffic'},
    el('span',{},'Google Maps'),
    el('div',{class:'maps-primary-cues'},this.mapsTyping,this.mapsSearch,this.mapsVoice),
    el('div',{class:'maps-strength-line'},el('span',{},'Activity strength'),this.mapsValue,this.mapsMeter),
    el('div',{class:'maps-summary-lines'},this.mapsLoad,this.mapsExchanges,this.mapsLoading),
    el('small',{},'Action cues are provisional patterns from one phone. Voice search includes silent listening. Loading size does not establish a new area. '+mapsCueNotes.maps_strength));
  }
  this.incoming=el('span',{class:'phone-activity-incoming'});
  this.outgoing=el('span',{class:'phone-activity-outgoing'});
  if (compact) {
   this.compactRates = [this.incoming, this.outgoing].map((node, index) => {
    const value = el('strong', {class:'packet-value'});
    node.hidden = true;
    node.append(
     el('span', {class:'patch-sr'}, index ? 'From phone ' : 'To phone '),
     el('span', {class:'packet-value', 'aria-hidden':'true'}, index ? '↑ ' : '↓ '),
     value
    );
    return value;
   });
  }
  this.packets=el('span',{class:'phone-activity-packets'});
  this.pause=el('button',{type:'button',class:'phone-activity-pause','aria-label':`Pause phone ${track} graph`,onclick:()=>{this.frozen=this.frozen?null:this.latest;this.pause.textContent=this.frozen?'Resume graph':'Pause graph';this.pause.setAttribute('aria-label',`${this.frozen?'Resume':'Pause'} phone ${track} graph`);if(this.latest)this.update(this.latest.data,this.latest.running,this.latest.settings,this.latest.displayApp);}},'Pause graph');
  this.chatClues=cuePanel ?? new ChatCluePanel();
  this.chart=svgNode('svg',{viewBox:'0 0 600 100',preserveAspectRatio:'none',role:'img','aria-label':`Phone ${track}: incoming and outgoing payload over the last ten seconds, fixed logarithmic scale from zero to 10 MB per second`});
  const ticks=[GRAPH_RATE_MAX,1e6,1e5,1e4,0];
  this.grid=svgNode('path',{d:ticks.map(rate=>`M0 ${100*(1-trafficLevel(rate/4))}H600`).join(' '),class:'phone-activity-grid'});
  this.down=svgNode('path',{class:'phone-activity-down-area'});this.up=svgNode('path',{class:'phone-activity-up-area'});
  this.video=svgNode('path',{class:'phone-activity-video-line'});
  this.audio=svgNode('path',{class:'phone-activity-audio-line'});
  this.videoFill=svgNode('path',{class:'phone-activity-video-fill'});
  this.audioFill=svgNode('path',{class:'phone-activity-audio-fill'});
  this.traces=svgNode('g',{class:'phone-activity-traces'});
  this.traces.append(this.down,this.videoFill,this.audioFill,this.up,this.video,this.audio);
  this.chart.append(this.grid,this.traces);
  if (compact) this.reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const labels=el('div',{class:'phone-activity-y-axis','aria-hidden':'true'},...ticks.map((rate,i)=>el('span',{style:`top:${100*(1-trafficLevel(rate/4))}%;transform:translateY(${i===0?'0':i===ticks.length-1?'-100%':'-50%'})`},rate?`${bytes(rate).replace('.0','')}/s`:'0')));
  this.labels=labels;
  this.scale=el('span',{title:'Fixed logarithmic scale: small bursts are expanded. The same amount always has the same height on every phone.'},'Fixed · small bursts expanded');
  this.history=el('span',{},'10 seconds ago');this.videoScale=el('span',{class:'phone-activity-video-scale'},'White · video 0–100');
  this.videoValue=el('span',{class:'phone-activity-video-value'});
  this.audioScale=el('span',{class:'phone-activity-audio-scale'},'Red · voice 0–100');
  this.audioValue=el('span',{class:'phone-activity-audio-value'});
  this.root=el('section',{class:'phone-activity-panel',hidden:'','aria-label':`Phone ${track} made visible`},
   el('div',{class:'phone-activity-graph'},el('div',{class:'phone-activity-legend'},this.incoming,this.outgoing,this.packets,this.pause),el('div',{class:'phone-activity-plot'},labels,this.chart),
    el('div',{class:'phone-activity-axis'},this.history,this.scale,this.videoScale,this.audioScale,el('span',{},'Now'))),
   el('div',{class:'phone-activity-info'},el('small',{},'APP GUESS'),
    el('div',{class:'phone-activity-heading'},this.app,
     onExpand?el('button',{type:'button',class:'phone-activity-expand',onclick:onExpand,'aria-label':`Expand phone activity settings for phone ${track}`},'Expand settings'):null),this.detail,
    el('div',{class:'phone-activity-call-values'},this.videoValue,this.audioValue),this.feedInfo,this.mapsInfo,this.spotifyInfo,this.chatClues.root,this.note));
 }
 update(data,running,settings,displayApp=this.chatClues.app??(instagramCallContext(data)?'instagram':data?.selected)){
  this.latest={data,running,settings,displayApp};
  if(this.frozen){data=this.frozen.data;running=this.frozen.running;displayApp=this.frozen.displayApp;}
  this.plotApp=displayApp;
  const p=settings?activitySettings(settings):loadActivitySettings(globalThis.localStorage),windowMs=p.windowSeconds*1000;
  if (this.feedInfo) {
   const feed=this.feedControl.update(data,running,displayApp);
   this.feedInfo.hidden=!feed.visible||!p.showClues;
   if (!this.feedInfo.hidden) {
    this.feedValue.textContent=feed.detail+(feed.strength==null?'':' · '+feed.strength+' / 100');
    this.feedMeter.hidden=feed.strength==null;
    if(feed.strength!=null)this.feedMeter.value=feed.strength;
   }
  }
  if (this.mapsInfo) {
   const maps=this.mapsControl.update(data,running,displayApp);
   this.mapsInfo.hidden=!maps.visible||!p.showClues;
   if(!this.mapsInfo.hidden){
    this.mapsValue.textContent=maps.strength==null?'Waiting':maps.strength+' / 100';
    this.mapsMeter.hidden=maps.strength==null;
    if(maps.strength!=null)this.mapsMeter.value=maps.strength;
    for(const [node,key,label] of [[this.mapsTyping,'maps_typing','Typing-like'],[this.mapsSearch,'maps_search','Search-like'],[this.mapsVoice,'maps_voice','Voice search-like']]){
     const reading=maps.readings[key];node.dataset.on=String(reading.on);
     node.textContent=label+(reading.on?' · Possible':'');
    }
    this.mapsExchanges.textContent=maps.summary.exchanges;
    this.mapsLoading.textContent=maps.summary.download;
    const load=maps.readings.maps_load;
    this.mapsLoad.textContent='Loading · '+load.detail;
   }
  }
  if(this.spotifyInfo){
   const spotify=this.spotifyControl.update(data,running,displayApp);
   this.spotifyInfo.hidden=(!spotify.visible&&!data?.patchSingleSong&&!data?.patchSpotifyTraffic&&!recentPlayback(data))||!p.showClues;
   if(!this.spotifyInfo.hidden){
    this.spotifyValue.textContent=spotify.strength==null?spotify.detail:spotify.strength+' / 100';
    this.spotifyMeter.hidden=spotify.strength==null;
    if(spotify.strength!=null)this.spotifyMeter.value=spotify.strength;
    this.spotifyEvidence.textContent=data?.patchPlaybackStatus || '';
    this.spotifyEvidence.hidden=!this.spotifyEvidence.textContent;
    const readings = playbackReadings(data,running,spotify.readings);
    this.spotifyCues.textContent=[...Object.entries(spotifyActionLabels),['spotify_loading','Loading']]
     .filter(([key])=>readings[key].on).map(([,label])=>label).join(' · ')||'No recent action cue';
   }
  }
  const callInput=displayApp==='instagram'?instagramCallPlotInput(data,running):data;
  const v=activityView(data,running,windowMs),signal=this.trace.update(callInput,running,p),current=signal.current;
  const audioSignal=this.audioTrace.update(callInput,running,p),audio=audioSignal.current;
  if (!this.compactRates) this.app.textContent=v.app;
  this.detail.textContent=v.detail;this.detail.title=v.detail;this.note.textContent=v.note;this.note.title=v.note;
  const rate=n=>p.units==='mbps'?`${(n*8/1e6).toFixed(2)} Mbps`:`${bytes(n)}/s`;
  const down = v.live ? rate(v.down) : '—', up = v.live ? rate(v.up) : '—';
  if (this.compactRates) {
   this.incoming.hidden = !v.live || !Number.isFinite(data?.traffic?.down);
   this.outgoing.hidden = !v.live || !Number.isFinite(data?.traffic?.up);
   this.compactRates[0].textContent = down;
   this.compactRates[1].textContent = up;
  } else {
   this.incoming.textContent = '↓ To phone  ' + down;
   this.outgoing.textContent = '↑ From phone  ' + up;
  }
  this.packets.textContent=`${v.live?v.packets:'—'} packets/s`;
  this.packets.hidden=!p.showPackets;this.detail.hidden=!p.showClues;
  const maximum=p.fixedMbps*1e6/8;
  const peak=this.updatePaths(data,v,p,signal,audioSignal);
  const overflow=peak>maximum;
  this.scale.textContent=overflow?`Peak ${rate(peak)} · above chart`:p.scale==='log'?'Fixed · small bursts expanded':'Fixed · linear';
  this.scale.title=p.scale==='log'?'Fixed logarithmic traffic scale. Video and audio have independent linear 0–100 scales.':'Fixed linear traffic scale. Video and audio have independent linear 0–100 scales.';
  this.scale.dataset.overflow=String(overflow);
  this.history.textContent=`${this.frozen?'Paused · ':''}${p.windowSeconds} s · ${data?.traffic_detail&&windowMs<=10000?p.detailMs:250} ms bins`;
  this.history.title=data?.traffic_detail?.note||'Quarter-second source data; fine detail unavailable until reception restarts.';
  // Pause graph freezes the graph only; this preview keeps following live clues.
  this.chatClues.update(this.latest.data,this.latest.running,p,{audio:audioSignal.current,video:current});
  this.chart.setAttribute('aria-label',`Phone ${this.track}: incoming and outgoing traffic, last ${p.windowSeconds} seconds. Video and audio overlays follow ${displayApp==='instagram'?'matched call traffic in the indicated direction':'outgoing call traffic'}. Independent 0–100 scales.`);
  const ticks=p.scale==='log'?[maximum,maximum/10,maximum/100,maximum/1000,0]:[maximum,maximum*.75,maximum*.5,maximum*.25,0];
  this.grid.setAttribute('d',ticks.map(n=>`M0 ${100*(1-trafficLevel(n/4,maximum,p.scale))}H600`).join(' '));
  for(const [i,label]of [...this.labels.children].entries()){label.textContent=ticks[i]?rate(ticks[i]):'0';label.style.top=100*(1-trafficLevel(ticks[i]/4,maximum,p.scale))+'%';}
  this.videoValue.hidden=!p.overlay||!p.showValue;
  const callSample=displayApp==='instagram'?callInput?.bins?.at(-1):null;
  const videoDir=callSample?.video?.direction, audioDir=callSample?.audio?.direction;
  this.videoValue.textContent=current.valid?`Video change ${videoDir?videoDir+' ':''}${current.value.toFixed(1)} / 100`:'Video change —';
  this.videoValue.title=current.valid?`${current.rawMbps.toFixed(3)} Mbps ${videoDir==='↓'?'incoming':'outgoing'} video-related traffic`:current.reason;
  this.root.dataset.video=current.valid?'following':'unavailable';
  this.audioValue.hidden=!p.audioOverlay||!p.audioShowValue;
  this.audioValue.textContent=audio.valid?`${audio.windowMs===100?'Audio pulses':'Audio traffic'} ${audioDir?audioDir+' ':''}${audio.value.toFixed(1)} / 100`:'Audio traffic —';
  this.audioValue.title=audio.valid?`${(audio.rawMbps*1000).toFixed(1)} kbps ${audioDir==='↓'?'incoming':'outgoing'} audio-like call traffic · ${audio.windowMs||1000} ms window`:audio.reason;
  this.root.dataset.audio=audio.valid?'following':'unavailable';
  this.root.dataset.state=v.live?'live':'unavailable';
 }
 updatePaths(data,view,p,video,audio){
  const compact=!!this.compactRates, live=!!view.live;
  const tail=live && p.windowSeconds<=10 ? liveTrafficTail(data) : null;
  const end=compact && live ? tail?.through_ms ?? data.bins?.at(-1)?.t ?? view.now : view.now;
  const reduced=!!this.reducedMotion?.matches;
  const overlay=(!compact || this.plotApp==='whatsapp' || this.plotApp==='instagram');
  const windowMs=p.windowSeconds*1000;
  if (compact) {
   const offset=live && !reduced ? packetStepOffset(view.now,end,windowMs) : 0;
   if (offset!==this.stepOffset) {
    this.traces.setAttribute('transform','translate('+offset+' 0)');
    this.stepOffset=offset;
   }
  }
  const signature=JSON.stringify([p,overlay,this.plotApp,video.current.valid,audio.current.valid,
    this.plotApp==='instagram'?data?.meta_call_evidence?.sample_ms:null]);
  const old=this.plotState, stream=data?.stream_id;
  if (compact && old && old.live===live && old.end===end && old.stream===stream &&
      old.signature===signature && old.bins===data?.bins && old.rows===data?.traffic_detail?.rows)
   return old.peak;

  const width=600, span=windowMs;
  const bins=live ? detailedTraffic(compact?{...data,now_ms:end}:data,span,p.detailMs) : [];
  const peak=graphPeak(bins), maximum=p.fixedMbps*1e6/8;
  const incoming=p.showIncoming && peak>0 ? areaPaths(bins,end,'down',width,100,span,maximum,p.scale) : '';
  const outgoing=p.showOutgoing && peak>0 ? areaPaths(bins,end,'up',width,100,span,maximum,p.scale,false) : '';
  this.down.setAttribute('d',incoming);this.up.setAttribute('d',outgoing);
  this.down.style.fillOpacity=p.fillOpacity;
  const videoShape=overlay && p.overlay ? callTracePaths(video.points,end,span,width,100) : null;
  const audioShape=overlay && p.audioOverlay ? callTracePaths(audio.points,end,span,width,100) : null;
  const videoD=videoShape?.line??'', audioD=audioShape?.line??'';
  if (compact) this.grid.style.visibility=incoming || outgoing || videoD || audioD ? 'visible' : 'hidden';
  this.video.setAttribute('d',videoD);this.audio.setAttribute('d',audioD);
  this.videoFill.setAttribute('d',videoShape?.fill??'');this.audioFill.setAttribute('d',audioShape?.fill??'');
  this.video.style.strokeWidth=this.audio.style.strokeWidth=p.lineWidth;
  this.videoScale.hidden=!videoD;this.audioScale.hidden=!audioD;
  if (compact) this.plotState={live,end,stream,signature,bins:data?.bins,rows:data?.traffic_detail?.rows,peak,
   lastPayload:tail?.rows?.at(-1)?.[0]??data?.traffic_detail?.rows?.at(-1)?.[0]??null};
  return peak;
 }

}
