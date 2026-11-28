import test from 'node:test';
import assert from 'node:assert/strict';
import {PatchRecognition} from '../app/web/circle/recognition.js';

const row=(t,id,dir='up',flow='a')=>[t,id,flow,dir,'tcp',100,50,null,[],[],[],'',0,'0','0','packet',0];
function reader(){
  const r=new PatchRecognition();
  r.stream='s';r.since=0;r.data={bins:[],named_connections:[]};
  r.reader.end=1500;r.reader.names.set(2,{label:'Instagram'});
  return r;
}
test('sparse named exchanges still require an unambiguous rounded timestamp on both sides',()=>{
  const r=reader(),events=[row(499,10),row(500,11,'down'),row(510,12)];
  assert.equal(r.apply(events,0,'s'),events);
  r.data.named_connections=[{packet:2,up_ms:499.0003,down_ms:500.00049}];
  const first=r.apply(events,0,'s');
  assert(r.revised);assert.deepEqual(first.map(p=>p[18].service),['instagram','instagram','instagram']);
  assert.equal(r.apply(events,0,'s')[1],first[1]);assert(!r.revised);
  const ambiguous=[events[0],row(499.0001,15),...events.slice(1)];
  assert.equal(r.apply(ambiguous,0,'s'),ambiguous);assert(r.revised);
  assert.equal(r.apply(ambiguous,0,'s'),ambiguous);assert(!r.revised);
});
test('bin boundaries and direction totals exclude contested or incomplete evidence',()=>{
  const r=reader(),events=[row(499.999,10),row(500,11),row(600,12,'down'),row(750,13)];
  const bin={t:750,state:'active',up:50,down:50,raw_payload:100,rejected:0,retransmitted:0,bytes:{whatsapp:[50,50]}};
  r.data.bins=[bin];
  assert.deepEqual(r.apply(events,500,'s').map(p=>p[18]?.service),[undefined,'whatsapp','whatsapp',undefined]);
  assert.equal(r.apply(events,501,'s'),events);assert(r.revised);
  bin.bytes={whatsapp:[25,50],instagram:[25,0]};
  assert.deepEqual(r.apply(events,500,'s').map(p=>p[18]?.service),[undefined,undefined,'whatsapp',undefined]);
  bin.raw_payload=200;assert.equal(r.apply(events,500,'s'),events);
});
