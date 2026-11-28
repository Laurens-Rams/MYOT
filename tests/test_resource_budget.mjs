import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {nextBackgroundLevel, CircleFramePacer} from '../app/web/circle/frame-budget.js';
import {performanceVisuals} from '../app/web/circle/performance-model.js';
import {circleResolution} from '../app/web/circle/render-resolution.js';
import {NativeCircleRenderer} from '../app/web/circle/native-renderer.js';

test('one phone reduces decorative work under load and recovers when drawing is cheap',()=>{
 let level=1;
 for(let i=0;i<20;i++)level=nextBackgroundLevel(level,{phones:1,frameMs:50,workMs:25});
 assert.equal(level,.2);
 for(let i=0;i<20;i++)level=nextBackgroundLevel(level,{phones:1,frameMs:16.7,workMs:3});
 assert.equal(level,1);
 assert.equal(nextBackgroundLevel(1,{phones:1,frameMs:33.3,workMs:4,callbackMs:33.3}),1,
  'A steady 30 Hz screen alone is not evidence of overload');
 const controller=Object.assign(Object.create(NativeCircleRenderer.prototype),{
  cards:new Map([['phone',{}]]),backgroundLevel:.3,view:{settings:{enabled:true,detail:.45},visuals:{}}});
 assert.equal(controller.config().backgroundLevel,.3);
 const visual={shapeParticleDensity:3,surfaceDust:1,connectionParticleAmount:1,particleAmount:1,
  particleBed:1,pianoStrength:1,musicalParticleSize:1};
 const high=performanceVisuals(visual,{count:1,backgroundLevel:1});
 const low=performanceVisuals(visual,{count:1,backgroundLevel:.3});
 assert(low.surfaceDust<high.surfaceDust);assert(low.connectionParticleAmount<high.connectionParticleAmount);
 for(const key of ['pianoStrength','musicalParticleSize','performanceMusicScale'])assert.equal(low[key],high[key]);
});

test('retina and large displays keep sharp and background allocations bounded',()=>{
 for(const [width,height]of [[1280,720],[1920,1080],[3840,2160],[7680,4320]])
 for(const dpr of [1,2,3])for(const phones of [1,3,5]){
  const r=circleResolution({width,height,dpr,phones});
  assert(r.width*r.height*phones<=5e6+20000);
  assert(r.screenWidth*r.screenHeight*phones<=8e6+30000);
  assert(r.screenRatio<=2);assert(r.width>0&&r.height>0);
 }
 const r=circleResolution({width:1280,height:720,dpr:1,phones:1});
 assert.equal(r.screenRatio,1);assert.equal(r.sceneRatio,1);
});

test('frame pacing keeps 60 Hz callbacks and skips surplus high-refresh work',()=>{
 for(const hz of [60,120,144]){
  const pacer=new CircleFramePacer();let drawn=0;
  for(let i=0;i<hz*10;i++)if(pacer.take(i*1000/hz))drawn++;
  assert(drawn>=590&&drawn<=610,`${hz} Hz produced ${drawn} draws in ten seconds`);
 }
});

test('Genie creates only needed histories and rejects expired work without inference',async()=>{
 const messages=[],created=[];
 const weights={fixture:true};
 class Model{
  constructor(){this.calls=0;created.push(this);}
  async initialize(value){assert.equal(value,weights);}
  overrideDeltaTime(){} resetState(){}
  nextFromKeyList(_button,keys){this.calls++;return keys[0];}
 }
 const tf={disableDeprecationWarnings(){},setPlatform(){},env:()=>({set(){}}),wasm:{setWasmPaths(){}},
  setBackend:async()=>true,ready:async()=>{},getBackend:()=> 'fixture',memory:()=>({numTensors:1}),
  io:{loadWeights:async()=>weights}};
 const scope=vm.createContext({self:{location:{href:'http://localhost/piano-genie-worker.js'}},
  importScripts(){},tf,PianoGenieModels:{PianoGenie:Model},fetch:async()=>({ok:true,json:async()=>[]}),
  URL,TextEncoder,TextDecoder,performance,console,postMessage:value=>messages.push(value)});
 vm.runInContext(fs.readFileSync(new URL('../app/web/piano-genie-worker.js',import.meta.url),'utf8'),scope);
 const send=data=>scope.self.onmessage({data});
 await Promise.all([send({type:'init',id:1}),send({type:'init',id:2})]);
 assert.equal(created.length,1);assert.equal(messages.find(m=>m.type==='ready').modelCount,1);
 const hit={type:'hit',track:1,generation:0,deadline:Date.now()+10000,keyList:[60,64],deltaTime:.1,button:1,temperature:.5};
 await send({...hit,id:3});assert.equal(created[0].calls,1);
 await send({...hit,voice:'left',id:4,deadline:0});assert.equal(created.length,1);
 await Promise.all([send({...hit,voice:'left',id:5}),send({...hit,voice:'left',id:6})]);
 assert.equal(created.length,2);assert.equal(created[1].calls,2);
 await send({type:'reset',track:1,generation:2});
 await send({...hit,id:7});assert.equal(created[0].calls,1);
 assert(messages.find(m=>m.id===7&&m.cancelled));
 await send({...hit,track:99,id:8});assert.equal(messages.at(-1).type,'error');
 assert.equal(created.length,2);
});
