import {pitchWindow, distancePosition, melodicButton} from './piano-phrasing.js';

export const BLUES_FORM = [0,0,0,0,5,5,0,0,7,5,0,7];
export const BLUES_PATTERNS = ['Bass + chords', 'Steady shuffle', 'Rolling shuffle'];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function bluesChord(beat,key=0) {
  const bar=((Math.floor((beat+1e-8)/4)%12)+12)%12;
  return {bar:bar+1,root:(key+BLUES_FORM[bar])%12};
}
export function leftHandNotes(step, root, register, band) {
  const bass=register+root, slot=((step%8)+8)%8;
  if(band===0)return slot===0?[bass,bass+7]:slot===4?[bass+16,bass+22]:[];
  if(band===1 && slot%2)return [];
  const sixth=[7,7,9,9,10,10,9,9][slot];
  return band===2 && slot===6?[bass,bass+9,bass+16]:[bass,bass+sixth];
}

// One beat domain drives the right-hand model requests and left-hand patterns.
// Distance changes density; it cannot change the bar length or the chord clock.
export class JazzClock {
  constructor({tracks,onHit,onReset,onLeft,onLeftReset,keys}) {
    Object.assign(this,{tracks,onHit,onReset,onLeft,onLeftReset,keys});
    this.sequence=0;this.leftCount=0;this.reset();
  }
  reset(now=null) {
    this.anchor=now===null?null:now+.08;this.beat=0;this.nextStep=0;this.bpm=125;
    this.left=null;this.lefts=[];this.band=null;this.patternBar=null;this.onLeftReset?.();
  }
  advance(now) {
    if(this.anchor!==null && now>this.anchor){this.beat+=(now-this.anchor)*this.bpm/60;this.anchor=now;}
  }
  beatAt(at) {return this.anchor===null?0:this.beat+(at-this.anchor)*this.bpm/60;}
  timeFor(beat) {return this.anchor+(beat-this.beat)*60/this.bpm;}
  genieAt(at) {return {...this.settings?.genie,root:bluesChord(Math.max(0,this.beatAt(at)),this.settings?.jazz.root??0).root,
    scale:this.settings?.genie.scale||'major_blues'};}
  deactivate(track) {
    if(track.active){track.active=false;track.epoch++;track.lastTime=-Infinity;this.onReset(track.track);}
  }
  update(state,now,settings,enabled) {
    if(this.settings?.blues.style!==settings.blues.style){this.onLeftReset?.();this.band=null;this.lefts.forEach(left=>left.band=null);}
    this.settings=settings;this.received=now;this.enabled=enabled;
    if(this.anchor===null && enabled)this.reset(now);
    this.advance(now);this.bpm=clamp(Number(settings.rhythm.bpm)||125,20,240);
    const valid=!!(enabled&&state?.running&&!state?.connection_lost&&!state?.output?.panic);
    const freshFor=state?.config?.stale_s??8;
    const fresh=s=>valid&&s?.fresh&&Number.isFinite(s.age_s)&&s.age_s<freshFor;
    for(const track of this.tracks){
      const source=state.graph?.tracks?.find(s=>s.track===track.track);
      if(track.generation!==source?.generation){this.deactivate(track);track.generation=source?.generation;track.note=null;track.hits=0;track.phraseIndex=0;}
      track.level=clamp(Number(source?.closeness)||0,0,1)*10;
      track.deadline=now+Math.max(0,freshFor-(source?.age_s??Infinity));
      if(!fresh(source)||!source.piano_active||settings.jazz.playing==='genie')this.deactivate(track);
      else track.active=true;
      track.rhythmLabel=track.level<3.33?'Half':track.level<6.67?'Quarter':'Swung eighth';
      track.phrase='12-bar blues';
    }
    const sources=state.graph?.tracks?.filter(s=>fresh(s)&&s.blues_active)||[];
    for(const old of this.lefts)if(!sources.some(s=>s.track===old.track&&s.generation===old.generation))this.onLeftReset?.(old.track);
    this.lefts=sources.map(source=>({...this.lefts.find(s=>s.track===source.track&&s.generation===source.generation),track:source.track,generation:source.generation,level:clamp(Number(source.closeness)||0,0,1),deadline:now+freshFor-source.age_s}));
    this.left=this.lefts[0]||null;
  }
  tick(now,lookahead=.075,timeout=2.5) {
    if(!this.enabled||this.anchor===null)return;
    this.advance(now);
    for(const track of this.tracks)if(now-this.received>timeout||now>=track.deadline)this.deactivate(track);
    this.lefts=this.lefts.filter(left=>{if(now-this.received>timeout||now>=left.deadline){this.onLeftReset?.(left.track);return false;}return true;});this.left=this.lefts[0]||null;
    const swing=this.settings.jazz.swing??.6;
    const stepBeat=step=>Math.floor(step/2)+(step%2?swing:0);
    // Discard a stalled tab's missed subdivisions; never catch up in a burst.
    if(this.timeFor(stepBeat(this.nextStep))<now-.12){
      this.nextStep=Math.max(this.nextStep,Math.floor(this.beat)*2);
      while(this.timeFor(stepBeat(this.nextStep))<now-.001)this.nextStep++;
    }
    for(let guard=0;guard<4;guard++){
      const beat=stepBeat(this.nextStep),at=this.timeFor(beat);
      if(at>now+lookahead)return;
      const step=this.nextStep++,genie=this.genieAt(at),seconds=60/this.bpm;
      const end=this.timeFor((Math.floor((beat+1e-8)/4)+1)*4);
      for(const track of this.tracks){
        const spacing=track.level<3.33?4:track.level<6.67?2:1;
        if(!track.active||step%spacing||at>=track.deadline)continue;
        const all=this.keys(genie,{}),keyList=pitchWindow(all,distancePosition(track.level,this.settings.rhythm),genie);
        if(!keyList.length)continue;
        const interval=spacing===1?(step%2?1-swing:swing)*seconds:spacing*.5*seconds;
        const button=melodicButton(track.level,track.phraseIndex++,genie.melody_motion??.6);
        const deltaTime=Number.isFinite(track.lastTime)?Math.max(0,at-track.lastTime):1;
        track.lastTime=at;track.key=button+1;
        this.onHit({id:++this.sequence,track:track.track,epoch:track.epoch,button,deltaTime,
          level:track.level,temperature:clamp((genie.temperature??.25)+(genie.intensity??.35)*track.level*.025,0,1),
          keyList,harmonyKeys:all,harmonyAmount:0,repeatLimit:genie.repeat_limit??2,
          root:genie.root,scale:genie.scale,velocity:.35+track.level*.035,
          duration:this.settings.piano.note_length??.45,release:this.settings.piano.release??.35,
          accent:step%8===0?.35:0,phraseStart:step%8===0,at,deadlineAt:end,reason:'Beat'});
      }
      for(const left of this.lefts)if(at<left.deadline && this.settings.blues.style!=='genie'){
        const params=this.settings.blues,bar=Math.floor(step/8);
        if(left.patternBar!==bar || left.band==null){
          left.patternBar=bar;
          left.band=params.style==='simple'?0:params.style==='shuffle'?1:params.style==='busy'?2:Math.min(2,Math.floor(left.level*3));
        }
        const palette=this.keys({...genie,note_min:21,note_max:108},{});
        const notes=[...new Set(leftHandNotes(step,genie.root,params.register??36,left.band).map(note=>palette.length?palette.reduce((best,n)=>Math.abs(n-note)<Math.abs(best-note)?n:best,palette[0]):note))];
        if(notes.length){
          const interval=left.band===0?2:left.band===1?1:step%2?1-swing:swing;
          this.onLeft?.({track:left.track,notes,at,duration:this.settings.piano.note_length??.45,release:this.settings.piano.release??.35,
            velocity:(.4+left.level*.2)*(params.volume??.7),accent:step%8===0?.4:.15});
          this.leftCount++;
        }
      }
    }
  }
  status(now) {
    const chord=bluesChord(Math.max(0,this.beatAt(now)),this.settings?.jazz.root??0);
    return {...chord,beat:Math.floor(Math.max(0,this.beatAt(now))%4)+1,scale:this.genieAt(now).scale,
      rightStyle:this.settings?.jazz.playing==='genie'?'Free Genie':'Blues melody',
      leftActive:!!this.left,pattern:this.settings?.blues?.style==='genie'?'Free Genie':BLUES_PATTERNS[this.left?.band??0],leftCount:this.leftCount};
  }
}
