/* Isolated, local ImprovRNN inference. No live packet data is sent anywhere. */
var regeneratorRuntime;
importScripts('./vendor/piano-genie/tf-4.22.0.min.js','./vendor/piano-genie/tf-backend-wasm-4.22.0.min.js','./vendor/piano-genie/music-rnn/music_rnn-1.23.1.js');
let model,ready;
async function initialize(){
 if(ready)return ready;
 ready=(async()=>{
  tf.setPlatform('airfield-improv',{fetch:(u,o)=>fetch(u,o),now:()=>performance.now(),encode:s=>new TextEncoder().encode(s),decode:(b,e)=>new TextDecoder(e||'utf-8').decode(b),isTypedArray:v=>ArrayBuffer.isView(v)&&!(v instanceof DataView)});
  tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT',false);
  tf.wasm.setWasmPaths(new URL('./vendor/piano-genie/',self.location.href).href);
  if(!await tf.setBackend('wasm'))await tf.setBackend('cpu');await tf.ready();
  model=new music_rnn.MusicRNN(new URL('./vendor/piano-genie/music-rnn/checkpoint/',self.location.href).href.replace(/\/$/,''));
  await model.initialize();
 })();return ready;
}
let queue=Promise.resolve();
self.onmessage=({data})=>{queue=queue.then(async()=>{
 try{
  if(data.deadline&&Date.now()>data.deadline){postMessage({id:data.id,cancelled:true});return;}
  await initialize();
  if(data.type==='init'){postMessage({id:data.id,type:'ready',backend:tf.getBackend()});return;}
  const fold=n=>{const shift=12*Math.round((60-data.anchor)/12);n+=shift;while(n<48)n+=12;while(n>83)n-=12;return n;};
  const primer=data.primer.map(fold),notes=data.startAnchor===false?[]:[data.anchor],choices=[],start=performance.now();
  for(let i=notes.length;i<data.count;i++){
   if(data.deadline&&Date.now()>data.deadline){postMessage({id:data.id,cancelled:true});return;}
   const sequence={notes:primer.map((pitch,j)=>({pitch,quantizedStartStep:j*2,quantizedEndStep:j*2+1})),quantizationInfo:{stepsPerQuarter:4},totalQuantizedSteps:primer.length*2};
   // Ask for one distribution, mask it, then feed the chosen note back as
   // the next primer. The model never continues from a rejected output.
   const answer=await model.continueSequenceAndReturnProbabilities(sequence,1,data.temperature,[data.chord]),prob=answer.probs[0];
   await answer.sequence;
   const history=[...data.primer,...notes];
   let allowed=data.allowed.filter(n=>!(history.length>=2&&history.at(-1)===history.at(-2)&&n===history.at(-1)));
   const colour=allowed.filter(n=>!data.chordNotes.includes(n));
   if(i===data.count-1&&data.tension>=.3&&colour.length)allowed=colour;
   if(!allowed.length)throw Error('No permitted phrase notes');
   // MelodyConverter: 0 = hold, 1 = note-off, 2…37 = MIDI 48…83.
   const weights=allowed.map(n=>Math.max(0,prob[fold(n)-48+2]||0)),sum=weights.reduce((a,b)=>a+b,0);
   if(!(sum>0))throw Error('ImprovRNN assigned no probability to the distance palette');
   let selected=weights.indexOf(Math.max(...weights));
   if(data.temperature>0){let draw=Math.random()*sum;selected=weights.length-1;for(let j=0;j<weights.length;j++){draw-=weights[j];if(draw<=0){selected=j;break;}}}
   const note=allowed[selected];notes.push(note);primer.push(fold(note));choices.push({note,allowed,probability:weights[selected]/sum});
  }
  postMessage({id:data.id,type:'phrase',notes,choices,inferenceMs:performance.now()-start,tensors:tf.memory().numTensors});
 }catch(e){postMessage({id:data.id,type:'error',message:e.message});}
 });};
