let worker,serial=0,idle;const jobs=new Map();
export function stopCurrentGenie(){clearTimeout(idle);worker?.terminate();worker=null;for(const j of jobs.values()){clearTimeout(j.timer);j.resolve(null);}jobs.clear();}
export function requestCurrentPhrase(key,previous,gesture,bpm){
 if(typeof Worker==='undefined')return Promise.resolve(null);
 clearTimeout(idle);
 if(!worker){
  worker=new Worker(new URL('./maps-current-worker.js',import.meta.url));
  worker.onmessage=({data})=>{const j=jobs.get(data.id);if(!j)return;clearTimeout(j.timer);jobs.delete(data.id);j.resolve(data.phrase||null);if(!jobs.size)idle=setTimeout(stopCurrentGenie,20000);};
  worker.onerror=()=>stopCurrentGenie();
 }
 return new Promise(resolve=>{
  const id=++serial,timer=setTimeout(()=>{jobs.delete(id);resolve(null);if(!jobs.size)stopCurrentGenie();},6000);
  jobs.set(id,{resolve,timer});worker.postMessage({id,key,previous,gesture,bpm,seed:id*119+407,deadline:Date.now()+5500});
 });
}
