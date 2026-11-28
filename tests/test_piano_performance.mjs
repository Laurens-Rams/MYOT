import test from 'node:test';
import assert from 'node:assert/strict';
import {shapeTyping,shapeAction,singingKeys} from '../app/web/piano-performance.js';
import {LIVE_DEFAULTS} from '../app/web/whatsapp-live-settings.js';
const options={...LIVE_DEFAULTS};
test('typing uses a lighter struck pickup without changing the attack envelope',()=>{
 const raw=[60,62,64,65,62].map(note=>({note,velocity:.4,group:'typing'}));
 const request={cue:{at:2,bytes:164},phraseStart:2,seconds:1.1,context:{recent:[]}};
 const first=shapeTyping(raw,request,options);
 const repeat=shapeTyping(raw,{...request,cue:{...request.cue,at:2.4}},options);
 const sustained=shapeTyping(raw,{...request,cue:{...request.cue,at:3}},options);
 assert(Math.abs(first[0].velocity-.32)<1e-9);assert.equal(first[0].chordVoices,2);
 assert.deepEqual(repeat.map(h=>h.velocity),sustained.map(h=>h.velocity),'elapsed time cannot fade the notes in');
 assert.equal(sustained[0].chordVoices,3);
 assert([...first,...repeat].every(h=>!('touchBloom' in h)&&!('softness' in h)&&!('entry' in h)));
 assert.deepEqual(shapeTyping(raw,request,{...options,typingEntrance:1.5}),first,'retired saved ease-in has no effect');
});
test('typing touch changes time, articulation and accents without writing a melody',()=>{
 const request={cue:{at:2,bytes:164},seconds:.85,context:{recent:[]}};
 const raw=[60,62,64,65,62].map(note=>({note,velocity:.4,group:'typing'}));
 const legato=shapeTyping(raw,request,options),short=shapeTyping(raw,request,{...options,touch:'detached'}),rubato=shapeTyping(raw,request,{...options,touch:'rubato'});
 assert.deepEqual(legato.map(h=>h.note),raw.map(h=>h.note));
 assert(legato.every((h,i)=>h.duration>short[i].duration));
 assert(new Set(legato.map(h=>h.accent)).size>1);assert(new Set(legato.map(h=>h.velocity)).size>2);
 assert(legato.at(-1).at<2.85);assert(rubato[1].at>legato[1].at);
 assert.equal(legato[0].role,'arrival');assert.equal(legato.at(-1).role,'suspension');
});
test('Genie phrasing connects nearby notes and harmonic accents inside the CURRENT distance window',()=>{
 const far={allowed:[48,50,52,53,55,57,59,60],chord:[48,52,55,60],anchor:52};
 const near={allowed:far.allowed.map(n=>n+36),chord:far.chord.map(n=>n+36),anchor:88};
 const passing=singingKeys(far,52,'passing'),accent=singingKeys(far,52,'accent');
 assert(passing.every(n=>n>=48&&n<=55));assert(accent.every(n=>far.chord.includes(n)));
 assert(singingKeys(far,55,'suspension').every(n=>!far.chord.includes(n)));
 assert(singingKeys(near,48,'passing').every(n=>near.allowed.includes(n)),'an old low note cannot pull the next attack outside the near register');
});
test('Send is stronger and longer without adding extra chords or changing pitches',()=>{
 const raw=[60,64,67].map(note=>({group:'send',at:4,note,velocity:.4,duration:.4,release:1}));
 const shaped=shapeAction(raw,options);
 assert.deepEqual(shaped.map(h=>[h.at,h.note]),raw.map(h=>[h.at,h.note]));
 assert(shaped.every(h=>h.velocity>.55&&h.velocity<=.92&&h.duration>.4&&h.release>1));
 assert(shaped.at(-1).velocity>shaped[0].velocity);
});
