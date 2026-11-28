import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {FrameHealth,performanceReading} from '../app/web/circle/frame-health.js';

test('a recovered frame rate does not erase an intermittent freeze',()=>{
 const health=new FrameHealth();health.frame(5000);
 for(let i=1;i<=60;i++)health.frame(5000+i*16);
 health.work(30);health.frame(6200,75);health.work(35);health.poll(220);
 for(let i=1;i<=600;i++){health.frame(6200+i*16);health.work(2);health.poll(8);}
 assert.deepEqual(health.read(15800),{framePeakMs:'240.0',workPeakMs:'35.0',pollPeakMs:'220.0',stallCount:'1',lastStallMs:'240.0',lastStallAge:'9.6',packetBacklog:'0',lastStallWorkMs:'30.0',lastStallBacklog:'75'});
 assert.match(performanceReading({...health.read(15800),frames:'660',fps:'60'}),/Previous draw 30.0 ms.*75 packets waiting/);
 assert(Object.values(health).every(value=>value===null||typeof value==='number'),'Diagnostics retain counters, not a growing frame or phone log');
});

test('a new scene starts clean and does not report startup as a freeze',()=>{
 const health=new FrameHealth();health.frame(100000);health.frame(100017);
 health.work(NaN);health.poll(Infinity);
 assert.equal(health.read(100017).stallCount,'0');assert.equal(health.read(100017).lastStallAge,'none');
 assert.equal(health.read(100017).workPeakMs,'0.0');assert.equal(health.read(100017).pollPeakMs,'0.0');
});

test('per-frame phone motion stays fresh while unchanged design avoids repeated preparation',()=>{
 const source=fs.readFileSync(new URL('../app/web/circle/phone-renderer.js',import.meta.url),'utf8');
 const configure=source.slice(source.indexOf('function configure(view,config){'),source.indexOf('\nfunction configureLayers(){'));
 let serializations=0,preparations=0,refreshes=0;
 const scope=vm.createContext({viewObject:null,viewKey:'',visuals:null,period:null,performanceChild:{},JSON:{stringify(value){serializations++;return JSON.stringify(value);}},normalizeVisuals:value=>({...value}),configureLayers(){preparations++;},refresh(){refreshes++;}});
 vm.runInContext(configure,scope);
 const view={visuals:{sceneMode:'3d',circleSize:1},period:30000};
 for(let frame=0;frame<300;frame++)scope.configure(view,{motionTilt:frame/300,count:1});
 assert.equal(serializations,1);assert.equal(preparations,1);assert.equal(refreshes,1);
 assert.equal(scope.performanceChild.config.motionTilt,299/300);
 // The host replaces the view envelope when a control changes, even if it
 // updated a nested settings object in place.
 view.visuals.circleSize=1.5;scope.configure({...view},{count:5});
 assert.equal(scope.visuals.circleSize,1.5);assert.equal(scope.period,30000);assert.equal(preparations,1);
 scope.configure({...view},{count:2});assert.equal(preparations,1);assert.equal(scope.performanceChild.config.count,2);
 scope.configure({...view,visuals:{sceneMode:'2d'},period:60000},{count:1});
 assert.equal(scope.visuals.sceneMode,'2d');assert.equal(scope.period,60000);assert.equal(preparations,2);
});
