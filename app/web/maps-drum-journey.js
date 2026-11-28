// A position selects a family of complete two-bar RAVE waveforms. Only the
// transport and gesture routing live here. No MIDI or individual hits are made.
const themes=[
 ['Deep pulse','Hypnotic','Bellsy','Scatter'],
 ['Dub current','Ether','Shuffle','Cascade'],
 ['Machine room','Motor','Ricochet','Machined'],
 ['Afterhours','Islander','Lunar','Jolt']
];
export class MapsDrumJourney {
 constructor(){
  this.theme=0;this.position=0;this.lastMatch=this.lastSearch=this.lastTyping=this.lastPan=-Infinity;
 }
 nextTheme(){this.theme=(this.theme+1)%themes.length;this.position=0;}
 advance(){if(++this.position===3)this.nextTheme();}
 take(now,timing,params,connection){
  const {maps,soundTail}=connection;
  if(!connection.connected){this.identity=null;this.lastPulse=null;return [];}
  const stream=maps?.stream??this.stream??'';
  const key=String(connection.identity)+'|'+stream;
  if(!soundTail&&this.identity!==key){Object.assign(this,new MapsDrumJourney());this.identity=key;this.lastPulse=null;this.typingAt=null;this.lastCue=null;this.testId=null;}
  this.stream=stream;
  const manual=connection.mapsTest,test=manual&&manual.id!==this.testId?manual.kind:null;
  if(manual)this.testId=manual.id;
  let cue=null;
  if(!soundTail&&maps?.available&&maps.inputAvailable){
   const search=maps.search||maps.searchEvent,typing=maps.typing||maps.typingEvent;
   if(test==='search'||search&&maps.searchStamp>this.lastSearch){
    this.nextTheme();cue='search';this.lastSearch=maps.searchStamp??this.lastSearch;
   }else if(test==='typing'||typing&&maps.typingStamp>this.lastTyping){
    if(test||this.typingAt==null||now-this.typingAt>1.2){this.position=0;cue='typing';}
    this.typingAt=now;this.lastTyping=maps.typingStamp??this.lastTyping;
   }else if(test==='pan'||!search&&!typing&&!maps.voice&&!maps.voiceEvent&&maps.strength>0&&maps.panActive&&maps.matchedStamp>this.lastMatch){
    if(test||maps.matchedStamp-this.lastPan>350){this.advance();cue='pan';}
    this.lastPan=maps.matchedStamp??this.lastPan;
   }
  }
  if(Number.isFinite(maps?.matchedStamp))this.lastMatch=Math.max(this.lastMatch,maps.matchedStamp);
  if(cue)this.lastCue=cue;
  // Update a finite playback lease twice per beat. A delayed UI tick resumes
  // at the current musical phase. It never replays the gestures that elapsed.
  const beat=timing.beat+.008*timing.bpm/60,pulse=Math.floor(beat*2);
  if(!cue&&pulse===this.lastPulse&&this.bpm===timing.bpm)return [];
  this.bpm=timing.bpm;this.lastPulse=pulse;
  return [{type:'maps-journey',sample:'phrase',region:3*this.theme+this.position,at:now+.008,beat,bpm:timing.bpm,
   amount:Math.max(params.packet_gain,params.packet_pulse_gain),velocity:85,role:'drum-journey',cue:true,gesture:!!cue,gestureKind:cue}];
 }
 status(){return {journey:true,region:3*this.theme+this.position,theme:themes[this.theme][0],destination:themes[(this.theme+1)%themes.length][0],figure:themes[this.theme][1+this.position],
  position:this.position,steps:3,lastCue:this.lastCue,genre:'journey',phase:'regular',history:[],latest:{up:0,down:0},voiceGain:1,activityFamily:themes[this.theme][0]};}
}
