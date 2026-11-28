import {joinEase} from './join-qr-model.js';

export const JOIN_TEXT_DURATION=400;
const MAX_GRAINS=1200,MARGIN=36,TEXT_CROSSFADE=60;
const noise=i=>{const n=Math.sin(i*127.1+311.7)*43758.5453;return n-Math.floor(n);};
export function textGrainAt(point,age){
 // A short impulse near the letters, followed by decay rather than a long drift.
 const t=Math.max(0,Math.min(1,age/JOIN_TEXT_DURATION)),travel=1-Math.pow(1-t,3);
 return {x:point.x+point.vx*travel+Math.sin(t*Math.PI)*point.sway,
  y:point.y+point.vy*travel-2*t,size:point.size*(1-.7*t),
  alpha:point.alpha*joinEase(age/TEXT_CROSSFADE)*Math.pow(1-t,1.6)};
}

// Capture only the displayed text, once on leaving. Actual browser line boxes
// retain its wrapping, headings, columns and selected font.
function captureNotice(notice){
 if(!document.createRange||!document.createTreeWalker)return null;
 const box=notice.getBoundingClientRect(),width=Math.ceil(Math.min(800,box.width)),height=Math.ceil(Math.min(600,box.height));
 if(width<1||height<1)return null;
 const raster=document.createElement('canvas');raster.width=width;raster.height=height;
 const ctx=raster.getContext('2d',{willReadFrequently:true}),walker=document.createTreeWalker(notice,4),range=document.createRange(),styles=new Map();
 ctx.fillStyle='#fff';let node,characters=0;
 while((node=walker.nextNode())&&characters<1000){
  let style=styles.get(node.parentElement);
  if(!style){const css=getComputedStyle(node.parentElement);ctx.font=`${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;const metrics=ctx.measureText('Mg');style={font:ctx.font,upper:css.textTransform==='uppercase',ascent:metrics.fontBoundingBoxAscent||parseFloat(css.fontSize)*.8,descent:metrics.fontBoundingBoxDescent||parseFloat(css.fontSize)*.2};styles.set(node.parentElement,style);}
  ctx.font=style.font;
  for(let i=0;i<node.textContent.length&&characters<1000;i++,characters++){
   const letter=node.textContent[i];if(/\s/.test(letter))continue;
   range.setStart(node,i);range.setEnd(node,i+1);const r=range.getBoundingClientRect();
   if(!r.width||r.bottom<box.top||r.top>box.top+height)continue;
   ctx.fillText(style.upper?letter.toUpperCase():letter,r.left-box.left,r.top-box.top+(r.height-style.ascent-style.descent)/2+style.ascent);
  }
 }
 const data=ctx.getImageData(0,0,width,height).data,candidates=[];
 for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){const alpha=data[(y*width+x)*4+3]/255;if(alpha>.15)candidates.push({x,y,alpha});}
 const points=[],count=Math.min(MAX_GRAINS,candidates.length);
 for(let i=0;i<count;i++){
  const p=candidates[Math.floor(i*candidates.length/count)],seed=noise(i),angle=Math.atan2(p.y-height/2,p.x-width/2)+(seed-.5)*.9,speed=6+noise(i+99)*18;
  points.push({...p,x:p.x+MARGIN,y:p.y+MARGIN,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,size:1.3+seed*.7,sway:(noise(i+31)-.5)*3});
 }
 return {raster,box,width,height,points};
}

export class JoinTextMotion{
 constructor(notice,stage){this.notice=notice;this.stage=stage;this.wanted=false;}
 setVisible(visible,now,reduced=false){
  if(this.wanted===visible)return;
  this.wanted=visible;
  if(visible){this.release();this.shownAt=now;this.notice.hidden=false;this.notice.style.opacity=reduced?1:0;this.notice.style.transform=reduced?'':'translateY(6px)';return;}
  this.shownAt=null;
  if(!reduced&&!this.notice.hidden){
   let captured;try{captured=captureNotice(this.notice);}catch{/* A plain fade remains available if canvas readback fails. */}
   this.started=now;this.opacity=Number(this.notice.style.opacity||1);
   if(captured){
    const host=this.stage.getBoundingClientRect(),{box,width,height}=captured;
    this.capture=captured;this.canvas=document.createElement('canvas');this.canvas.className='circle-join-text-grains';this.canvas.setAttribute('aria-hidden','true');
    this.width=width+MARGIN*2;this.height=height+MARGIN*2;
    const ratio=Math.min(globalThis.devicePixelRatio||1,2,Math.sqrt(1000000/(this.width*this.height)));
    this.canvas.width=Math.ceil(this.width*ratio);this.canvas.height=Math.ceil(this.height*ratio);this.ratio=ratio;
    Object.assign(this.canvas.style,{left:`${box.left-host.left-MARGIN}px`,top:`${box.top-host.top-MARGIN}px`,width:`${this.width}px`,height:`${this.height}px`});
    this.stage.append(this.canvas);this.notice.hidden=true;
   }else this.fadeOnly=true;
   this.frame(now,false);
  }else{this.notice.hidden=true;this.release();}
 }
 frame(now,reduced=false){
  if(this.wanted){
   const t=reduced?1:joinEase((now-this.shownAt)/450);
   if(t!==this.entryOpacity){this.entryOpacity=t;this.notice.style.opacity=t;this.notice.style.transform=t===1?'':`translateY(${6*(1-t)}px)`;}
   return;
  }
  if(this.started==null)return;
  const age=now-this.started;
  if(reduced||age>=JOIN_TEXT_DURATION){this.notice.hidden=true;this.release();return;}
  if(this.fadeOnly){this.notice.style.opacity=this.opacity*(1-joinEase(age/120));if(age>=120){this.notice.hidden=true;this.release();}return;}
  const ctx=this.canvas.getContext('2d');ctx.setTransform(this.ratio,0,0,this.ratio,0,0);ctx.clearRect(0,0,this.width,this.height);
  ctx.globalAlpha=this.opacity*(1-joinEase(age/TEXT_CROSSFADE));ctx.drawImage(this.capture.raster,MARGIN,MARGIN);
  ctx.fillStyle='#fff';
  for(const source of this.capture.points){const p=textGrainAt(source,age);ctx.globalAlpha=this.opacity*p.alpha;ctx.fillRect(p.x,p.y,p.size,p.size);}
  ctx.globalAlpha=1;
 }
 release(){
  if(this.canvas){this.canvas.remove();this.canvas.width=this.canvas.height=0;this.canvas=null;}
  if(this.capture){this.capture.raster.width=this.capture.raster.height=0;this.capture=null;}
  this.started=null;this.fadeOnly=false;this.entryOpacity=null;
 }
 reset(){this.wanted=false;this.notice.hidden=true;this.release();}
 destroy(){this.reset();}
}
