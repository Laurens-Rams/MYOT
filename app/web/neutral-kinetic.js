import {NeutralKineticPublisher} from './kinetic-circle.js';
import {KineticFeed,KineticPhrase,KINETIC_DEFAULTS,kineticInputs,engineParams} from './kinetic/model.js';

// Each phone earns its own details after five uninterrupted seconds in Neutral.
// Waiting input stays ineligible, so old packet groups cannot queue up a hit.
export class NeutralDwell {
 constructor(delayMs=5000){this.delayMs=delayMs;this.rows=new Map();}
 clear(){this.rows.clear();this.last=null;}
 apply(inputs,now){
  if(this.last!=null&&(now<this.last||now-this.last>750))this.rows.clear();
  this.last=now;
  for(const track of this.rows.keys())if(!inputs.some(i=>i.track===track&&i.ready))this.rows.delete(track);
  return inputs.map(input=>{
   if(!input.ready)return input;
   let row=this.rows.get(input.track);
   if(row?.identity!==input.identity){row={identity:input.identity,since:now};this.rows.set(input.track,row);}
   return {...input,ready:now-row.since>=this.delayMs};
  });
 }
}

// A second source inside Neutral, sharing its mute/fade/output. This never
// triggers Radio Acid or subscribes to Kinetic's independent audition buttons.
export class NeutralKinetic {
 constructor(ctx,outputs,{api,now=()=>performance.now(),createNode=context=>new AudioWorkletNode(context,'airfield-kinetic',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]})}){
  Object.assign(this,{ctx,outputs,api,now,createNode});this.circle=new NeutralKineticPublisher();this.feed=new KineticFeed();this.voices=[];this.epoch=0;this.lastPoll=-Infinity;this.dwell=new NeutralDwell();
 }
 async start(){
  const epoch=++this.epoch;await this.ctx.audioWorklet.addModule(new URL('./kinetic/processor.js',import.meta.url));if(epoch!==this.epoch)return;
  this.voices=this.outputs.map((output,i)=>{const node=this.createNode(this.ctx);node.connect(output.bursts);return {track:i+1,node,phrase:new KineticPhrase(),active:false,identity:null};});
 }
 inputs(){return this.dwell.apply(this.allowed?kineticInputs(this.state,this.now(),this.receivedAt,'neutral'):[],this.now());}
 update(state,receivedAt,settings){
  this.state=state;this.receivedAt=receivedAt;this.allowed=settings.mode!=='tone'&&settings.kinetic&&settings.kineticLevel>0&&state?.graph?.graph?.studio?.interaction_mode==='distance-led';
  this.params={...KINETIC_DEFAULTS,...state?.graph?.graph?.nodes?.find(n=>n.id==='kinetic')?.params};
  const inputs=this.inputs();this.feed.sync(inputs);
  this.voices.forEach((v,i)=>{const input=inputs.find(x=>x.track===i+1&&x.ready);
   if(!input||v.identity!==input.identity)this.silence(v);
   if(input){v.identity=input.identity;v.node.port.postMessage({type:'params',value:engineParams(this.params,input.distance??.5)});}
  });
  if(inputs.some(i=>i.ready)&&!this.busy&&this.now()-this.lastPoll>=25)void this.poll();
 }
 silence(v){if(!v.active)return;this.circle.post({type:'clear',instrument:'neutral',track:v.track,at:Date.now()});v.node.port.postMessage({type:'stop'});v.phrase=new KineticPhrase();v.active=false;}
 async poll(){
  const epoch=this.epoch,requested=this.now();this.busy=true;this.lastPoll=requested;
  try{
   const data=await this.api.request('/api/bursts?after='+this.feed.cursor,undefined,{timeoutMs:1200});if(epoch!==this.epoch)return;
   const resets=this.feed.stats.resets,bursts=this.feed.accept(data,this.inputs(),this.params,this.now(),{late:this.now()-requested>200});
   if(resets!==this.feed.stats.resets)this.voices.forEach(v=>this.silence(v));
   for(const burst of bursts){const v=this.voices[burst.track-1];if(!v)continue;
    const at=this.ctx.currentTime+.004,plan=v.phrase.plan(burst,this.params,at);v.active=true;
    v.node.port.postMessage({type:'params',value:plan.params,frame:Math.round(at*this.ctx.sampleRate)});
    for(const {time,...command} of [...plan.commands,...plan.events])v.node.port.postMessage({...command,frame:Math.round((at+time)*this.ctx.sampleRate)});
    this.circle.burst(this.state,burst,plan,this.now(),this.receivedAt);
   }
  }catch{if(epoch===this.epoch){this.feed.clear();this.voices.forEach(v=>this.silence(v));}}
  finally{if(epoch===this.epoch)this.busy=false;}
 }
 stop(){this.circle.clear('neutral');this.circle.close();++this.epoch;this.allowed=false;this.dwell.clear();this.feed.clear();this.voices.forEach(v=>{this.silence(v);v.node.disconnect();});this.voices=[];}
}
