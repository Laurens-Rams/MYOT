import test from 'node:test';
import assert from 'node:assert/strict';
import {DubSession} from '../app/web/dub-session.js';
import {OverlapSessions} from '../app/web/overlap-sessions.js';

const param=()=>({value:0,cancelScheduledValues(){},setValueAtTime(v){this.value=v;},setTargetAtTime(v){this.value=v;}});
function node(){return {connect(){},disconnect(){},gain:param(),frequency:param(),Q:param(),pan:param(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()};}
function fixture(){
 const calls={created:0,closed:0,routed:0,prepared:0,ticks:0,claims:0},s=Object.create(DubSession.prototype);
 const ctx={state:'running',currentTime:10,sampleRate:8000,resume:async()=>{},close:async()=>{calls.closed++;ctx.state='closed';},audioWorklet:{addModule:async()=>{}},createBuffer:(channels,length)=>({getChannelData:()=>new Float32Array(length)}),createGain:node,createBiquadFilter:node,createConvolver:node,createDynamicsCompressor:node,createStereoPanner:node};
 Object.assign(s,{epoch:0,voices:[],detailPositions:{clear(){}},channel:{postMessage(){calls.claims++;}},publish(){},tick(){calls.ticks++;for(const v of s.voices)v.output.gain.setValueAtTime(.5);},
  state:{graph:{graph:{studio:{assignments:['synth']}}}},router:{createContext(){calls.created++;return ctx;},connectPhone(){calls.routed++;},prepare:async()=>{calls.prepared++;},disconnect(){}}});
 return {s,calls,ctx};
}
const OldNode=globalThis.AudioWorkletNode;
globalThis.AudioWorkletNode=class {constructor(){Object.assign(this,node());this.messages=[];this.port={postMessage:m=>this.messages.push(m)};}};
test.after(()=>{globalThis.AudioWorkletNode=OldNode;});

test('silent synth warmup prepares one stream and no musical scheduling',async()=>{
 const {s,calls}=fixture();await s.warm();assert.equal(calls.created,1);assert.equal(calls.routed,5);assert.equal(calls.prepared,1);assert.equal(calls.ticks,0);assert.equal(calls.claims,0);assert(!s.enabled);
 assert(s.voices.every(v=>v.output.gain.value===0&&v.node.messages.at(-1).idle===true));s.stop();assert.equal(calls.closed,1);
});
test('repeated synth handovers retain the audio graph, silence idle voices and reset musical history',async()=>{
 const {s,calls,ctx}=fixture();await s.warm();const first=s.voices[0],gesture=first.gesture;
 for(let i=0;i<3;i++){
  await s.start();assert(s.enabled);assert.equal(s.context,ctx);assert.equal(s.voices[0],first);assert.equal(first.node.messages.at(-1).idle,false);
  first.bedNotes=[60];first.spotifyGesture={old:true};s.stop({keepOutput:true});
  assert(!s.enabled);assert.equal(s.stopPulse,null);assert.equal(first.output.gain.value,0);assert.equal(first.node.messages.at(-1).idle,true);
  assert.equal(first.bedNotes,undefined);assert.equal(first.spotifyGesture,undefined);assert.notEqual(first.gesture,gesture);assert.equal(calls.closed,0);
 }
 assert.equal(calls.created,1);assert.equal(calls.routed,5);s.stop();assert.equal(calls.closed,1);assert.equal(s.context,null);assert.deepEqual(s.voices,[]);
});
test('concurrent preparation and first entry build the synth graph once',async()=>{
 const {s,calls}=fixture();try{await Promise.all([s.warm(),s.start()]);assert(s.enabled);assert.equal(calls.created,1);assert.equal(calls.routed,5);assert.equal(calls.prepared,1);}finally{s.stop();}
});
test('panic while the synth worklet loads cannot reconnect a retired stream',async()=>{
 const {s,calls,ctx}=fixture();let release;ctx.audioWorklet.addModule=()=>new Promise(r=>release=r);
 const pending=s.warm();s.stop();release();assert.equal(await pending,null);assert.equal(calls.closed,1);assert.equal(calls.routed,0);assert.equal(calls.prepared,0);
});
test('app departure during synth loading leaves only a silent reusable stream',async()=>{
 const {s,calls,ctx}=fixture();let release;ctx.audioWorklet.addModule=()=>new Promise(r=>release=r);
 const pending=s.start();s.stop({keepOutput:true});release();await pending;
 assert(!s.enabled);assert.equal(calls.claims,0);assert.equal(calls.closed,0);assert(s.voices.every(v=>v.node.messages.at(-1).idle));
 await s.start();assert(s.enabled);assert.equal(calls.created,1);s.stop();
});
test('overlap group retains streams only on handover, while Silence all fully stops them',async()=>{
 const calls=[],g=new OverlapSessions(['synth','bows'],id=>({enabled:false,starting:false,update(){},warm(){calls.push([id,'warm']);},start(){this.enabled=true;},stop(options){calls.push([id,'stop',options]);this.enabled=false;}}),{keepOutput:true});
 const state={graph:{graph:{nodes:[],studio:{assignments:['synth']}}}};g.update(()=>state);await g.warm(['synth','guitar']);await g.start();state.graph.graph.studio.assignments=[];await g.start();assert.deepEqual(calls.at(-1),['synth','stop',{keepOutput:true}]);g.stop();assert.deepEqual(calls.at(-1),['synth','stop',undefined]);assert.equal(g.sessions.size,1);
});

test('idle worklet emits zeros, skips synthesis and ignores late actions until resumed',async()=>{
 const previous={AudioWorkletProcessor:globalThis.AudioWorkletProcessor,registerProcessor:globalThis.registerProcessor,sampleRate:globalThis.sampleRate};let Processor;
 globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage(){}};}};globalThis.registerProcessor=(_name,type)=>Processor=type;globalThis.sampleRate=8000;
 try{
  await import('../app/web/dub-worklet.js');const p=new Processor();let processed=0,resets=0,sets=0;
  p.active={reset(){resets++;},set(){sets++;},process(l,r){processed++;l.fill(.3);r.fill(.3);}};
  p.port.onmessage({data:{idle:true}});const left=new Float32Array(128).fill(1),right=new Float32Array(128).fill(1);
  for(let i=0;i<5;i++)p.process([],[[left,right]]);
  p.port.onmessage({data:{activityHit:{note:60}}});p.port.onmessage({data:{voice:'synth',gate:true}});
  assert(left.every(x=>x===0)&&right.every(x=>x===0));assert.equal(processed,0);assert.equal(sets,0);assert.equal(resets,1);
  p.port.onmessage({data:{idle:false}});p.process([],[[left,right]]);assert.equal(processed,1);assert(left.every(x=>x>.29));
 }finally{Object.assign(globalThis,previous);}
});
