import {dialFont} from './turn-layout.js';

// Use the earlier Squared readout as destinations, not a per-frame image mask.
// The persistent grains still travel; font sampling is cached for each value.
export class CentreGlyphs {
 constructor(){this.cache=new Map();this.canvas=document.createElement('canvas');this.canvas.width=320;this.canvas.height=240;this.ctx=this.canvas.getContext('2d',{willReadFrequently:true});}
 glyph(value){
  const font=dialFont('pixel',94),key=value+'/'+document.fonts.check(font);
  if(this.cache.has(key))return this.cache.get(key);
  const ctx=this.ctx;ctx.clearRect(0,0,320,240);ctx.font=font;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff';ctx.fillText(String(value),160,120);
  const {data}=ctx.getImageData(0,0,320,240),points=[];
  for(let y=0;y<240;y+=4)for(let x=0;x<320;x+=4)if(data[(y*320+x)*4+3]>100)points.push([x-160,y-120]);
  if(this.cache.size>=204)this.cache.clear();this.cache.set(key,points);return points;
 }
}
