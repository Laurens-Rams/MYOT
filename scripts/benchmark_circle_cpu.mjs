// Silent synthetic replay of the CPU work that prepares a Circle reveal.
// Usage (Node 24): node scripts/benchmark_circle_cpu.mjs [project] [bursts] [samples]
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {registerHooks} from 'node:module';

const web=path.resolve(process.argv[2]||'.','app/web');
const initialBursts=Number(process.argv[3]||960),samples=Number(process.argv[4]||48);
if(!Number.isSafeInteger(initialBursts)||!Number.isSafeInteger(samples)||samples<3||
 initialBursts<2||initialBursts+4*(samples+3)>54000)throw Error('Choose positive counts that fit in one 60-second turn.');
const spacing=Math.min(29,Math.floor(54000/(initialBursts+4*(samples+3))));
const url=name=>pathToFileURL(path.join(web,name)).href;
registerHooks({resolve(specifier,context,next){return next(specifier.startsWith('/circle/')?url(specifier):specifier,context);}});
const [THREE,{renderDial},{BurstWindow},{TurnLayout},{SceneCapture},{CircleScene},{SurfaceArrivals},{PartsCloud},{PacketHistory}]=
 await Promise.all(['vendor/three/three.module.min.js','dial.js','bursts.js','turn-layout.js','scene-capture.js','circle-scene.js',
  'scene-arrivals.js','scene-particles.js','packet-history.js'].map(name=>import(url('circle/'+name))));

function canvasForVectors(){
 const noop=()=>{},stack=[];
 let dash=[];
 const fields={globalAlpha:1,lineWidth:1,lineCap:'butt',lineJoin:'miter',fillStyle:'#000',strokeStyle:'#000',
  font:'12px sans-serif',textAlign:'start',textBaseline:'alphabetic',lineDashOffset:0};
 const ctx=new Proxy({...fields,
  save(){stack.push([Object.fromEntries(Object.keys(fields).map(key=>[key,this[key]])),dash]);},
  restore(){const state=stack.pop();if(state){Object.assign(this,state[0]);dash=state[1];}},
  getLineDash:()=>dash,setLineDash:value=>{dash=value.slice();},createLinearGradient:()=>({addColorStop:noop}),
  measureText:text=>({width:text.length*6,actualBoundingBoxLeft:0,actualBoundingBoxRight:text.length*6,actualBoundingBoxAscent:9,actualBoundingBoxDescent:3})
 },{get:(target,key)=>key in target?target[key]:noop});
 return {width:1,height:1,getContext:()=>ctx};
}
const apps=['instagram','whatsapp','google_maps','spotify'];
function packet(index,phone){
 const pair=Math.floor(index/2),bytes=240+(pair*97+phone*127+index%2*2677)%9500;
 return [400+index*spacing,index+1,'flow'+pair,index%2?'down':'up','tcp',bytes+66,bytes,null,['ACK'],[],[],'',0,'0','0','packet',0,
  {service:apps[pair%apps.length],name:'fixture.invalid'}];
}
function phoneScene(phone){
 const capture=new SceneCapture();capture.raster=false;
 const scene=Object.assign(Object.create(CircleScene.prototype),{geometryCache:new Map(),traffic:{geometry:new THREE.BufferGeometry()},
  arrivals:new SurfaceArrivals(),response:{reset(){}},clock:1,sharpLabels:{},morph:Array(10).fill(0)});
 return {scene,capture,canvas:canvasForVectors(),layout:new TurnLayout(),window:new BurstWindow(),grains:new PartsCloud(32000),
  packets:Array.from({length:initialBursts},(_,i)=>packet(i,phone))};
}
function percentile(values,share){
 const sorted=values.slice().sort((a,b)=>a-b);
 return Number(sorted[Math.ceil(sorted.length*share)-1].toFixed(3));
}
const emit=result=>console.log(JSON.stringify(result));

for(const phones of [1,3]){
 const cards=Array.from({length:phones},(_,i)=>phoneScene(i));
 for(const mode of ['unchanged','growing']){
  const durations=[],captureTimes=[],meshTimes=[],grainTimes=[];let last;
  for(let i=0;i<samples+3;i++){
   // The live scheduler gives the heavy reveal slot to one phone per callback.
   const index=i%phones,{scene,capture,canvas,layout,window,grains,packets}=cards[index];
   if(mode==='growing')for(let n=0;n<4;n++)packets.push(packet(packets.length,index));
   const groups=window.update(packets),geometry=scene.traffic.geometry,version=geometry.getAttribute('position')?.version;
   const start=performance.now();
   const drawing=renderDial(canvas,{events:packets,annotations:[],time:packets.at(-1)[0]+5,period:60000,metric:'5',markSize:'auto',
    automatic:true,limit:12000,liveTrafficBudget:true,rim:false,captureOnly:true,trafficRange:{inner:112,outer:425},actions:[],cueGroups:[],
    appStarts:[],showOtherContacts:false,face:'sans-serif',performance:{count:phones,ensemble:phones,detail:.45,backgroundLevel:1,packetIds:[]},
    bursts:groups,layout,scene:capture});
   const drawn=performance.now();scene.update(capture,drawing.points,'fixture',phones>1?.7:1,phones);
   const built=performance.now(),resampled=!!scene.particleDirty;
   if(resampled){grains.surface(scene.trafficBuilder,1.4,scene.arrivals);scene.particleDirty=false;}
   const end=performance.now();
   if(i>=3){durations.push(end-start);captureTimes.push(drawn-start);meshTimes.push(built-drawn);grainTimes.push(end-built);}
   last={bursts:groups.bursts.length,links:groups.links.length,vertices:geometry.drawRange.count,grains:grains.count,
    meshMarkedForUpload:geometry.getAttribute('position').version!==version,grainsResampled:resampled};
  }
  emit({case:'reveal',phones,mode,samples,medianMs:percentile(durations,.5),p95Ms:percentile(durations,.95),
   captureMs:percentile(captureTimes,.5),meshMs:percentile(meshTimes,.5),grainsMs:percentile(grainTimes,.5),...last});
 }
}

for(const phraseCount of [1,5]){
 const phrases=Array.from({length:phraseCount},(_,i)=>({id:i,instrument:'piano',kind:'typing',strength:.72,at:100,end:3600,
  anchor:{angle:.2*i,x:240+i*56,y:350+i*14,exact:true},notes:Array.from({length:8},(_,j)=>({at:400+j*16,order:j,
   duration:.5,release:.7,velocity:.64,cutoff:3000,notes:[60,64,67]}))}));
 const scene=Object.assign(Object.create(CircleScene.prototype),{rings:{geometry:new THREE.BufferGeometry()},project:(x,y)=>({x,y})});
 const cloud=new PartsCloud(4000),times=[];
 for(let i=0;i<32;i++){
  const start=performance.now();scene.noteRings(phrases,1020+i*5,1,false);
  if(scene.ringBuilder)cloud.surface(scene.ringBuilder,1);
  if(i>=6)times.push(performance.now()-start);
 }
 emit({case:'pianoRings',phraseCount,medianMs:percentile(times,.5),vertices:scene.rings.geometry.drawRange.count,grains:cloud.count});
}

const history=new PacketHistory(),updates=Array.from({length:80000},(_,i)=>{
 const row=[1001+i*.1,i+1,'fixture','up','tcp',555,489,null,[],[],[],'',0,'0','0','packet',0];return [i+1,row];
});
updates.at(-1)[1][0]=updates.at(-4)[1][0]-1;
const page={state:'observing',epoch:'fixture',now_ms:10000,cursor:updates.length,latest_cursor:updates.length,updates};
history.update(page);history.orderedRows();
const intake=[];
for(let i=0;i<300;i++){const start=performance.now();history.update({...page,updates:[],now_ms:10000+i});intake.push(performance.now()-start);}
emit({case:'latePacketIdlePoll',retained:history.events.size,medianMs:percentile(intake,.5),p95Ms:percentile(intake,.95)});
