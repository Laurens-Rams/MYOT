import {HandpanSearch} from './maps-handpan-search.js';
import {HandpanPackets} from './maps-handpan.js';
import {TypingToms} from './maps-typing-toms.js';
import {retimeEvents} from './drum-distance-tempo.js';
import {CarbonDrop} from './maps-carbon-drop.js';
import {SelectedPanning} from './maps-selected-panning.js';
import {ShiftingCurrent} from './maps-shifting-current.js';
import {PanningChop} from './maps-panning-chop.js';
import {PacketLayers} from './maps-packet-layers.js';
import {PanningRoll} from './maps-panning-roll.js';
import {voiceKickEvent} from './maps-voice-kick.js';
import {ReferenceVoice,referenceVoiceHits} from './maps-reference-voice.js';
import {TypingGlass} from './maps-typing-glass.js';
import {panningGroove,BurstTomRuns} from './maps-panning-groove.js';
import {mapsGenre,genreDrumHits} from './maps-genre-groove.js';
import {DevelopingAddons} from './maps-developing-addons.js';
import {actionPercussion,actionTextures} from './maps-action-layers.js';
import {MapsBuildExit} from './maps-build-exit.js';
import {connectedBuild,connectedDrop,connectedLanding,kickAccent} from './maps-connected-groove.js';
import {technoDrop} from './maps-techno-drop.js';
import {pulsarRoleHits} from './maps-pulsar-roles.js';
import {PanningTension,performancePhrases} from './maps-panning-tension.js';
import {SearchMotion} from './maps-search-motion.js';
import {searchVoices} from './maps-search-voices.js';
import {PacketGroove} from './packet-groove.js';
import {PACKET_DRUM_NOTES} from './packet-drum-settings.js';
import {MAPS_BURST_DEFAULTS} from './maps-burst-settings.js';
const unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
const referenceVoices=Object.fromEntries(Object.entries(PACKET_DRUM_NOTES).map(([voice,note])=>[note,voice]));
// Keep the existing packet-earned breaks. This layer changes orchestration,
// not the observed traffic or the Maps detector.
export class MapsBurstGroove {
 constructor(now=0){this.typingGlass=new TypingGlass();this.reset(now);}
 reset(now){this.tailStatus=null;this.handpanSearch=new HandpanSearch();this.handpan=new HandpanPackets();this.handpanMode=false;this.handpanLayer=false;this.typingToms=new TypingToms();this.packetLayers=new PacketLayers();this.carbon=new CarbonDrop();this.selectedPanning=new SelectedPanning();if(this.current)this.current.epoch++;this.current=new ShiftingCurrent();this.panningChop=new PanningChop();this.panningRoll=new PanningRoll();this.referenceVoice=new ReferenceVoice();this.dropVoice=false;this.tomRuns=new BurstTomRuns();this.addons=new DevelopingAddons();this.base=new PacketGroove(now);this.started=now;this.lastBass=-Infinity;this.lastGlitch=-Infinity;this.lastUpper=-Infinity;this.lastDrop=-Infinity;this.lastBuild=-Infinity;this.lastTypingStamp=-Infinity;this.lastTest=0;this.seenSearch=-Infinity;this.build=null;this.buildUntil=0;this.drop=null;this.upperIndex=0;this.phase='rest';this.nextStep=null;this.cursor=0;this.pressure=0;this.queue=[];this.lastStrong=-Infinity;this.typingOn=false;this.stream=null;this.bassCount=0;this.fragmentIndex=0;this.burstPhrase=0;this.phraseOffset=0;this.lastPhraseBurst=-Infinity;this.searchCount=0;this.dropVariant=0;this.genre='techno';this.buildExit=new MapsBuildExit();this.searchMotion=new SearchMotion();this.searchEnergy=0;this.activityGate=0;this.tension=new PanningTension();this.phraseBuild=null;this.phraseBuildStep=0;this.actualNotes=new Map();this.lastPacketAccent=-Infinity;}
 take(sample,now,timing,p,connection={}){
  const o={...MAPS_BURST_DEFAULTS,...p.maps_burst},identity=connection.identity??sample?.identity,sec=60/timing.bpm;
  const searchKickGain=p.packet_pulse_gain>0?Math.max(p.packet_pulse_gain,.75+.25*o.searchLevel):0;
  const musical=o.connectedActions&&o.musicalDrop;
  const key=JSON.stringify([identity,o.connectedActions,o.musicalDrop,o.developingAdds,o.additionChoice,o.voiceSource,o.voiceTempo,o.voiceBeats,o.carbonDrop,o.layeredPanning,o.curatedPanning,o.phrasePanning,o.handpanMode,o.handpanLayer]);
  const handpanChanged=this.key!==undefined&&(this.handpanMode!==!!o.handpanMode||this.handpanLayer!==!!o.handpanLayer);
  if(key!==this.key||this.now!==undefined&&(now<this.now||Math.abs(timing.beat-(this.beat+(now-this.now)*(this.currentBpm||timing.bpm)/60))>.12)){const wasCarbon=this.carbon.start!==null,wasRolling=this.panningRoll.phase!=='off',wasSelected=this.selectedPanning.sounding||this.selectedPanning.fill!==null;this.reset(now);this.carbonReset=wasCarbon;this.panReset=wasRolling;this.selectedReset=wasSelected;this.key=key;}
  if(connection.soundTail&&identity&&connection.connected){
   // This is musical continuation only, never retained or invented input.
   // Keep the already sounding mix and clocked foundation during the route
   // fade; do not launch actions, spend packets or grow the panning state.
   this.tailStatus??=this.status(now);
   this.now=now;this.beat=timing.beat;this.currentBpm=timing.bpm;
   const rolling=['blending','solo','hats','return'].includes(this.tailStatus.rollingPanPhase);
   if(rolling)return this.panningRoll.take(now,timing,o,p.packet_gain,p.packet_pulse_gain).filter(h=>h.part==='pan-pulse');
   if(this.tailStatus.voiceEngaged||this.tailStatus.currentMix>0||this.carbon.start!==null)return [];
   return this.base.take(null,now,timing,p,connection).filter(h=>h.foundation&&(!o.half||Math.round(timing.beat+(h.at-now)/sec)%2===0));
  }
  this.tailStatus=null;
  retimeEvents(this.queue,{at:this.now,beat:this.beat,bpm:this.currentBpm},timing);
  const dt=Math.max(0,now-(this.now??now));this.now=now;this.beat=timing.beat;this.dropBeats=o.dropBeats;this.currentBpm=timing.bpm;
  this.musicalDrop=musical;this.actualNotes??=new Map();this.handpanMode=!!o.handpanMode;this.handpanLayer=!!o.handpanLayer;
  const fresh=!!sample?.identity&&sample.fresh!==false&&!sample.signalHeld&&!sample.signalExpired;
  if(!identity||!connection.connected){this.reset(now);return [];}
  this.genre=mapsGenre(connection.genreStyle??.5,this.genre);const side=this.genre!=='techno';
  const layered=o.layeredPanning&&o.developingAdds&&o.additionChoice===0&&!side;this.layered=layered;
  this.pressure*=Math.exp(-dt/1.5);
  // A missing packet group is a musical rest, not a cancelled action.
  // Connection loss above still clears every latched section immediately.
  let balancedTyping=false;const freshPackets=[];
  for(const e of fresh?sample.events||[]:[]){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(!Number.isFinite(e.at)||e.at<this.started||e.at>now+.02||now-e.at>.35||!Number.isFinite(e.up)||!Number.isFinite(e.down)||e.up<0||e.down<0)continue;
   const captured=e.capturedAt??e.at;if(!Number.isFinite(captured)||captured>e.at||now-captured>.6)continue;
   if(e.up>=128&&e.down>=e.up*.4&&e.down<=e.up*2.5)balancedTyping=true;
   const strength=unit(Math.log1p((e.up+e.down)/64)/Math.log1p((p.packet_reference??12000)/64));
   freshPackets.push({...e,strength});this.searchMotion.add(e.at,e.up+e.down);
   this.pressure=Math.max(this.pressure,strength);if(strength>.4){if(now-this.lastStrong>.7&&now-this.lastPhraseBurst>1){this.burstPhrase++;this.lastPhraseBurst=now;}this.lastStrong=now;}
  }
  this.searchEnergy=this.searchMotion.take(now,dt,p.packet_reference,o.searchMotion,o.burstRelease);
  // New response follows the visible Maps meter, never unrelated phone packets.
  // The explicit simulator can use its generated packet energy.
  if(o.developingAdds)this.searchEnergy=connection.maps?.available?unit(connection.maps.strength/100):sample?.simulation?this.searchEnergy:0;
  if(o.handpanMode&&!o.handpanLayer){
   this.genre='techno';this.phase=this.searchEnergy>.02?'bursts':'rest';this.activityGate=0;
   const hits=this.handpan.take(freshPackets,{now,timing,options:o,gain:p.packet_gain,music:connection.music,
    opening:!!connection.panningOpening?.holding,energy:this.searchEnergy,pulse:p.packet_foundation==='steady'?p.packet_pulse_gain:0});
   if(handpanChanged)hits.unshift({type:'maps-cut',at:now,velocity:1,keepNative:true});
   this.handpanOpening=!!connection.panningOpening?.holding;
   return hits;
  }
  this.developing=o.developingAdds;this.optionsRhythm=o.panningRhythm;
  this.activityGate=this.searchEnergy>0?Math.min(1,.45+.55*this.searchEnergy):this.activityGate*Math.exp(-dt/(Math.max(.12,o.burstRelease)/3));
  if(this.activityGate<.002)this.activityGate=0;
  const activityAccent=(.9-.4*o.packetPresence)+(.35+.4*o.packetPresence)*this.searchEnergy;
  const cue=o.cues?connection.maps:null,test=connection.mapsTest;
  if(cue?.stream!==this.stream){this.selectedReset=this.selectedPanning.sounding||this.selectedPanning.fill!==null;this.selectedPanning.reset();this.handpanSearch=new HandpanSearch();this.stream=cue?.stream;this.seenSearch=-Infinity;this.lastTypingStamp=-Infinity;this.lastSearchStart=-Infinity;this.typingOn=false;}
  const manual=test&&test.id!==this.lastTest;
  if(manual)this.lastTest=test.id;
  const voiceEntry=this.referenceVoice.update(cue,test,timing.beat,!side&&o.voiceReference&&o.voiceReferenceLevel>0,o.voiceSource>=2?1:timing.bpm/(o.voiceTempo||timing.bpm),timing.bpm,o.voiceBeats,o.voiceSource);
  if(voiceEntry){this.build=null;this.buildUntil=0;this.drop=null;this.dropVoice=false;this.queue=o.voiceSource===5?[]:[{type:'maps-cut',at:timing.timeFor(this.referenceVoice.started),velocity:1,voiceEntry:true,keepNative:o.voiceSource>=2}];}
  let voiceRelease=this.referenceVoice.releaseEvent;
  if(voiceRelease){
   this.queue=this.queue.filter(e=>!e.voiceEntry);
   if(this.dropVoice){this.drop=null;this.dropVoice=false;}
  }
  this.voiceMix=this.referenceVoice.mix(timing.beat);this.voiceNative=o.voiceSource===5||o.voiceSource<2&&(o.voiceSource===1||o.voiceKick);this.voiceEngaged=this.referenceVoice.engaged(timing.beat);
  this.voiceFilter=o.voiceSource<2&&this.voiceEngaged&&!this.referenceVoice.active(timing.beat)?this.voiceMix:0;
  const typed=cue?.inputAvailable!==false&&(cue?.typingEvent||cue?.available&&cue.typing);
  const freshTyping=typed&&(Number.isFinite(cue.typingStamp)?cue.typingStamp>this.lastTypingStamp:!this.typingOn);
  if(freshTyping&&Number.isFinite(cue.typingStamp))this.lastTypingStamp=cue.typingStamp;
  const searchCue=cue?.inputAvailable!==false&&(cue?.searchEvent||cue?.available&&cue.search);
  const requestedSearch=manual&&test.kind==='search'||searchCue&&Number.isFinite(cue.searchStamp)&&cue.searchStamp>this.seenSearch&&
   (cue.searchStamp-this.seenSearch>750||this.lastTypingStamp>(this.lastSearchStart??-Infinity));
  if(searchCue&&Number.isFinite(cue.searchStamp))this.seenSearch=Math.max(this.seenSearch,cue.searchStamp);
  // A voice-result load ends the microphone phrase; it must not latch another
  // long section. Ordinary typed search and the explicit search audition stay.
  const voiceResult=requestedSearch&&!(manual&&test.kind==='search')&&o.voiceReference&&o.voiceReferenceLevel>0&&(cue?.searchSource==='voice'||!cue?.searchSource&&this.referenceVoice.engaged(timing.beat));
  const shortSearch=o.handpanMode&&o.handpanLayer&&!side,searching=requestedSearch&&!shortSearch;
  if(requestedSearch&&!voiceResult&&shortSearch&&!connection.panningOpening?.holding){
   this.lastSearchStart=cue?.searchStamp??Infinity;
   this.referenceVoice.release(timing.beat,timing.bpm,'Search handpan answer');
   // End typing, but keep the panning clock, colour, progress and rolling mix.
   this.build=null;this.buildUntil=0;this.drop=null;this.dropVoice=false;
   this.queue=this.queue.filter(h=>!h.build&&h.origin!=='typing-section');
   this.handpanSearch.start({now,timing,music:connection.music,amount:o.handpanLevel*o.searchLevel,gain:p.packet_gain,stamp:cue?.searchStamp??test?.id});
  }
  if(searching&&!voiceResult){
   this.lastSearchStart=cue?.searchStamp??Infinity;
   this.referenceVoice.release(timing.beat,timing.bpm,'Typed search started');
   this.dropVoice=false;
   this.searchCount++;this.drop=o.connectedActions?connectedLanding(timing.beat,this.build):Math.ceil(timing.beat+.5);this.lastDrop=this.drop;
   if(o.connectedActions){
    if(this.build!==null)this.buildUntil=this.drop-.25;
    this.queue=[{type:'maps-cut',at:timing.timeFor(this.drop-.25),velocity:1}];
   }else{this.build=null;this.queue=[{type:'maps-cut',at:now,velocity:1}];}
   this.base=new PacketGroove(now);
   const at=timing.timeFor(this.drop);
   this.queue.push(voiceKickEvent({type:'note',note:36,kitVoice:'kick',at,velocity:Math.min(127,Math.round((side?this.genre==='jazz'?75:112:o.connectedActions?124:118)*searchKickGain*p.packet_gain)),length:.22,foundation:true,role:'drop',...(side?{genre:this.genre}:{})},!side&&this.dropVoice&&o.voiceKick));
   if(!musical&&!side)this.queue.push({...this.bass(at,Math.round((75+20*o.searchLevel)*p.packet_gain),o.connectedActions?.18:1.45,o.connectedActions?'warm':'growl','search',o),build:false,bassLane:o.connectedActions?'body':'answer',section:'search',amount:(o.connectedActions?o.searchLayer*o.searchBass:(o.searchStyle?o.searchLayer:o.bass)*(.65+.7*o.searchLevel)),brightness:Math.min(1,o.tone+.12)});
   if(o.connectedActions&&!side){
    if(!musical&&!side)this.queue.push({type:'reference',note:120,at,velocity:Math.round(105*searchKickGain*p.packet_gain),length:.16,role:'drop-attack',origin:'search-section'});
    this.queue.push({type:'maps-sample',sample:'searchOpen',at,velocity:95,length:.22,amount:o.searchLayer*(musical?.45:.7),section:'search',role:'drop-air'});
   }
   if(!side&&!o.connectedActions&&o.searchStyle&&o.searchLayer>0)this.queue.push(
    {type:'maps-sample',sample:'searchMetal',at,velocity:92,length:.65,amount:o.searchLayer*.6,section:'search',role:'drop-impact',movement:.7,pan:0},
    {type:'maps-sample',sample:'warm',at:at+.018,velocity:100,length:1.5,amount:o.searchLayer*.75,brightness:o.tone,bassLane:'body',section:'search',role:'drop-body'});
   this.tension.search=0;this.lastBass=at;this.pressure=0;this.lastStrong=-Infinity;this.searchMotion=new SearchMotion();this.searchEnergy=0;
  }else if(!(shortSearch&&requestedSearch)&&(manual&&test.kind==='typing'||freshTyping)){
   this.referenceVoice.release(timing.beat,timing.bpm,'Typing started');
   if(this.drop!==null){this.drop=null;this.queue=[];}
   if(this.build===null){this.buildExit.reset(now);this.build=o.connectedActions?Math.floor(timing.beat/4)*4:timing.beat;this.lastBuild=timing.beat;this.queue=o.connectedActions?this.queue:[{type:'maps-cut',at:now,velocity:1}];if(!o.connectedActions)this.base=new PacketGroove(now);}
   this.buildUntil=o.connectedActions?Infinity:Math.min(this.build+32,timing.beat+o.buildBeats);this.drop=null;
  }
  if(o.connectedActions&&this.build!==null&&this.drop===null&&cue?.available&&cue.typing&&Number.isFinite(cue.typingStamp)&&cue.typingStamp>this.lastTypingStamp){
   this.lastTypingStamp=cue.typingStamp;this.buildUntil=Math.max(this.buildUntil,timing.beat+o.buildBeats);
  }
  this.addons.update({dt,energy:this.searchEnergy,beat:timing.beat,voice:!o.voiceReference&&(manual&&test.kind==='voice'||cue?.available&&cue.voice),search:searching,enabled:o.developingAdds,suspended:this.build!==null,options:o});
  this.typingOn=!!typed;
  voiceRelease=this.referenceVoice.releaseEvent??voiceRelease;
  if(o.connectedActions&&this.build!==null&&this.drop===null&&this.buildExit.update(cue,now,balancedTyping)){
   this.build=null;this.buildUntil=0;this.queue=[{type:'maps-cut',at:now,velocity:1}];this.base=new PacketGroove(now);this.buildExit.reset();
  }
  if(this.build!==null&&timing.beat>=this.buildUntil)this.build=null;
  if(this.drop!==null&&timing.beat-this.drop>=o.dropBeats)this.drop=null;
  this.phase=this.build!==null?'build':this.drop!==null?(timing.beat>=this.drop?'drop':'search'):this.searchEnergy>.18?'bursts':'rest';
  this.carbon.update({timing,o,typedDrop:this.drop,blocked:side||this.build!==null||this.referenceVoice.engaged(timing.beat)});
  this.panningRoll.update({now,beat:timing.beat,bpm:timing.bpm,dt,silent:!!connection.panningOpening?.holding,energy:connection.panningOpening?.holding?connection.panningOpening.energy:connection.maps?.available?unit(connection.maps.strength/100):sample?.simulation?this.searchEnergy:0,enabled:o.rollingPan&&(o.curatedPanning?o.rollingLevel>0:o.voiceReferenceLevel>0),options:{...o,layeredPanning:layered},blocked:side||this.build!==null||this.referenceVoice.engaged(timing.beat)||this.phase==='search'||searching||this.current.owns(timing.beat)||this.carbon.start!==null});
  this.packetLayers.update({now,dt,energy:this.searchEnergy,options:o,enabled:layered&&this.build===null&&!this.referenceVoice.engaged(timing.beat)&&this.phase!=='search'&&!(o.phrasePanning&&this.carbon.start!==null)});
  this.selectedPanning.update({now,beat:timing.beat,bpm:timing.bpm,dt,energy:this.searchEnergy,enabled:!layered&&o.selectedPanning&&o.selectedPanningLevel>0,returnEnabled:!layered&&o.brokenReturn&&o.selectedPanningLevel>0&&this.carbon.start===null,blocked:side||o.additionChoice!==0||this.build!==null||this.referenceVoice.engaged(timing.beat)||this.phase==='search'||searching,solo:this.panningRoll.start!==null&&this.panningRoll.release===null&&timing.beat>=this.panningRoll.start,soloFrom:this.panningRoll.start,soloUntil:this.panningRoll.release===null?Infinity:this.panningRoll.end});
  this.current.update({now,timing,o,roll:this.panningRoll,typedDrop:o.carbonDrop?null:this.drop,blocked:side||layered&&this.drop===null||this.build!==null||this.referenceVoice.engaged(timing.beat)||o.additionChoice!==0||this.carbon.start!==null||this.panningRoll.start!==null,energy:connection.maps?.available?unit(connection.maps.strength/100):sample?.simulation?this.searchEnergy:0,packets:freshPackets});
  this.tension.update(this.searchEnergy,dt,this.phase==='build'?'typing':this.phase==='drop'?'search':this.phase==='search'?'waiting':'regular',o.tensionTime);
  this.panningChop.update({dt,energy:connection.maps?.available?unit(connection.maps.strength/100):sample?.simulation?this.searchEnergy:0,enabled:!layered&&o.panningChop&&o.panningChopLevel>0,blocked:side||o.additionChoice!==0||this.build!==null||this.referenceVoice.engaged(timing.beat)||this.phase==='search'||this.phase==='drop'&&timing.beat<this.drop+4,remember:o.rollingPan,duck:this.panningRoll.start!==null&&timing.beat<this.panningRoll.hats?this.panningRoll.mix(timing.beat):0,hold:this.carbon.start!==null||this.selectedPanning.foreground(timing.beat)||o.shiftingCurrent&&(this.current.anchor!==null)||this.panningRoll.start!==null||this.panningRoll.phase==='return'});
  // Busy exploration alternates the earlier hat/snare breaks with the two
  // upper percussion characters, rather than living permanently at level 8.
  const bar=Math.floor(timing.beat/4),varied=!o.originalResponse&&o.higher>.25&&this.pressure>.5;
  this.rhythmCeiling=varied?[6,8,5,7][((bar%4)+4)%4]:p.packet_max_level;
  if(!layered)this.addons.prepareSolo(timing.beat,this.phase,o);
  this.addons.isSolo=!layered&&this.addons.solo(timing.beat,this.phase,o);
  const packetHits=this.packetLayers.take(freshPackets,{now,timing,options:o,gain:p.packet_gain,roll:this.panningRoll,music:connection.music});
  const variedPanning=layered&&o.phrasePanning&&o.panningKickVariation&&!connection.panningOpening?.holding&&this.build===null&&this.drop===null&&!this.referenceVoice.engaged(timing.beat)&&this.carbon.start===null;
  const varyKickAt=beat=>variedPanning&&this.panningRoll.phase!=='return'&&!(this.panningRoll.start!==null&&beat>=this.panningRoll.start-(this.panningRoll.entryBeats??1));
  const kickWeight=beat=>this.packetLayers.cycle.kick(beat);
  const kickVelocity=weight=>Math.round(kickAccent(0,this.searchEnergy,o.kickAccents)*(1-(1-weight)*o.kickAccents)*p.packet_pulse_gain*p.packet_gain);
  const out=this.tomRuns.take(freshPackets,{now,beat:timing.beat,bpm:timing.bpm,energy:this.searchEnergy,enabled:!layered&&o.developingAdds&&!side&&!this.addons.isSolo&&!['build','search'].includes(this.phase)&&o.additionChoice===0&&(this.phase!=='drop'||timing.beat>=this.drop+4),amount:o.burstToms,gain:p.packet_gain}),base=this.base.take(sample,now,timing,p,{...connection,rhythmCeiling:this.rhythmCeiling});
  const bells=this.typingGlass.take(connection.maps,test,now,{identity,enabled:o.cues,amount:o.typingGlass,gain:p.packet_gain});
  out.push(...bells,...this.typingToms.take({bells:bells.length,active:!side&&this.phase==='build',now,timing,amount:o.typingToms,gain:p.packet_gain,episode:JSON.stringify([identity,this.stream,this.build])}));
  const upperGroups=new Map(),upperChosen=new Map();
  for(const e of base)if(e.type==='reference'){if(!upperGroups.has(e.at))upperGroups.set(e.at,[]);upperGroups.get(e.at).push(e);}
  for(const [at,group] of upperGroups){
   if(at-this.lastUpper<sec*.45||o.upper<=0)continue;
   this.lastUpper=at;this.upperIndex=(this.upperIndex??0)+1;
   const count=this.pressure>.65&&o.higher>.25?Math.min(group.length,1+Math.round(2*o.higher)):1;
   for(let i=0;i<count;i++)upperChosen.set(group[(i+(o.higher>0?this.upperIndex:0))%group.length],1/Math.sqrt(count));
  }
  const ending=!o.connectedActions&&this.phase==='drop'&&o.pulsarRoles&&o.roleEnding&&timing.beat>=this.drop+o.dropBeats-4;
  const actionOwns=this.phase==='build'||this.phase==='search'&&(!o.connectedActions||timing.beat>=this.drop-.25)||this.phase==='drop'&&timing.beat<this.drop+(musical||o.searchStyle&&o.searchMotion>0?1:4);
  for(const e of base){
   if(side||layered&&!e.foundation||actionOwns||this.referenceVoice.owns(timing.beat+(e.at-now)/sec)&&this.build===null||ending||this.addons.solo(timing.beat+(e.at-now)/sec,this.phase,o))continue;
   if(e.traffic&&this.searchEnergy<(o.developingAdds?Number.EPSILON:.12)&&!e.foundation)continue;
   if(o.developingAdds&&!e.foundation){
    if(e.type!=='reference'||o.upper<=0||!upperChosen.has(e))continue;
    if(this.phase==='drop'&&(e.at<timing.timeFor(this.drop+4)||this.searchEnergy<=.18||o.searchVariation<=0))continue;
    if(!this.addons.nativeHit(e,timing.beat+(e.at-now)/sec,this.phase))continue;
   }
   // During the new search sections, the composed voices own the groove.
   // Keep a bounded native upper-percussion answer from actual packets.
   if(this.phase==='drop'&&(o.searchStyle||o.connectedActions)){
    if(musical){
     // The main pulse stays composed, but real packet timing can again
     // answer it through the user's native upper-percussion sounds.
     if(e.traffic&&e.type==='reference'&&upperChosen.has(e)&&this.searchEnergy>.18&&o.searchVariation>0&&e.at-(this.lastPacketAccent??-Infinity)>=sec*(this.searchEnergy>.78?.25:.5)){
      out.push({...e,velocity:Math.min(120,Math.round(e.velocity*Math.sqrt(o.upper)*(o.developingAdds?activityAccent:1)*(1+.55*o.packetPresence))),length:Math.min(.18,e.length),responsive:true,origin:'search-packets'});
      this.lastPacketAccent=e.at;
     }
     continue;
    }
    if(o.connectedActions)continue;
    if(e.type==='reference'&&(o.searchMotion>0?this.searchEnergy>.48:this.pressure>.68)&&upperChosen.has(e)&&e.at-this.lastGlitch>=sec*(o.searchMotion>0&&this.searchEnergy>.78?.25:.75)){out.push({...e,velocity:Math.round(e.velocity*(o.searchMotion>0?.85:.65)*Math.sqrt(o.upper))});this.lastGlitch=e.at;}
    continue;
   }
   const beat=timing.beat+(e.at-now)/sec;
   if(e.foundation){
    if(varyKickAt(beat)){
     const weight=kickWeight(beat);if(weight>0)out.push({...e,velocity:kickVelocity(weight),preserveAccent:true,role:'panning-kick'});
     continue;
    }
    // Search owns its broken kick pattern; avoid a second steady kick.
    if(this.phase==='drop'||this.phase==='search'&&beat>=this.drop-.25)continue;
    if(this.phase==='build'||o.half&&this.phase==='rest'&&Math.round(beat)%2&&!this.referenceVoice.engaged(beat)&&(['off','idle'].includes(this.panningRoll.phase)||this.panningRoll.phase==='return'&&(!layered||this.panningRoll.mix(beat)<=0)))continue;
    out.push(o.connectedActions&&!side?{...e,velocity:Math.min(127,Math.round(kickAccent(Math.round(beat*4)%16,this.searchEnergy,o.kickAccents)*p.packet_pulse_gain*p.packet_gain)),preserveAccent:true}:e);continue;
   }
   if(e.type==='reference'){
    // Restore changing colours and restrained composite strikes without
    // raising their combined energy above the user's upper-burst mix.
    if(o.originalResponse&&o.upper>0)out.push({...e,velocity:Math.max(1,Math.min(120,Math.round(e.velocity*Math.sqrt(o.upper)*(o.developingAdds?activityAccent:1))))});
    else if(upperChosen.has(e))out.push({...e,velocity:Math.max(1,Math.round(e.velocity*o.upper*upperChosen.get(e))),length:Math.min(.19,e.length)});
   }else out.push(this.phase==='build'&&e.note===36?{...e,note:40,kitVoice:'tom',velocity:Math.round(e.velocity*.65)}:e);
   if(!o.developingAdds&&e.traffic&&['body','percussion','backbeat'].includes(e.role)&&e.at-this.lastBass>=sec*(this.phase==='build'?1.5:1.25)&&o.bass>0){
    this.lastBass=e.at;const kind=++this.bassCount%(o.originalResponse?2:4)===0?'growl':'warm';
    out.push(this.bass(e.at+.025,Math.round((52+30*this.pressure)*p.packet_gain),this.phase==='build'?.2:.38+.55*this.pressure,kind,e.sourceId,o));
   }
   if(!o.developingAdds&&e.traffic&&e.type==='reference'&&e.at-this.lastGlitch>=sec*1.5&&o.glitch>0){this.lastGlitch=e.at;out.push(this.fragment(e.at,e.velocity*.65,p,o,e.sourceId));}
  }
  this.nextStep??=Math.ceil((timing.beat+.025/sec)*4);
  this.nextStep=Math.max(this.nextStep,Math.ceil((timing.beat-.025/sec)*4));
  while(timing.timeFor(this.nextStep/4)<=now+.09){
   const step=this.nextStep++,at=timing.timeFor(step/4),pos=((step%16)+16)%16;
   if(pos%4!==0&&varyKickAt(step/4)&&p.packet_pulse_gain>0&&p.packet_foundation==='steady'){
    const weight=kickWeight(step/4),choice=this.packetLayers.cycle.choice(step/4);
    if(weight>0)out.push({type:'note',note:36,kitVoice:'kick',at,velocity:kickVelocity(weight),length:.14,
     preserveAccent:true,foundation:true,clocked:true,role:'panning-kick-pickup',origin:'panning-kick',traffic:true,sourceId:choice?.sourceId});
   }
   const building=this.build!==null,dropping=this.drop!==null&&step/4>=this.drop&&step/4<this.drop+o.dropBeats;
   if(building&&this.phraseBuild!==this.build){this.phraseBuild=this.build;this.phraseBuildStep=o.connectedActions?Math.round(this.build*4):step;}
   const voicePlaying=o.voiceReference&&!side&&!building&&(this.drop!==null?this.dropVoice&&(dropping||step/4<this.drop-.25):this.referenceVoice.owns(step/4));
   const phrasePhase=building?'typing':dropping?'search':'regular';
   const phraseStep=building?step-this.phraseBuildStep:dropping?Math.round((step/4-this.drop)*4):step;
   const tension=building?unit((step/4-this.lastBuild)/Math.max(4,o.buildBeats)):dropping?this.tension.search:this.tension.regular;
   const stripping=dropping&&o.pulsarRoles&&o.roleEnding&&step/4>=this.drop+o.dropBeats-4;
   if(!o.developingAdds&&this.phase!=='search'&&!stripping&&(!o.connectedActions||(!building&&!dropping)))for(const h of performancePhrases({phase:phrasePhase,pos:((phraseStep%16)+16)%16,bar:Math.floor(phraseStep/16),energy:this.searchEnergy,tension,options:o}))out.push({type:'maps-sample',...h,at,velocity:Math.round(h.velocity*p.packet_gain),length:h.beats*sec,brightness:o.tone});
   for(const h of (layered?[]:this.addons.hits({phase:building?'build':dropping?'drop':this.phase==='search'?'search':'regular',pos:((phraseStep%16)+16)%16,bar:Math.floor(phraseStep/16),beat:step/4,energy:this.searchEnergy,bpm:timing.bpm,style:connection.genreStyle??.5,options:o})))if(!side)out.push({...h,at,length:h.phrase?h.beats*sec:h.length,velocity:Math.round(h.velocity*p.packet_gain),origin:'developing-addons'});
   if(!layered&&o.developingAdds&&!side&&!building&&(!dropping||this.carbon.owns(step/4)&&step/4>=this.drop+4)&&!voicePlaying&&this.phase!=='search'&&o.additionChoice===0&&!this.addons.solo(step/4,this.phase,o)){
    for(const h of panningGroove({pos,bar:Math.floor(step/16),mode:o.panningRhythm,energy:this.searchEnergy,progress:this.addons.progress,hat:o.panningHat,snare:o.panningSnare}))out.push({...h,at,velocity:Math.round(h.velocity*p.packet_gain),origin:'panning-groove'});
   }
   if(side){
    const genrePhase=building?'build':dropping?'drop':this.phase==='search'?'search':'regular';
    const actionPos=((phraseStep%16)+16)%16,actionBar=Math.floor(phraseStep/16);
    for(const h of genreDrumHits({genre:this.genre,pos:actionPos,bar:actionBar,phase:genrePhase,movement:this.searchEnergy,
     stage:this.addons.stage,progress:building?unit((step/4-this.lastBuild)/o.buildBeats):this.addons.progress,variation:o.searchVariation,colour:this.addons.family})){
     const hitAt=at+(h.offsetBeats||0)*sec;
     if(building&&(o.typingLevel<=0||hitAt>=timing.timeFor(this.buildUntil)-.005)||dropping&&phraseStep===0&&h.note===36)continue;
     const gain=building?.85*Math.sqrt(o.typingLevel):h.note===36?dropping?searchKickGain:p.packet_pulse_gain:h.responsive?Math.sqrt(this.addons.stage>=3?o.additionLevel:o.upper):dropping?Math.sqrt(o.searchLayer):.65;
     this.queue.push({...h,at:hitAt,velocity:Math.round(h.velocity*p.packet_gain*gain),kitVoice:({36:'kick',37:'rim',38:'hat',39:'ride',40:'tom',41:'snare',42:'tom',43:'crash'})[h.note],genre:this.genre,origin:'genre-section'});
    }
    continue;
   }
   if(o.connectedActions&&(building||dropping)){
    const actionPos=((phraseStep%16)+16)%16,actionBar=Math.floor(phraseStep/16);
    if(dropping&&actionPos===0)this.phraseOffset=this.burstPhrase;
    if(dropping&&actionPos===0&&actionBar%2===0)this.dropVariant=((this.searchCount)+((o.developingAdds?this.addons.stage>=3:this.searchEnergy>.18)&&o.searchVariation>0?Math.floor(actionBar/2):0))%3;
    const colourBar=actionBar+this.phraseOffset,progress=building?unit((step/4-this.lastBuild)/o.buildBeats):0;
    const percussionSolo=building&&progress>=.25&&actionBar%2===1&&o.typingPercussion>0;
    const hits=building?connectedBuild({pos:actionPos,elapsed:step/4-this.lastBuild,buildBeats:o.buildBeats,doubles:o.typingDoubles,energy:this.searchEnergy,contrast:o.kickAccents,bar:actionBar}):musical?technoDrop({pos:actionPos,bar:actionBar,colourBar,kind:this.dropVariant,movement:this.searchEnergy,tension:this.tension.search,variation:o.searchVariation,hookLevel:this.dropVoice||o.pulsarRoles&&o.roleAudition?0:o.searchHook,bassLevel:this.dropVoice?0:o.searchBass}):connectedDrop({pos:actionPos,bar:colourBar,movement:this.searchEnergy,tension:this.tension.search,variation:o.searchVariation});
    for(const h of hits){
     if(building&&o.curatedPanning&&h.sample==='searchTom')continue;
     if(dropping&&o.developingAdds&&(h.responsive))continue;
     if(percussionSolo&&!h.note)continue;
     const hitAt=at+(h.offsetBeats||0)*sec;
     if(building&&((o.typingLevel<=0&&!h.mainPulse)||hitAt>=timing.timeFor(this.buildUntil)-.005))continue;
     if(!building&&h.note&&phraseStep===0)continue; // The queued landing owns beat one.
     if(h.note){
      const gain=building?p.packet_pulse_gain*(h.mainPulse?1:Math.sqrt(o.typingLevel)):searchKickGain;
      this.queue.push(voiceKickEvent({type:'note',...h,kitVoice:'kick',at:hitAt,velocity:Math.min(127,Math.round(h.velocity*p.packet_gain*gain)),origin:building?'typing-section':'search-section'},dropping&&this.dropVoice&&o.voiceKick));
     }else{
      const amount=building?o.typingLevel*.78:o.searchLayer*(musical?(h.amount??1):['warm','growl'].includes(h.sample)?o.searchBass:1);
      if(amount>0)out.push({type:'maps-sample',...h,at:hitAt,amount,velocity:Math.round(h.velocity*p.packet_gain),brightness:building||h.sample==='dropSaw'||h.dropHook?h.brightness:unit(o.tone+.25*this.tension.search*this.searchEnergy),section:building?'build':'search',origin:building?'typing-section':'search-section'});
     }
    }
    if(building&&musical&&progress>.25&&[2,10].includes(actionPos)&&o.searchBass>0&&o.typingLevel>0)out.push({type:'maps-sample',sample:'dropSaw',noteTarget:29,sawKind:1,chord:false,colour:0,accent:.75,at,length:.14,velocity:95,amount:o.searchBass*o.typingLevel*(.08+.38*progress),brightness:.1+.2*progress,kickOffsetBeats:-(actionPos%4)/4,section:'build',origin:'typing-section',role:'build-bass-bridge',build:true});
    const remaining=building?this.buildUntil-step/4:Infinity;
    if(remaining>0){
     for(const h of (o.developingAdds&&!building?[]:actionTextures({building,pos:actionPos,bar:building?actionBar:colourBar,progress,movement:this.searchEnergy,tension:this.tension.search,options:o}))){
      const beats=Math.min(h.beats,remaining);if(beats<=0)continue;
      out.push({...h,beats,at,build:building,velocity:Math.round(h.velocity*p.packet_gain),amount:h.amount*(percussionSolo?.5:1),origin:building?'typing-section':'search-section'});
     }
     const oldPerc=percussionSolo?o.typingPercussion*o.typingLevel*(.45+.3*progress):dropping&&!musical&&this.searchEnergy>.4&&colourBar%4===1?o.searchVariation*o.upper*this.searchEnergy*(.55+.25*this.tension.search):0;
     for(const h of actionPercussion({pos:actionPos,bar:building?actionBar:colourBar,amount:oldPerc,build:building}))out.push({...h,at,velocity:Math.round(h.velocity*p.packet_gain)});
    }
    if(dropping&&(!musical||o.roleAudition)){
     const chapter=o.roleAudition?['high','wobble','three','glass','repeat','ending'][o.roleAudition-1]:null;
     for(const h of pulsarRoleHits({pos:actionPos,bar:actionBar,bars:o.dropBeats/4,movement:chapter?1:this.searchEnergy,tension:this.tension.search,options:o,chapter})){
      const anchor=actionPos===0||actionPos===8;
      out.push({type:'maps-sample',...h,responsive:chapter?false:h.responsive&&!anchor,at,velocity:Math.round(h.velocity*p.packet_gain),origin:'pulsar-roles'});
     }
    }
    continue;
   }
   if(building){
    // Dedicated dry textures own this section; no panning kit or bass beneath.
    const sectionBar=Math.max(0,Math.floor((step/4-this.build)/4)),late=step/4-this.build>=4;
    const cells=[[0,3,6,10,14],[1,4,7,9,12,15],[0,2,5,8,11,14],[0,3,7,10,12,15]];
    if(!o.typingPhrase&&cells[sectionBar%4].includes(pos)&&o.typingLevel>0){
     const tap=(pos+sectionBar)%3!==0;
     if(o.typingVrac)out.push({type:'reference',note:127,at,velocity:Math.max(1,Math.min(127,Math.round((tap?127:110)*p.packet_gain*Math.sqrt(o.typingLevel)))),length:late?.07:.11,build:true,role:'typing',origin:'typing-section',sourceId:'typing-section'});
     else out.push({type:'maps-sample',sample:tap?'typeTap':'typeTick',at,velocity:Math.round((tap?63:45)*p.packet_gain),length:late?.07:.11,amount:o.typingLevel,brightness:.25+.55*unit((step/4-this.lastBuild)/Math.max(4,o.buildBeats)),section:'typing',build:true,repeat:late&&pos===cells[sectionBar%4].at(-1),pitch:sectionBar%2?2:0,role:'typing',origin:'typing-section',sourceId:'typing-section'});
    }
    if(o.typingDoubles&&o.typingLevel>0){
     const progress=unit((step/4-this.lastBuild)/Math.max(4,o.buildBeats));
     const starts=progress<.34?[0]:progress<.72?[0,10]:[0,6,12];
     if(starts.includes(pos)){
      const gap=sec*(progress<.34?.5:progress<.72?.25:.125);
      for(let j=0;j<2;j++)this.queue.push({type:'note',note:36,kitVoice:'kick',at:at+j*gap,velocity:Math.round((j?82:102)*p.packet_pulse_gain*p.packet_gain*Math.sqrt(o.typingLevel)),length:.07,role:'typing-kick',origin:'typing-section',build:true});
     }
    }
   }else if(dropping){
    const landing=step/4<this.drop+(o.searchStyle&&o.searchMotion>0?1:4),active=!landing&&this.pressure>.5;
    const relativeStep=Math.round((step/4-this.drop)*4),sectionPos=((relativeStep%16)+16)%16,sectionBar=Math.floor(relativeStep/16);
    if(o.searchStyle){
     for(const h of pulsarRoleHits({pos:sectionPos,bar:sectionBar,bars:o.dropBeats/4,movement:this.searchEnergy,tension:this.tension.search,options:o}))out.push({type:'maps-sample',...h,at,velocity:Math.round(h.velocity*p.packet_gain),origin:'pulsar-roles'});
     for(const h of searchVoices({style:o.searchStyle,pos:sectionPos,bar:sectionBar+this.searchCount-1,pressure:this.pressure,landing,movement:o.searchMotion>0?unit(this.searchEnergy*(.72+.28*this.tension.search)):null})){
      if(stripping&&!h.note)continue;
      if(h.note){if(relativeStep>0&&!this.queue.some(e=>e.note===h.note&&Math.abs(e.at-at)<.09))out.push({type:'note',note:h.note,kitVoice:'kick',at,velocity:Math.min(127,Math.round(h.velocity*searchKickGain*p.packet_gain)),length:h.length,role:'search-groove',foundation:true,origin:'search-section'});}
      else if(o.searchLayer>0){
       const bass=['warm','growl'].includes(h.sample);
       out.push({type:'maps-sample',...h,at,velocity:Math.round(h.velocity*p.packet_gain),amount:o.searchLayer,brightness:unit(o.tone+(o.searchMotion>0?.22*this.searchEnergy+.25*this.tension.search:.15*this.pressure)),tension:this.tension.search,section:'search',role:bass?'bass':h.role||'search-colour',sourceId:'search-section',origin:'search-section'});
      }
     }
     continue;
    }
    const notes=[];
    // A low, broken landing is different from both typing and normal panning.
    const kicks=landing?[0,6,10]:active?[0,7,10]:[0,8];
    if(kicks.includes(sectionPos))notes.push([36,'kick',Math.round(106*searchKickGain),.14]);
    if(sectionPos===8||active&&sectionPos===(sectionBar%2?14:4))notes.push([sectionBar%2?41:37,'snare',landing?79:active?66:45,.1]);
    if(!landing&&(active?[2,6,11,14]:[10]).includes(sectionPos))notes.push([38,'hat',active?44:28,.06]);
    for(const [note,kitVoice,velocity,length] of notes)if(!out.some(e=>e.type==='note'&&e.note===note&&Math.abs(e.at-at)<.09)&&!this.queue.some(e=>e.note===note&&Math.abs(e.at-at)<.09))out.push({type:'note',note,kitVoice,at,velocity:Math.round(velocity*p.packet_gain),length,role:'search-groove',foundation:note===36,origin:'search-section'});
    if(!landing&&(sectionPos===0||active&&sectionPos===10)&&at-this.lastBass>=sec*(active?1.25:3)&&o.bass>0){
     this.lastBass=at;out.push(this.bass(at+.025,Math.round((52+25*this.pressure)*p.packet_gain),active?.65:1.05,active?'growl':'warm','search-section',o));
    }
   }else if(!o.developingAdds&&this.phase!=='search'&&fresh&&o.glitch>0&&[3,11].includes(pos)&&this.searchEnergy>.65&&now-this.lastStrong<1&&at-this.lastGlitch>=sec*.7){
    this.lastGlitch=at;out.push(this.fragment(at,37*p.packet_gain,p,o,'traffic'));
   }
  }
  const ready=e=>e.at<=now+(e.type==='maps-cut'?.015:.09);out.push(...this.queue.filter(ready));this.queue=this.queue.filter(e=>!ready(e));
  if(voiceRelease)out.push({type:'maps-voice-release',at:now,velocity:1,length:voiceRelease.seconds,reason:voiceRelease.reason});
  if(!side&&o.voiceReference&&o.voiceReferenceLevel>0)out.push(...this.referenceVoice.take(now,timing,o,p.packet_gain,p.packet_pulse_gain,this.searchEnergy).map(h=>voiceKickEvent(h,o.voiceSource<2&&o.voiceKick)));
  if(this.panReset){out.push({type:'maps-pan-release',at:now,velocity:1,length:.1});this.panReset=false;}
  if(this.carbonReset){out.push({type:'maps-selected-release',group:'carbon',at:now,velocity:1,length:.1});this.carbonReset=false;}
  if(this.selectedReset){for(const group of ['pan','fill'])out.push({type:'maps-selected-release',group,at:now,velocity:1,length:.1});this.selectedReset=false;}
  out.push(...this.carbon.take(now,timing,o,p.packet_gain,p.packet_pulse_gain));
  out.push(...this.selectedPanning.take(now,timing,o,p.packet_gain,p.packet_pulse_gain));
  out.push(...this.panningRoll.take(now,timing,o,p.packet_gain,p.packet_pulse_gain));
  out.push(...packetHits);
  out.push(...this.current.take(now,timing,o,p.packet_gain,p.packet_pulse_gain));
  out.push(...this.panningChop.take(now,timing,o,p.packet_gain,{bass:this.phase!=='drop',allowed:!side&&this.build===null&&!this.referenceVoice.engaged(timing.beat)&&this.phase!=='search'}));
  if(o.handpanMode&&o.handpanLayer){
   // Reuse only the handpan notes. The original arrangement remains the sole
   // owner of kick, percussion and hats, including both rolling handovers.
   const bassOpening=this.panningRoll.start!==null&&this.panningRoll.release===null&&timing.beat>=this.panningRoll.start&&timing.beat<this.panningRoll.hats;
   const blocked=side||!!connection.panningOpening?.holding||this.build!==null||this.drop!==null||this.referenceVoice.engaged(timing.beat)||this.current.owns(timing.beat)||this.carbon.start!==null||bassOpening;
   const fillEnabled=!side&&!connection.panningOpening?.holding&&this.build===null&&this.drop===null&&!this.referenceVoice.owns(timing.beat)&&o.handpanLevel>0&&o.searchLevel>0&&p.packet_gain>0;
   const fill=this.handpanSearch.take(now,timing,fillEnabled);out.push(...fill);
   out.push(...this.handpan.take(freshPackets,{now,timing,options:{...o,handpanHats:0},gain:p.packet_gain,music:connection.music,opening:blocked,suspended:this.handpanSearch.active(timing.beat),pulse:0}).map(h=>({...h,handpanLayer:true})));
  }
  const result=out.filter(e=>{
   const atBeat=timing.beat+(e.at-now)/sec;
   if(e.type==='maps-selected-release'||e.type==='maps-voice-release'||e.type==='maps-pan-release'||e.type==='maps-current-release')return true;
   if(e.voiceIntro||e.voiceTail)return this.referenceVoice.engaged(atBeat);
   if(this.referenceVoice.owns(atBeat))return e.origin==='voice-reference'||e.voiceEntry;
   if(this.selectedPanning.foreground(atBeat)&&e.origin==='developing-addons'&&e.phrase)return false;
   if(e.origin==='handpan-search')return true;
   if(e.handpanLayer)return !(this.panningRoll.owns(atBeat)&&this.panningRoll.release===null&&atBeat<this.panningRoll.hats);
   if(this.carbon.owns(atBeat))return e.origin==='carbon-drop'||e.role==='burst-tom-run'||['selected-panning','developing-addons','search-packets','panning-groove','packet-layers'].includes(e.origin);
   if(e.origin==='carbon-drop')return false;
   if(this.selectedPanning.ownsFill(atBeat))return e.origin==='selected-fill';
   if(this.selectedPanning.foreground(atBeat)&&e.origin==='developing-addons'&&e.phrase)return false;
   if(this.current.owns(atBeat))return e.origin==='shifting-current'||e.origin==='selected-panning';
   if(e.origin==='shifting-current')return true;
   // Once the entrance crossfade finishes, both solo and hats are exclusive.
   if(this.panningRoll.owns(atBeat))return e.origin==='panning-roll'||e.origin==='packet-layers'&&e.role==='packet-hat';
   return e.origin!=='voice-reference';
  }).filter(e=>(!side||e.type!=='maps-sample'||e.role==='typing-glass')&&e.at>=now-.025&&p.packet_gain>0&&e.velocity>0).sort((a,b)=>a.at-b.at);
  if(handpanChanged)result.unshift({type:'maps-cut',at:now,velocity:1,keepNative:true});
  // The base scheduler may propose hits which this arrangement reserves as
  // gaps. Report only the native hits retained in the final output schedule.
  for(const e of result)if(e.traffic&&Number.isFinite(e.sourceId)&&['note','reference'].includes(e.type)){
   const notes=this.actualNotes.get(e.sourceId)||[];
   notes.push({voice:e.kitVoice??referenceVoices[e.note],note:e.note,velocity:e.velocity,at:e.at});this.actualNotes.set(e.sourceId,notes);
  }
  for(const [id,notes] of this.actualNotes)if(notes.at(-1).at<now-10)this.actualNotes.delete(id);
  return result;
 }
 bass(at,velocity,length,sample,sourceId,o){return {type:'maps-sample',sample,at,velocity,length,amount:o.bass,brightness:o.tone,build:this.phase==='build',responsive:sourceId!=='search'&&sourceId!=='search-section',role:'bass',sourceId};}
 fragment(at,velocity,p,o,sourceId){return {type:'maps-sample',sample:`swan${this.fragmentIndex++%4}`,at,velocity:Math.round(velocity),length:this.phase==='build'?.075+.025*(this.fragmentIndex%3):.16,amount:o.glitch,brightness:o.tone,build:this.phase==='build',responsive:true,role:'glitch',sourceId};}
 status(now){
  if(this.tailStatus)return {...this.tailStatus,soundTail:true};
  if(this.handpanMode&&!this.handpanLayer)return {...this.base.status(now),...this.handpan.status(now),genre:'techno',phase:this.phase,searchEnergy:this.searchEnergy,activityGain:0,activityFamily:'Handpan',rollingPanOpening:this.handpanOpening,label:'Handpan + kick · packet phrases',history:[]};
  const beatsLeft=this.phase==='build'?(Number.isFinite(this.buildUntil)?Math.max(0,this.buildUntil-this.beat):0):this.phase==='drop'?Math.max(0,this.drop+this.dropBeats-this.beat):0,base=this.base.status(now);
  const history=base.history.map(r=>{const notes=this.actualNotes?.get(r.id)||[];return {...r,notes,outcome:notes.length?'scheduled in groove':r.notes.length?'space kept by arrangement':r.outcome};});
  return {...base,handpanMode:this.handpanMode,handpanLayer:this.handpanMode&&this.handpanLayer,...(this.handpanMode?this.handpan.noteStatus(now):{}),...this.handpanSearch.status(this.beat),...this.typingToms.status(),...this.packetLayers.status(),...this.carbon.status(),...this.panningRoll.status(this.beat),...this.panningChop.status(),...this.selectedPanning.status(this.beat),...this.current.status(),history,voiceStartBeat:this.referenceVoice.started,voiceMix:this.voiceMix||0,nativeVoiceMix:this.referenceVoice.nativeMix(this.beat),voiceGain:this.referenceVoice.voiceGain(this.beat),voiceReleasing:this.referenceVoice.releasing(this.beat),voiceReleaseReason:this.referenceVoice.reason,voiceReturnSeconds:this.referenceVoice.releasing(this.beat)?Math.max(0,(this.referenceVoice.until-this.beat)*60/(this.currentBpm||132)):0,voiceFilter:this.voiceFilter||0,voiceNative:!!this.voiceNative,voiceEngaged:!!this.voiceEngaged,voiceReference:this.dropVoice&&this.phase==='drop'||this.referenceVoice.active(this.beat),typingHeld:this.phase==='build'&&!Number.isFinite(this.buildUntil),mode:'maps-burst',genre:this.genre,phase:this.phase,rhythmCeiling:this.rhythmCeiling,beatsLeft,label:!['off','idle'].includes(this.panningRoll.phase)?'Panning · '+({blending:'blending into rolling kick',background:'building toward rolling solo',solo:'solo rolling kick',hats:'rolling kick + hats',return:'returning to current groove'}[this.panningRoll.phase]):this.voiceEngaged?(this.referenceVoice.releasing(this.beat)?'Voice search · returning to normal':this.referenceVoice.mode==='audition'?'Voice search · sound preview':'Voice search · timed phrase'):`${this.developing?'Activity '+Math.round(this.searchEnergy*100)+'% · '+['quiet','growl','percussion','variation'][this.addons.stage]:this.phase==='drop'&&this.musicalDrop?'Techno + chopped saw':'Burst breaks × Swan Song'} · ${this.phase==='build'&&!Number.isFinite(this.buildUntil)?'typing held':this.phase}${beatsLeft?` · ${Math.ceil(beatsLeft)} beats left`:''}`,cue:'existing Maps inference / explicit test',regularTension:this.tension.regular,searchTension:this.tension.search,activityGain:this.developing?this.activityGate:this.searchMotion.gate,activityStage:this.addons.stage,activitySeconds:this.addons.activeSeconds,activityFamily:this.addons.family,machinedSolo:this.addons.isSolo,panningRhythm:this.developing?this.optionsRhythm:0,activityLastAddition:this.addons.lastAddition,dropVariant:this.dropVariant,searchEnergy:this.searchEnergy,searchIntensity:this.searchEnergy>.78?'surge':this.searchEnergy>.48?'busy':this.searchEnergy>.18?'moving':'space',energy:this.phase==='drop'?this.searchEnergy:this.pressure};
 }
}
