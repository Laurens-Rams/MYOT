// Keep continuous instruments fed when the silent tracking lab is foreground.
// A shared worker wakes JS; individual audio-thread expiry guards remain intact.
const listeners=new Set();let worker=null,timer=null;
export function audioPulse(callback){
 listeners.add(callback);
 if(!worker&&!timer){
  const tick=()=>{for(const listener of listeners)listener();};
  if(typeof Worker!=='undefined'){worker=new Worker(new URL('./piano-ticker.js',import.meta.url));worker.onmessage=tick;worker.postMessage('start');}
  else timer=setInterval(tick,25);
 }
 return ()=>{listeners.delete(callback);if(!listeners.size){worker?.terminate();worker=null;clearInterval(timer);timer=null;}};
}
