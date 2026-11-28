import test from 'node:test';
import assert from 'node:assert/strict';
import {InstrumentOutput,outputSettings} from '../app/web/audio-output.js';
import {AppVoiceOutput} from '../app/web/app-voice-output.js';
function context(channels=16){
 const nodes=[];const node=()=>{const n={gain:{value:1,cancelScheduledValues(){},setValueAtTime(v){this.value=v;},linearRampToValueAtTime(v){this.value=v;}},connections:[],connect(...args){this.connections.push(args);},disconnect(){this.connections=[];}};nodes.push(n);return n;};
 return {nodes,currentTime:0,state:'running',sinkId:'',destination:{maxChannelCount:channels},createGain:node,createChannelSplitter:node,createChannelMerger:node,async setSinkId(id){this.sinkId=id;},addEventListener(){}};
}
test('switching app voices keeps one running hardware stream and a separate stereo bus per phone',async()=>{
 let opens=0,ends=0,worklets=0,decodes=0;const tracks=[];
 const router={createContext(){opens++;return {...context(),sampleRate:8000,resume:async()=>{},close:async()=>{ends++;},
  audioWorklet:{addModule:async()=>{worklets++;}},createBuffer:(_,n)=>({getChannelData:()=>new Float32Array(n)}),
  decodeAudioData:async()=>{decodes++;return {};}};},prepare:async()=>{},disconnect(){},connectPhone(ctx,bus,track){tracks.push(track);}};
 const voices=new AppVoiceOutput(router),ctx=voices.open(),clip={audio:'AA=='};
 await Promise.all([voices.prepare(ctx),voices.prepare(ctx)]);
 const first=ctx.createGain(),second=ctx.createGain(),other=ctx.createGain();
 voices.connect(ctx,first,1);voices.connect(ctx,second,1);voices.connect(ctx,other,2);first.disconnect();
 assert.deepEqual(tracks,[1,2]);assert.notEqual(second.connections[0][0],other.connections[0][0]);
 assert.equal(await voices.decode(ctx,clip),await voices.decode(ctx,clip));
 assert.equal(voices.open(),ctx);assert.equal(opens,1);assert.equal(worklets,1);assert.equal(decodes,1);assert.equal(ends,0);
 voices.close();assert.equal(ends,1);assert.notEqual(voices.open(),ctx);voices.close();
});

test('this edition always uses system audio and ignores native output settings',async()=>{
 const params=[],before=globalThis.AudioContext;
 globalThis.AudioContext=class {constructor(options){params.push(options);return context(2);}};
 try{
  const settings=outputSettings({mode:'ableton',deviceId:'private-old-sink'});
  assert.equal(settings.mode,'speakers');assert.equal(settings.deviceId,'');
  const output=new InstrumentOutput({settings,devices:{enumerateDevices(){throw Error('Unexpected device enumeration');}}});
  const ctx=output.createContext();await output.prepare(ctx);
  assert.deepEqual(params,[{latencyHint:'interactive'}]);assert.equal(output.enabled,false);
  assert.equal(ctx.sinkId,'');output.disconnect(ctx);
 }finally{globalThis.AudioContext=before;}
});
