import {qrGrain,qrTexture,qrDashRects} from './join-qr-model.js';

// The entrance and continuing invitation share the same pixel/dash renderer.
export function paintJoinQR(ctx,model,{left=0,top=0,side,now,visuals={},reducedMotion=false,settled=true,mapPoint=null,record=false,background='#06090f'}){
 const unit=side/model.total,seconds=now/1000,effects=[];
 const origins=record?[]:null,drawn=record?[]:null;
 const still={light:1,slice:0,shift:0};
 // qrGrain uses an options rest object per cell. Pass only its eight settings,
 // rather than copying the whole exhibition configuration hundreds of times.
 const grainVisuals={qrStyle:reducedMotion?'grains':visuals.qrStyle,qrGrainMotion:reducedMotion?0:visuals.qrGrainMotion,
  qrGrainSpeed:visuals.qrGrainSpeed,qrModuleSize:visuals.qrModuleSize,qrWanderReach:visuals.qrWanderReach,
  qrWanderAmount:visuals.qrWanderAmount,qrWanderTime:visuals.qrWanderTime,qrWanderActivity:visuals.qrWanderActivity};
 const stableDashes={qrDashGap:visuals.qrDashGap,qrDashGlitch:0};
 for(let i=0;i<model.cells.length;i++){
  const cell=model.cells[i],p=qrGrain(cell,reducedMotion?0:seconds,grainVisuals,model.n);
  const origin={x:left+(model.quiet+p.x)*unit,y:top+(model.quiet+p.y)*unit,size:p.size*unit};
  const gathered=mapPoint?.(origin,i,cell),{x,y,size}=gathered||origin;
  const texture=!settled||reducedMotion||visuals.qrStyle==='wander'?still:qrTexture(cell,seconds,visuals,model.n);
  ctx.fillStyle='#fff';ctx.globalAlpha=gathered?.alpha??texture.light;
  if(!cell.fixed&&visuals.qrShape!=='squares'){
   for(const r of qrDashRects(cell,seconds,reducedMotion||gathered?stableDashes:visuals))ctx.fillRect(x-size/2+r.x*size,y-size/2+r.y*size,r.width*size,r.height*size);
  }else ctx.fillRect(x-size/2,y-size/2,size,size);
  if(record){origins.push(origin);drawn.push({x,y,size});}
  if(texture.slice)effects.push({x,y,size,texture,seed:cell.seed});
 }
 if(effects.length||['wander','wanderHybrid'].includes(visuals.qrStyle)&&settled){
  ctx.save();ctx.beginPath();ctx.rect(left+model.quiet*unit,top+model.quiet*unit,model.n*unit,model.n*unit);ctx.clip();
  for(const {x,y,size,texture,seed}of effects){
   const strip=Math.max(.5,size*(.22+seed*.12)),edge=y-size*.46,sliceWidth=size*(.6+seed*.25);
   ctx.globalAlpha=texture.mix??1;ctx.fillStyle=background;ctx.fillRect(x-sliceWidth/2,edge,sliceWidth,strip);
   ctx.fillStyle='#fff';ctx.fillRect(x-sliceWidth/2+texture.shift*unit,edge,sliceWidth,strip);
   ctx.globalAlpha=.28*(texture.mix??1);ctx.fillRect(x-sliceWidth*.3-texture.shift*unit*.75,y+size*.3,sliceWidth*.6,Math.max(.5,strip*.45));
  }
  const n=model.n,q=model.quiet;ctx.globalAlpha=1;ctx.fillStyle=background;
  for(const[x,y,w,h]of [[0,0,9,9],[n-8,0,8,9],[0,n-8,9,8],[6,0,1,n],[0,6,n,1],[n-10,n-10,10,10]])ctx.fillRect(left+(q+x)*unit,top+(q+y)*unit,w*unit,h*unit);
  ctx.fillStyle='#fff';for(const cell of model.cells)if(cell.fixed)ctx.fillRect(left+(q+cell.x)*unit,top+(q+cell.y)*unit,unit,unit);
  ctx.restore();
 }
 ctx.globalAlpha=1;
 return record?{origins,drawn}:null;
}
