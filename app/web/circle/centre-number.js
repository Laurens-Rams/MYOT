import {ReadableCentreGrains} from './readable-centre-grains.js';
import {CentreGlyphs} from './centre-glyph.js';
import {readableNumberLook as numberLook,numberFinish} from './centre-look.js';
import {dialFont} from './turn-layout.js';

// Mind Your Own Traffic's original grains flow around a fixed, centred source.
export class CentreNumber {
  constructor(canvas){
    this.canvas=canvas;this.field=new ReadableCentreGrains();this.glyphs=new CentreGlyphs();
    this.field.setLook(numberLook);
    // Recruit from an Airfield-sized field, then crop its centre. Resizing the
    // simulation to the small readout invokes its 4,800-grain minimum and packs
    // several times as many grains into the same numeral.
    this.field.resize(1600,900);
    this.field.points=this.field.points.filter(p=>Math.hypot(p.hx-800,p.hy-450)<170);
  }
  draw(value,{now=performance.now(),animate=true,style='grains',motion=1,movingShare=.18,edgeGrains=2,looseGrains=.15,wander=.35,colour='#ffffff'}={}){
    this.particleField=style==='grains'&&value!==null?this.field:null;
    const canvas=this.canvas,rect=canvas.getBoundingClientRect();
    const scale=Math.min(devicePixelRatio||1,2);
    const width=Math.max(1,Math.round(rect.width*scale));
    const height=Math.max(1,Math.round(rect.height*scale));
    const elapsed=Math.min(.05,Math.max(0,(now-(this.lastNow??now))/1000));
    this.lastNow=now;
    const key=[value,width,height,style,motion,movingShare,edgeGrains,looseGrains,wander,colour].join('/');
    if(this.key===key&&(!animate||style!=='grains'||value===null||motion===0))return;
    this.key=key;
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    const ctx=canvas.getContext('2d');ctx.setTransform(width/320,0,0,height/240,0,0);
    ctx.clearRect(0,0,320,240);
    if(value===null){ctx.fillStyle=colour;ctx.fillRect(148,119,24,2);this.initialised=false;return;}
    if(style!=='grains'){
      ctx.fillStyle=colour;ctx.font=dialFont(style,94);ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(String(value),160,120);return;
    }
    this.field.setLook({...numberLook,contour:edgeGrains,border:looseGrains,motion:motion*.5});
    this.field.setMovingShare(movingShare);this.field.setWander(wander);
    if(this.colour!==colour){this.field.pianoColors=Array(17).fill(colour);this.colour=colour;}
    this.time=(this.time||0)+(animate?elapsed:0);
    this.field.step([{id:'centre',x:800,y:450,life:1,reach:170,
      glyph:this.glyphs.glyph(value)}],animate?elapsed:0,this.time,!this.initialised||!animate||motion===0);
    this.initialised=true;
    ctx.save();ctx.translate(-640,-330);this.field.draw(ctx,numberFinish);ctx.restore();
  }
}
