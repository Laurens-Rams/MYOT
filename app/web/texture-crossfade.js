import {TextureDSP} from './texture-dsp.js';
// Independent captured sound per side. Linear weights sum to one for correlated
// copies of the same Neutral source; a mid-fade request starts from those weights.
export class TextureCrossfade {
 constructor(sr,make=()=>new TextureDSP(sr)){this.sr=sr;this.make=make;this.layers=[];this.frame=0;this.out=new Float64Array(2);this.key=null;}
 weight(layer){const t=Math.max(0,Math.min(1,(this.frame-layer.start)/Math.max(1,layer.length)));return layer.from+(layer.to-layer.from)*t;}
 set(settings,bpm,key='base',seconds=1.1){
  this.layers=this.layers.filter(l=>l.to||this.weight(l)>1e-6);
  if(this.key===key&&this.layers.length){this.pending=null;this.layers.find(l=>l.key===key)?.engine.set(settings,bpm);return;}
  if(this.layers.length>=4&&!this.layers.some(l=>l.key===key)){this.pending={settings,bpm,key,seconds};return;}
  this.pending=null;const first=!this.layers.length,length=Math.max(1,Math.round(Math.max(.012,Math.min(5,seconds))*this.sr));
  let next=this.layers.find(l=>l.key===key);
  if(!next){next={key,engine:this.make(),from:0,to:0,start:this.frame,length};next.engine.set(settings,bpm);this.layers.push(next);}else next.engine.set(settings,bpm);
  for(const l of this.layers){const from=this.weight(l);Object.assign(l,{from:first?1:from,to:l===next?1:0,start:this.frame,length});}
  this.key=key;
 }
 reset(){for(const l of this.layers)l.engine.reset();const selected=this.layers.find(l=>l.key===this.key);this.layers=selected?[{...selected,from:1,to:1,start:this.frame,length:1}]:[];this.pending=null;}
 process(left,right){let l=0,r=0;for(const layer of this.layers){const w=this.weight(layer);if(w>0||layer.to){const sample=layer.engine.process(left,right);l+=sample[0]*w;r+=sample[1]*w;}}
  this.frame++;if(this.frame%128===0){this.layers=this.layers.filter(x=>x.to||this.weight(x)>1e-6);if(this.pending&&this.layers.length<4){const p=this.pending;this.set(p.settings,p.bpm,p.key,p.seconds);}}
  this.out[0]=l;this.out[1]=r;return this.out;
 }
}
