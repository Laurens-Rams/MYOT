// CC0 recordings and preparation details live alongside the sample manifest.
const banks=new WeakMap();
export function loadBowedSamples(context){
 if(!banks.has(context))banks.set(context,(async()=>{
  const base=new URL('./assets/bowed-strings/',import.meta.url);
  const response=await fetch(new URL('manifest.json',base));
  if(!response.ok)throw Error('Bowed strings sample list could not load.');
  const manifest=await response.json();
  return Promise.all(manifest.samples.map(async sample=>{
   const response=await fetch(new URL(sample.file,base));
   if(!response.ok)throw Error('A bowed string recording could not load.');
   const buffer=await context.decodeAudioData(await response.arrayBuffer());
   return {...sample,rate:buffer.sampleRate,left:buffer.getChannelData(0),right:buffer.getChannelData(Math.min(1,buffer.numberOfChannels-1))};
  }));
 })().catch(error=>{banks.delete(context);throw error;}));
 return banks.get(context);
}
