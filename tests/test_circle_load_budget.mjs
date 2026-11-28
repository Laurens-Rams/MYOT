import {CIRCLE_HISTORY_MS} from '../app/web/circle/circle-time.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {liveTrafficMarks} from '../app/web/circle/traffic-budget.js';
import {IndicatorClock} from '../app/web/circle/indicator.js';
import {PacketHistory} from '../app/web/circle/packet-history.js';
import {NativeCircleRenderer} from '../app/web/circle/native-renderer.js';
import {performanceDetail} from '../app/web/circle/performance-model.js';

test('crowded displays keep genuine sources, both ends of a connection and the whole turn',()=>{
 const bursts=Array.from({length:1600},(_,i)=>({id:i,start:30*i,direction:i%2?'down':'up',payload:300+i%61,packets:[[i*30,i]],service:i%4<2?'spotify':'instagram'}));
 const links=bursts.filter((_,i)=>i%2===0).map((from,i)=>({from,to:bursts[i*2+1],entry:bursts[i*2+1].packets[0]}));
 const cue=links[111],note=bursts[1000],selected=bursts[500],emphasis=new Map([[cue,{action:{key:'typing'}}]]);
 for(const phones of [1,2,3]){
  const opts={phones,period:60000,selected:selected.packets[0],emphasis,detail:{important:b=>b===note,link:()=>1,burst:()=>1}};
  const kept=liveTrafficMarks(bursts,links,opts),shown=new Set(kept.bursts);
  assert(kept.links.length<=Math.ceil(80/Math.sqrt(phones)));assert(kept.bursts.length<=Math.ceil(224/Math.sqrt(phones)));
  for(const b of [note,selected,bursts[0],bursts.at(-1)])assert(shown.has(b));
  assert(kept.links.includes(cue));assert(kept.links.includes(links[500]));assert(kept.links.includes(links.at(-1)));
  for(const l of kept.links){assert(links.includes(l));assert(shown.has(l.from)&&shown.has(l.to));}
  assert(kept.bursts.every((b,i,a)=>i===0||a[i-1].start<b.start));
  assert.deepEqual(liveTrafficMarks(bursts,links,opts),kept);
  const small=bursts.slice(0,8),few=links.slice(0,4),quiet=liveTrafficMarks(small,few,opts);
  assert.equal(quiet.bursts,small);assert.equal(quiet.links,few);
 }
 assert.equal(bursts.length,1600);assert.equal(links.length,800);
});

test('a cue packet without an exchange keeps its own burst in a crowded ensemble',()=>{
 const bursts=Array.from({length:400},(_,i)=>({id:i,start:i,direction:'up',service:'whatsapp',payload:i+10,packets:[[i,i]]}));
 const source=bursts[1].packets[0],groups={bursts,links:[],owners:new Map([[source,bursts[1]]]),packetIds:new Map()};
 const detail=performanceDetail(groups,new Map(),{count:3,ensemble:3,detail:.45},{sourcePackets:[source]});
 assert(detail.important(bursts[1]));assert(detail.burst(bursts[1])>.5);
 assert(liveTrafficMarks(bursts,[],{phones:3,period:60000,detail,emphasis:new Map()}).bursts.includes(bursts[1]));
});

test('paged progress moves the hand to confirmed data and healthy prediction resumes',()=>{
 const h=new IndicatorClock();h.observe(1000,0,false);h.observe(5000,15,false);
 assert(h.read(16)>=4936);assert(h.read(200)<=5000);assert.equal(h.read(1000),5000);
 h.observe(26000,1100);assert(h.read(1110)>=25936);assert(h.read(1400)>26000);
});

test('one late timestamp does not rescan the full retention window on empty polls',()=>{
 const h=new PacketHistory(),row=(id,t)=>[t,id,'flow','up','tcp',10,1,null,[],[],[],'',0,'','0','packet',0];
 const rows=Array.from({length:18000},(_,i)=>[i+1,row(i+1,1000+i)]);
 rows.push([18001,row(18001,999)]);
 const page={state:'observing',epoch:'fixture',now_ms:20000,cursor:18001,latest_cursor:18001,updates:rows};
 h.update(page);const ordered=h.orderedRows();let visits=0;
 const iter=h.events[Symbol.iterator].bind(h.events);h.events[Symbol.iterator]=function*(){for(const entry of iter()){visits++;yield entry;}};
 h.update({...page,updates:[]});assert(visits<=2);assert.equal(h.orderedRows(),ordered);
 h.update({...page,updates:[],now_ms:CIRCLE_HISTORY_MS+1000});assert(!h.events.has(18001));assert.equal(h.events.size,18000);
 assert.equal(h.orderedRows()[0][0],1000);
});

test('a backlogged phone wakes the next poll while another phone is still reading',async()=>{
 const n=Object.create(NativeCircleRenderer.prototype);let finishSlow,called=0,scheduled=false;
 const phones=['a','b'].map(id=>({id,epoch:id,associated:true})),cards=new Map(phones.map(p=>[p.id,{id:p.id,nameNode:{},root:{dataset:{}},
  renderer:{cursor:0,update(_sample,page){this.cursor=page.cursor;},health:{}}}]));
 const complete=id=>({state:'observing',epoch:id,updates:[],cursor:1,latest_cursor:id==='a'?99:1});
 Object.assign(n,{cards,view:{visuals:{}},stage:{dataset:{}},readFeed:async()=>({state:'connected',phones}),reconcile(){},joinQR:{sync(){}},
  readPackets:async id=>{called++;return id==='a'?complete(id):new Promise(resolve=>{finishSlow=resolve;});},
  exchanges:{update(){}},notifyGuide(){},onStatus(){},health:{poll(){scheduled=true;}}});
 const run=n.poll();
 try{
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(called,2);assert(scheduled);assert.equal(cards.get('a').backlog,98);assert(cards.get('b').reading);
 }finally{
  n.disposed=true;clearTimeout(n.timer);finishSlow(complete('b'));await run;
 }
});

test('one phone update error leaves a healthy phone connected and retries the failed card',async()=>{
 const controller=Object.create(NativeCircleRenderer.prototype);let fail=true,healthyUpdates=0;
 const phones=['fault','healthy'].map(id=>({id,epoch:id,associated:true}));
 const cards=new Map(phones.map(p=>[p.id,{id:p.id,nameNode:{},root:{dataset:{}},renderer:{cursor:0,health:{},
  update(){if(p.id==='fault'&&fail)throw Error('synthetic update failure');if(p.id==='healthy')healthyUpdates++;}}}]));
 Object.assign(controller,{cards,errors:3,view:{visuals:{}},stage:{dataset:{}},readFeed:async()=>({state:'connected',phones}),
  reconcile(){},joinQR:{sync(){}},readPackets:async id=>({state:'observing',epoch:id,updates:[],cursor:0,latest_cursor:0}),
  exchanges:{update(){}},notifyGuide(){},onStatus(){},health:{poll(){}}});
 await controller.poll();clearTimeout(controller.timer);
 assert(cards.get('fault').feedFailed);assert.equal(healthyUpdates,1);assert.equal(controller.feedUnavailable,false);
 fail=false;await controller.poll();clearTimeout(controller.timer);
 assert.equal(cards.get('fault').feedFailed,false);assert.equal(healthyUpdates,2);
});
