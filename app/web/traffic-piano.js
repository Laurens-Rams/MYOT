import {musicPermission} from './signal-bridge.js';
import {TrafficPhrase,trafficForInput} from './traffic-playing.js';
import {pianoKeys} from './piano-clock.js';
import {pitchWindow,distancePosition,harmonyAmount} from './piano-phrasing.js';
import {leftHandNotes} from './jazz-clock.js';
import {HarmonicGesture,sharedHarmony,musicFor,chordAt,melodyAt} from './harmonic-structure.js';

export function updateTrafficPiano(clock,state,now){
 const {settings}=clock;
 if(settings.jazz&&clock.jam){
  const jam=clock.jam;jam.settings=settings;jam.received=now;jam.enabled=clock.enabled;
  if(jam.anchor===null&&clock.enabled)jam.reset(now);jam.advance(now);jam.bpm=settings.rhythm.bpm||120;
 }
 for(const track of clock.tracks){
  const source=state.graph?.tracks?.find(r=>r.track===track.track);
  const device=state.devices?.find(d=>d.track===track.track-1&&d.admitted);
  const identity=`${state.graph?.session}|${device?.id}|${source?.generation}|${device?.wifi?.association_epoch}|${device?.wifi?.reception_resets}`;
  if(track.trafficIdentity!==identity){clock.deactivate(track);track.trafficIdentity=identity;track.trafficPhrase=new TrafficPhrase(now);track.harmonicGesture=new HarmonicGesture(now);}
  const age=source?.age_s??Infinity,freshFor=state.config?.stale_s??8;
  const active=!!(clock.enabled&&state.running&&!state.connection_lost&&!state.output?.panic&&!musicPermission(state,track.track,'piano',device?.id).hard&&source?.piano_active&&source.fresh&&age<freshFor);
  track.level=Math.max(0,Math.min(1,source?.closeness||0))*10;track.generation=source?.generation;
  track.deadline=now+Math.max(0,freshFor-age);track.rhythmLabel='Traffic';
  if(!active){clock.deactivate(track);track.trafficPhrase=new TrafficPhrase(now);track.harmonicGesture=null;continue;}
  if(!track.active){track.active=true;track.trafficPhrase=new TrafficPhrase(now);track.harmonicGesture=new HarmonicGesture(now);}
  track.phrase='Waiting for traffic';
 }
 // Keep a shared tempo anchor for drum timing without running the old note clock.
 clock.interval=60/(settings.rhythm.bpm||120)/4;
 if(!Number.isFinite(clock.nextBeat))clock.nextBeat=now;
}
export function tickTrafficPiano(clock,now){
 const {settings}=clock,sound=settings.piano;
 if(settings.jazz)clock.jam.advance(now);
 const genie=settings.jazz?clock.jam.genieAt(now):settings.genie;
 const all=pianoKeys(genie,sound);
 for(const track of clock.tracks){
  if(!track.active)continue;
  if(now-clock.receivedAt>.75||now>=track.deadline){clock.deactivate(track);track.trafficPhrase=null;continue;}
  const harmony=settings.jazz?0:harmonyAmount(track.level,genie,'Beat');
  const simulated=(clock.movementState.simulations||(clock.movementState.simulation?[clock.movementState.simulation]:[])).some(s=>s.track===track.track);
  if(clock.movementState.graph.graph.studio?.piano_style==='harmonic'){
   if(!all.length)continue;
   const gesture=track.harmonicGesture??=new HarmonicGesture(now),pulse=gesture.take(trafficForInput(clock.readTraffic(track.track,now),simulated),now);
   if(!pulse)continue;
   const stage=sharedHarmony.touch(clock.movementState,now),music=musicFor(clock.movementState,track.track),raw=track.level/10,position=gesture.position(raw);
   const chord=pulse.step%4===0||track.harmonicStage!==stage||track.harmonicBand!==gesture.band||now-(track.lastTime??-Infinity)>1.2;
   const proposed=chord?chordAt(music,stage,position):[melodyAt(music,stage,raw,pulse.step)];
   const fit=n=>{const same=all.filter(a=>(a-n)%12===0);return (same.length?same:all).reduce((a,b)=>Math.abs(b-n)<Math.abs(a-n)?b:a,all[0]);};
   const notes=[...new Set(proposed.map(fit))];if(!notes.length)continue;
   track.harmonicStage=stage;track.harmonicBand=gesture.band;track.lastTime=now;track.phrase=chord?'Burst chord':'Burst answer';
   clock.onHit({id:++clock.sequence,track:track.track,epoch:track.epoch,at:now,deadlineAt:Math.min(track.deadline,now+.22),reason:'Traffic',
    keyList:all,harmonyKeys:all,structuredNotes:notes,fixedNote:notes[0],modelOnly:false,level:track.level,
    velocity:(chord?.4:.34)+.2*pulse.strength,duration:chord?Math.min(1.1,sound.note_length??.65):.18,
    release:chord?Math.min(3,sound.release??1.8):Math.min(1.3,sound.release??.8)});
   continue;
  }
  const pulse=(track.trafficPhrase??=new TrafficPhrase(now)).take(trafficForInput(clock.readTraffic(track.track,now),simulated),now,settings.rhythm.bpm,harmony>0);
  if(!pulse){track.phrase='Waiting for traffic';continue;}
  const position=distancePosition(track.level,settings.rhythm),keyList=pitchWindow(all,position,genie);
  if(!keyList.length)continue;
  const deltaTime=Number.isFinite(track.lastTime)?Math.max(0,now-track.lastTime):1;
  track.lastTime=now;track.phrase='Traffic phrase';track.key=Math.min(7,Math.floor(position*8))+1;
  clock.onHit({id:++clock.sequence,track:track.track,epoch:track.epoch,at:now,
   deadlineAt:Math.min(track.deadline,now+.22,pulse.until),reason:'Traffic',button:track.key-1,
   deltaTime,level:track.level,keyList,harmonyKeys:all,root:genie.root??0,scale:genie.scale??'minor_pentatonic',
   temperature:genie.temperature??.25,repeatLimit:genie.repeat_limit??1,
   modelOnly:!(genie.chord_style==='rooted'&&harmony>0),modelVoices:harmony>.05?(harmony>.5?3:2):1,
   harmonyAmount:harmony,chordMotion:genie.chord_motion??.85,chordLevel:genie.chord_level??1.25,chordRegister:genie.chord_register??48,
   velocity:.32+.25*pulse.strength,accent:.18*pulse.strength,
   duration:Math.min(sound.note_length??.45,pulse.interval*1.5),release:sound.release??1.2});
  if(settings.jazz&&clock.movementState.graph.graph.studio?.piano_style==='jazz_duet'){
   const n=track.trafficStep??0;track.trafficStep=n+2;
   const register=settings.blues.register??36,band=settings.blues.style==='simple'?0:settings.blues.style==='busy'?2:1;
   const palette=pianoKeys({...genie,note_min:21,note_max:108},{});
   const notes=[...new Set(leftHandNotes(n,genie.root,register,band).map(note=>palette.length?palette.reduce((a,b)=>Math.abs(b-note)<Math.abs(a-note)?b:a,palette[0]):note))];
   if(notes.length)clock.onLeft?.({track:track.track,notes,at:now,duration:sound.note_length??.45,release:sound.release??1.2,
    velocity:(.35+.15*pulse.strength)*(settings.blues.volume??.7),accent:.15,reason:'Traffic'});
  }
 }
}
