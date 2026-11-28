import test from 'node:test';
import assert from 'node:assert/strict';
import {GuitarSession} from '../app/web/guitar-session.js';
import {PianoAudio} from '../app/web/piano-audio.js';

function guitarFixture(){
 const calls={created:0,closed:0,prepared:0,built:[],silenced:0,ticks:0,claims:0};
 const s=Object.create(GuitarSession.prototype);
 Object.assign(s,{epoch:0,params:{},voices:[],publish(){},ensemble:{leave(){}},channel:{postMessage(){calls.claims++;}},
  state:{graph:{graph:{studio:{assignments:['none','none','none','none','none']}}}},
  router:{createContext(){calls.created++;return {state:'running',sampleRate:44100,resume:async()=>{},close:async()=>{calls.closed++;}};},prepare:async()=>{calls.prepared++;},disconnect(){}},
  prepareSamples:async()=>[{},{}],tick(){calls.ticks++;},prepareTrack(track){
   if(s.voices[track-1])return s.voices[track-1];calls.built.push(track);
   const silent={silence(){calls.silenced++;}};
   return s.voices[track-1]={audio:silent,band:silent,transformAudio:silent,packetAudio:silent,instagramAudio:silent};
  }});
 return {s,calls};
}
test('silent warmup prepares admitted tracks without claiming or starting the musical scheduler',async()=>{
 const {s,calls}=guitarFixture();await s.warm([1,1,3]);
 assert.deepEqual(calls.built,[1,3]);assert.equal(calls.created,1);assert.equal(calls.prepared,1);
 assert.equal(calls.claims,0);assert.equal(calls.ticks,0);assert(!s.enabled);
 s.stop();assert.equal(calls.closed,1);
});
test('first and repeated Instagram entries reuse the prepared stream, while full stop closes it',async()=>{
 const {s,calls}=guitarFixture();await s.warm([1]);const ctx=s.ctx,voice=s.voices[0];
 for(let i=0;i<3;i++){
  s.state.graph.graph.studio.assignments[0]='guitar';await s.start();assert(s.enabled);assert.equal(s.ctx,ctx);assert.equal(s.voices[0],voice);
  s.stop({keepOutput:true});assert(!s.enabled);assert.equal(s.stopPulse,null);assert.equal(calls.closed,0);
 }
 assert.equal(calls.silenced,15);assert.equal(calls.created,1);assert.deepEqual(calls.built,[1]);
 s.stop();assert.equal(calls.closed,1);assert.equal(s.ctx,null);assert.deepEqual(s.voices,[]);
});
test('panic during cold preparation cannot reconnect or build a retired Guitar output',async()=>{
 const {s,calls}=guitarFixture();let release;s.prepareSamples=()=>new Promise(r=>release=r);
 const pending=s.warm([1]);s.stop();release([{},{}]);assert.equal(await pending,null);
 assert.equal(calls.closed,1);assert.equal(calls.prepared,0);assert.deepEqual(calls.built,[]);
});
test('concurrent warmup and entry share one output and one graph',async()=>{
 const {s,calls}=guitarFixture();s.state.graph.graph.studio.assignments[0]='guitar';
 try{await Promise.all([s.warm([1]),s.start()]);assert(s.enabled);assert.equal(calls.created,1);assert.equal(calls.prepared,1);assert.deepEqual(calls.built,[1]);}finally{s.stop();}
});
test('Piano can stay silent with its stream open between apps and suspends after the session stops',async()=>{
 const calls={built:0,resumed:0,suspended:0,prepared:0};
 const param={cancelScheduledValues(){},setTargetAtTime(){}};
 const a=new PianoAudio({outputRouter:{prepare:async()=>{calls.prepared++;}}});
 a._build=()=>{calls.built++;a.context={state:'running',currentTime:1,resume:async()=>{calls.resumed++;},suspend:async()=>{calls.suspended++;}};a.master={gain:param};};
 await a.prepareOutput();assert(!a.enabled);a.stop();await new Promise(r=>setTimeout(r,80));
 assert.equal(calls.suspended,0);assert.equal(calls.built,1);assert.equal(calls.prepared,1);
 a.keepOutputOpen=false;a.stop();await new Promise(r=>setTimeout(r,80));assert.equal(calls.suspended,1);
});
