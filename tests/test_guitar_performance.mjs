import test from 'node:test';
import assert from 'node:assert/strict';
import {GUITAR_DEFAULTS,planScroll} from '../app/web/guitar-model.js';
import {GuitarPerformance,performanceStep,performancePalette,directPerformancePlan} from '../app/web/guitar-performance.js';
const p={...GUITAR_DEFAULTS,performance_mode:'layered'},music={root:0,scale:'minor_pentatonic',bpm:120};
function run(mode='layered',extra={}){const g=new GuitarPerformance(),out=[],q={...p,...extra,performance_mode:mode};for(let i=0;i<2000;i++){const t=i*.01;if(i%32===0&&t<15)g.strike(.8,t,q);out.push(...g.advance(t,q,music,.5));}return out;}
test('independent parts enter at editable thresholds',()=>{for(const [seconds,roles] of [[0,[]],[3,['rhythm']],[5,['rhythm','lead']],[8,['rhythm','lead','answer']]]){const actual=new Set(Array.from({length:32},(_,s)=>performanceStep(s,seconds,.8,p,music)).flat().map(h=>h.role));assert.deepEqual([...actual].sort(),roles.sort());}});
test('modes compose distinct arrangements with expression',()=>{const solo=run('solo'),heavy=run('heavy'),layered=run();assert.notDeepEqual(solo,heavy);assert.notDeepEqual(heavy,layered);assert.ok(solo.some(h=>h.bend>0));assert.ok(solo.some(h=>h.vibrato>0));assert.ok(layered.some(h=>h.role==='answer'));assert.ok(heavy.filter(h=>h.role==='rhythm').length>solo.filter(h=>h.role==='rhythm').length);});
test('low readings and brief gaps retain earned buildup',()=>{const g=new GuitarPerformance();for(let t=0;t<=5;t+=.25)g.strike(.8,t,p);const seconds=g.seconds;assert.equal(g.strike(.01,5.2,p),false);assert.equal(g.state(5.8,p).seconds,seconds);g.strike(.7,5.9,p);assert.ok(g.seconds>seconds);assert.equal(g.state(10,p).seconds,0);assert.equal(g.advance(10,p,music,.5).length,0);});
test('quiet cancels new notes; late callbacks cannot catch up bars',()=>{const g=new GuitarPerformance();g.strike(1,0,p);assert.equal(g.advance(2,p,music,.5).length,0);for(let t=3;t<10;t+=.25)g.strike(1,t,p);g.advance(9.8,p,music,.5);g.strike(1,10.1,p);assert.ok(g.advance(10.1,p,music,.5).every(h=>h.at>=10.1&&h.at<10.21));assert.ok(run().every(h=>h.at<=14.72+p.gap_s+.08));});
test('layer switches remove each part independently',()=>{for(const [key,role]of [['rhythm_enabled','rhythm'],['lead_enabled','lead'],['answer_enabled','answer']])assert.ok(run('layered',{[key]:false}).every(h=>h.role!==role));assert.equal(run('off').length,0);});
test('distance reaches bass and high strings; notes stay bounded',()=>{const q={...p,wide_distance:true};assert.ok(performancePalette(q,music,0,null).low<=28);assert.ok(performancePalette(q,music,1,null).strings.at(-1)>=94);for(const h of [...run('layered',{wide_distance:true,lead_range:36}),...run('heavy')])assert.ok(Number.isInteger(h.note)&&h.note>=12&&h.note<=108);});
test('sustain, bend and density have substantial range',()=>{const a=performanceStep(12,10,1,{...p,lead_sustain:.1,lead_bend:0},music),b=performanceStep(12,10,1,{...p,lead_sustain:8,lead_bend:12},music);assert.ok(b.find(h=>h.role==='lead').duration>10*a.find(h=>h.role==='lead').duration);assert.equal(b.find(h=>h.role==='lead').bend,12);assert.ok(run('heavy',{phrase_density:1}).length>run('heavy',{phrase_density:0}).length);});
test('Off preserves direct playing exactly',()=>{const q={...p,performance_mode:'off'},e={strength:.7,build:.5};assert.deepEqual(directPerformancePlan(.7,4,q,music,.5,e),planScroll(.7,4,q,music,.5,e));});

import {performanceRoleMix,performanceEntry} from '../app/web/guitar-performance.js';
test('layer level changes output mix without changing amp excitation',()=>{
 const a=performanceStep(12,10,1,{...p,lead_level:.5},music).find(h=>h.role==='lead');
 const b=performanceStep(12,10,1,{...p,lead_level:1},music).find(h=>h.role==='lead');
 assert.equal(a.gain,b.gain);assert.equal(performanceRoleMix('lead',{...p,lead_level:1}),2*performanceRoleMix('lead',{...p,lead_level:.5}));
 assert.equal(performanceRoleMix('lead',{...p,lead_enabled:false}),0);
});
test('each layer fades in independently after entry and holds its earned level',()=>{
 assert.equal(performanceEntry('lead',p.lead_after,p),0);
 assert.ok(Math.abs(performanceEntry('lead',p.lead_after+.7,p)-.5)<1e-12);
 assert.equal(performanceEntry('lead',p.lead_after+1.4,p),1);
 assert.equal(performanceEntry('answer',p.lead_after+1.4,p),0);
});
