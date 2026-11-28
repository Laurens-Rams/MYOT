import test from 'node:test';
import assert from 'node:assert/strict';
import {SoundTransitions,SWITCH_EDGE_SECONDS} from '../app/web/sound-transitions.js';
import {InstrumentOutput} from '../app/web/audio-output.js';
import {VoiceRevealSession,VOICE_RELEASE_SECONDS} from '../app/web/voice-reveal-session.js';
import {AppVoices} from '../app/web/app-voices.js';

const state=()=>({running:true,devices:[{track:0,id:'phone',admitted:true,wifi:{associated:true}}],
 graph:{session:'s',tracks:[{track:1,fresh:true,generation:1}],graph:{nodes:[],edges:[],studio:{assignments:['neutral'],traffic_kit:{},shared:{bpm:120}}}}});

test('direct selection starts now, finishes its click edge in 12 ms, and is not reset by packets',()=>{
 let now=0,events=0;const f=new SoundTransitions({now:()=>now,onEnvelope:()=>events++}),s=state();
 const up=()=>f.update(s,{enabled:true,seconds:0});up();s.graph.graph.studio.assignments[0]='synth';up();
 assert.equal(f.phones.get(1).target,'synth');const count=events;
 now=3;up();assert.equal(events,count);assert.equal(f.gain(1,'synth'),.25);assert.equal(f.gain(1,'neutral'),.75);
 now=6;up();assert.equal(events,count);assert.equal(f.gain(1,'synth'),.5);
 now=SWITCH_EDGE_SECONDS*1000;up();assert.equal(events,count);assert.equal(f.gain(1,'synth'),1);assert.equal(f.gain(1,'neutral'),0);
 s.output={panic:true};up();assert.equal(f.gain(1,'neutral'),0);
});

test('interrupted fades preserve the audio-clock gain even when the page clock is far ahead',()=>{
 for(const nativeHold of [true,false]){
  const calls=[],param={value:1,cancelScheduledValues:at=>calls.push(['cancel',at]),setValueAtTime:(v,at)=>calls.push(['set',v,at]),linearRampToValueAtTime:(v,at)=>calls.push(['ramp',v,at])};
  if(nativeHold)param.cancelAndHoldAtTime=at=>calls.push(['hold',at]);
  const ctx={state:'running',currentTime:20},r=new InstrumentOutput({settings:{mode:'speakers'}});
  const route={context:ctx,phone:1,instrument:'synth',gain:{gain:param},scheduled:{from:0,to:1,start:19.75,duration:1}};
  r.fadeRoutes.push(route);const before=performance.now();
  r.setRouteEnvelope(1,'synth',{from:.9,to:0,start:before,duration:500});
  assert.equal(route.scheduled.from,.25,'uses the sound actually playing, not the incoming .9 estimate');
  if(nativeHold){assert.deepEqual(calls[0],['hold',20]);assert(!calls.some(c=>c[0]==='set'));}
  else assert.deepEqual(calls[1],['set',.25,20]);
  assert.equal(calls.at(-1)[0],'ramp');assert.equal(calls.at(-1)[1],0);
  r.setRouteEnvelope(1,'synth',{from:0,to:0,start:performance.now(),duration:0});
  assert(calls.some(c=>c[0]==='set'&&c[1]===0),'safety resets remain immediate');
 }
});

function voiceHarness(){
 const calls=[],timers=[];
 const ctx={state:'running',currentTime:4,close:async()=>{calls.push('close');ctx.state='closed';}};
 const output={gain:{value:.4,cancelAndHoldAtTime:at=>calls.push(['hold',at]),linearRampToValueAtTime:(v,at)=>calls.push(['ramp',v,at])}};
 const session=new VoiceRevealSession({router:{disconnect:c=>calls.push(['disconnect',c])},defer:(fn,ms)=>{timers.push({fn,ms});return timers.length;},cancelDeferred:()=>{}});
 Object.assign(session,{enabled:true,context:ctx,output,node:{port:{postMessage:m=>calls.push(m)}},track:1,appSample:{}});
 return {session,ctx,output,calls,timers};
}

test('replacing a voice releases its own output, then disposes only the outgoing context',()=>{
 const h=voiceHarness();h.session.stop({release:true});
 assert.equal(h.ctx.state,'running');assert(!h.session.enabled);assert.equal(h.session.context,null);
 assert.deepEqual(h.calls,[['hold',4],['ramp',0,4+VOICE_RELEASE_SECONDS]]);assert.equal(h.timers[0].ms,25);
 const next={state:'running'};h.session.context=next;h.timers[0].fn();
 assert.equal(h.ctx.state,'closed');assert.equal(next.state,'running');assert.equal(h.session.context,next);
 assert.equal(h.session.retiring.size,0);h.session.context=null;h.session.destroy();
});

test('silencing during a voice release closes the outgoing context immediately',()=>{
 const h=voiceHarness();h.session.stop({release:true});h.session.stop();
 assert.equal(h.ctx.state,'closed');assert.equal(h.session.retiring.size,0);
 h.timers[0].fn();assert.equal(h.calls.filter(c=>c==='close').length,1);h.session.destroy();
});

test('a quiet app releases its announcement, while mute still cancels immediately',()=>{
 const stops=[],s=state(),h=new AppVoices({settings:()=>({appVoices:true}),readInput:()=>({measured:true,device:s.devices[0],data:{stream_id:'x'},serviceView:{primary:s.app}})});
 h.sessions.set(1,{voiceTrack:1,enabled:true,fadeOut:seconds=>stops.push(['fade',seconds]),stop:()=>stops.push(['stop']),update(){},destroy(){}});
 const identity='s|phone|x|undefined|undefined';h.auto.set(1,{identity,app:'Instagram'});
 s.app=null;h.update(s,{enabled:true});assert.deepEqual(stops.at(-1),['fade',.15]);
 h.auto.set(1,{identity,app:'Instagram'});s.devices[0].muted=true;h.update(s,{enabled:true});assert.deepEqual(stops.at(-1),['stop']);h.destroy();
});
