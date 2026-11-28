/* Independent drum Genie worker. Never touches the Piano/Synth histories. */
var regeneratorRuntime;
importScripts('./vendor/piano-genie/tf-4.22.0.min.js','./vendor/piano-genie/model.worker.js');
let loading,weights,generate;const models=new Map();
async function ready(){
 return loading??=(async()=>{
  tf.setPlatform('drum-current',{fetch:(...a)=>fetch(...a),now:()=>performance.now(),encode:t=>new TextEncoder().encode(t),decode:(b,e)=>new TextDecoder(e||'utf8').decode(b),isTypedArray:x=>ArrayBuffer.isView(x)&&!(x instanceof DataView)});
  await tf.setBackend('cpu');await tf.ready();
  const root=new URL('./vendor/piano-genie/checkpoint/',self.location.href).href;
  const r=await fetch(root+'weights_manifest.json');if(!r.ok)throw Error('Drum Genie weights unavailable');
  weights=await tf.io.loadWeights(await r.json(),root);
  generate=(await import('./maps-current-notes.js')).generateCurrentPhrase;
 })();
}
let queue=Promise.resolve();
self.onmessage=({data})=>{queue=queue.then(async()=>{
 try{
  await ready();if(Date.now()>data.deadline)return postMessage({id:data.id,cancelled:true});
  if(!models.has(data.key)){
   // At most five active phone histories. Evicted states share immutable weights.
   if(models.size>=5){const key=models.keys().next().value;const m=models.get(key);tf.dispose(m.lastState);m.decForgetBias?.dispose();models.delete(key);}
   const m=new PianoGenieModels.PianoGenie();await m.initialize(weights);models.set(data.key,m);
  }
  const phrase=generate(models.get(data.key),data.previous,data.gesture,data.bpm,data.seed);
  postMessage({id:data.id,phrase,backend:tf.getBackend()});
 }catch(e){postMessage({id:data.id,error:String(e.message||e)});}
});};
