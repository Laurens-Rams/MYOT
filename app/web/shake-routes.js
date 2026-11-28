const modules=new WeakMap();
export class ShakeRoutes{
 constructor(){this.routes=[];this.snapshot=[];}
 connect(ctx,source,phone){if(!ctx.audioWorklet||typeof AudioWorkletNode==='undefined')return source;
 const bus=ctx.createGain();source.connect(bus);const r={ctx,source,bus,phone};this.routes.push(r);this.ensure(r);return bus;}
 async ensure(r){try{let promise=modules.get(r.ctx);if(!promise){promise=r.ctx.audioWorklet.addModule(new URL('./shake-worklet.js',import.meta.url));modules.set(r.ctx,promise);}await promise;if(r.ctx.state==='closed'||r.disposed)return;
 r.node=new AudioWorkletNode(r.ctx,'airfield-shake',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2]});r.node.onprocessorerror=()=>{r.source.disconnect(r.node);r.node.disconnect();r.source.connect(r.bus);};r.source.disconnect(r.bus);r.source.connect(r.node);r.node.connect(r.bus);this.update(this.snapshot);
 }catch(e){r.error=e.message;}}
 update(phones){this.snapshot=phones;for(const r of this.routes)if(r.ctx.state!=='closed')r.node?.port.postMessage(phones.find(p=>p.track===r.phone)||{enabled:false,trigger:0});}
 disconnect(ctx){this.routes=this.routes.filter(r=>{if(r.ctx!==ctx)return true;r.disposed=true;r.node?.disconnect();r.bus.disconnect();return false;});}
}
