import {drawAppIcon} from './app-icons.js';
// Retain the existing drawing contract as a vector scene. No packet, detector,
// slot, label-placement or musical decision is made by this adapter.
const fields=['fillStyle','strokeStyle','globalAlpha','lineWidth','lineCap','lineJoin','font','textAlign','textBaseline','lineDashOffset'];
const pathMethods=['moveTo','lineTo','bezierCurveTo','quadraticCurveTo','arc','rect','closePath'];
export class ScenePath {
 constructor(raster=true){this.commands=[];this.native=raster&&typeof Path2D!=='undefined'?new Path2D():null;}
}
for(const name of pathMethods)ScenePath.prototype[name]=function(...args){this.commands.push([name,...args]);this.native?.[name](...args);};
export const scenePath=ctx=>ctx.newScenePath?.()??new Path2D();
export class SceneCapture {
 constructor(){this.reset();}
 reset(){this.ops=[];this.labels=[];this.label=null;this.depth=0;this.traceBase=0;this.group=null;this.key=null;this.softShadow=false;this.suspended=false;this.path=[];return this;}
 wrap(native){
  const self=this;
  const state=()=>Object.fromEntries([...fields.map(k=>[k,native[k]]),['dash',native.getLineDash()],...(self.softShadow?[['softShadow',true]]:[])]);
  const record=(type,args)=>{
   if(self.suspended)return;
   const op={type,args,state:state(),z:self.depth,traceBase:self.traceBase,group:self.group,key:self.key};
   if(self.label){
    // Frozen layout boxes can predate an instrument subtitle or a loaded font.
    // Capture the real ink too, so amount rows cannot escape the label layer.
    let bounds=null;
    if(type==='fillText'||type==='strokeText'){
     const m=native.measureText(String(args[0])),x=args[1],y=args[2],pad=type==='strokeText'?(native.lineWidth||1)/2:0;
     bounds={x:x-(m.actualBoundingBoxLeft??0)-pad,y:y-(m.actualBoundingBoxAscent??12)-pad,width:(m.actualBoundingBoxLeft??0)+(m.actualBoundingBoxRight??m.width)+pad*2,height:(m.actualBoundingBoxAscent??12)+(m.actualBoundingBoxDescent??3)+pad*2};
    }else if(type==='fillRect'||type==='strokeRect'){
     const [x,y,w,h]=args,pad=type==='strokeRect'?(native.lineWidth||1)/2:0;
     bounds={x:Math.min(x,x+w)-pad,y:Math.min(y,y+h)-pad,width:Math.abs(w)+pad*2,height:Math.abs(h)+pad*2};
    }
    if(bounds){const b=self.label.box,right=Math.max(b.x+b.width,bounds.x+bounds.width),bottom=Math.max(b.y+b.height,bounds.y+bounds.height);b.x=Math.min(b.x,bounds.x);b.y=Math.min(b.y,bounds.y);b.width=right-b.x;b.height=bottom-b.y;}
    self.label.ops.push(op);
   }else self.ops.push(op);
  };
  return new Proxy(native,{
   get(target,name){
    if(name==='sceneAppIcon')return (...args)=>{record('appIcon',args);if(self.raster!==false)drawAppIcon(target,...args);};
    if(name==='sceneRaster')return self.raster!==false;
    if(name==='newScenePath')return ()=>new ScenePath(self.raster!==false);
    if(name==='sceneDepth')return self.depth;
    if(name==='sceneTraceBase')return self.traceBase;
    if(name==='sceneGroup')return self.group;
    if(name==='sceneKey')return self.key;
    if(name==='sceneShadow')return self.softShadow;
    if(name==='sceneSuspend')return self.suspended;
    if(name==='sceneCurve')return point=>self.ops.push({type:'curve',point,z:2});
    if(name==='beginSceneLabel')return box=>{
     if(self.label)return;
     self.label={box:{x:box.x,y:box.y,width:box.width,height:box.height,...(box.persistent?{persistent:true}:{}),...(box.stable?{stable:true}:{}),...(box.priority?{priority:box.priority}:{})},source:{x:box.x+box.width/2,y:box.y+box.height/2},ops:[],z:8};
     // Actual ink may grow when a font or amount row arrives. Its projection
     // must still use the first layout frame, not the new ink-box centre.
     if(box.stable)self.label.frame={x:box.x,y:box.y,width:box.width,height:box.height};
     if(box.pivot)self.label.pivot={...box.pivot};
    };
    if(name==='endSceneLabel')return ()=>{if(self.label){self.labels.push(self.label);self.label=null;}};
    if(name==='createLinearGradient')return (...args)=>{
     const gradient=target.createLinearGradient(...args),stops=[];
     const add=gradient.addColorStop.bind(gradient);
     gradient.addColorStop=(at,colour)=>{stops.push([at,colour]);add(at,colour);};
     gradient.sceneGradient={args,stops};return gradient;
    };
    if(name==='beginPath')return ()=>{self.path=[];if(self.raster!==false)target.beginPath();};
    if(pathMethods.includes(name))return (...args)=>{if(!self.suspended)self.path.push([name,...args]);if(self.raster!==false)target[name](...args);};
    if(name==='fill'||name==='stroke')return (...args)=>{
     const path=args[0] instanceof ScenePath?args[0]:null;
     if(!self.suspended)record(name,[(path?.commands||self.path).slice()]);
     if(self.raster!==false)target[name](...(path?[path.native,...args.slice(1)]:args));
    };
    if(['fillRect','strokeRect','fillText','strokeText'].includes(name))return (...args)=>{record(name,args);if(self.raster!==false)target[name](...args);};
    const value=target[name];return typeof value==='function'?value.bind(target):value;
   },
   set(target,name,value){
    if(name==='sceneDepth'){self.depth=value;return true;}
    if(name==='sceneTraceBase'){self.traceBase=value;return true;}
    if(name==='sceneGroup'){self.group=value;return true;}
    if(name==='sceneKey'){self.key=value;return true;}
    if(name==='sceneShadow'){self.softShadow=!!value;return true;}
    if(name==='sceneSuspend'){self.suspended=value;return true;}
    target[name]=value;return true;
   }
  });
 }
}
export function replayLabel(ctx,label){
 for(const op of label.ops){
  for(const field of fields){
   let value=op.state[field];
   if(value?.sceneGradient){const g=ctx.createLinearGradient(...value.sceneGradient.args);for(const stop of value.sceneGradient.stops)g.addColorStop(...stop);value=g;}
   if(value!==undefined)ctx[field]=value;
  }
  ctx.setLineDash(op.state.dash);
  if(op.type==='fill'||op.type==='stroke'){
   ctx.beginPath();for(const [name,...args]of op.args[0])ctx[name](...args);ctx[op.type]();
  }else if(op.type==='appIcon')drawAppIcon(ctx,...op.args);
  else ctx[op.type](...op.args);
 }
}
