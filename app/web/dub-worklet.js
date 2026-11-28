import {SynthFieldEngine} from './synth-field-engine.js';
import {StructuredSynth} from './structured-synth.js';
import {DubEngine} from './dub-engine.js';
import {BowedReedEngine} from './bowed-reed-engine.js';
import {BowedEngine} from './bowed-engine.js';
import {ReedEngine} from './reed-engine.js';
class DubProcessor extends AudioWorkletProcessor {
 constructor(options){super();this.engine=new DubEngine(sampleRate);this.structured=new StructuredSynth(sampleRate);this.field=new SynthFieldEngine(sampleRate);this.reed=new ReedEngine(sampleRate);this.bows=new BowedEngine(sampleRate);this.bowedReeds=new BowedReedEngine(sampleRate);this.active=this.engine;this.count=0;this.engine.set(options?.processorOptions?.initial||{});this.port.onmessage=({data})=>{
   if(data.idle!==undefined){this.idle=!!data.idle;if(this.idle){this.active.reset();this.count=0;}return;}
   if(this.idle&&!data.bowSamples)return;

   // Ephemeral action messages belong to the already selected field. They
   // must never select the default Dub engine or reset a continuous bed.
   // Ignore late queued actions after a different instrument has taken over.
   if(data.activityHit||data.activityRelease||data.harmonicShake){if(this.active===this.field)this.field.set(data);return;}
   if(data.bowSamples){this.bows.load(data.bowSamples);this.bowedReeds.load(data.bowSamples);return;}const next=data.voice==='bows'?(data.distance_voice==='reeds'?this.bowedReeds:this.bows):data.voice==='reeds'?this.reed:data.voice==='synth'&&data.voice_mode!=='earlier'?this.field:data.voice==='synth'||data.voice==='chords'?this.structured:this.engine;if(next!==this.active){this.active.reset();next.reset();this.active=next;}this.active.set(data);};}
 process(inputs,outputs){const [left,right]=outputs[0];if(this.idle){left.fill(0);right?.fill(0);return true;}this.active.process(left,right);if(++this.count%20===0){let peak=0,sum=0;for(const v of left){peak=Math.max(peak,Math.abs(v));sum+=v*v;}this.port.postMessage({voice:(this.active===this.bows||this.active===this.bowedReeds)?'bows':this.active===this.reed?'reeds':this.active===this.field?'synth':this.active===this.structured?this.structured.params.voice:'dub',peak,level:Math.sqrt(sum/left.length),hits:this.active.hitCount,...(this.active===this.field?{articulations:this.field.articulationCount,episodes:this.field.onsetCount,burstBuild:this.field.buildProgress,brightness:this.field.currentBrightness}:{})});}return true;}
}
registerProcessor('dub-memory',DubProcessor);
