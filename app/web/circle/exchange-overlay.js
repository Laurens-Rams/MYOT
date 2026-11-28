import {exitSeed,linkCut,remainingInk} from './turn-exit.js';
import {angle} from './model.js';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export function packetMarkAnchor(points,packet,period){
 for(const p of points||[]){
  if(!p.arc||p.alpha<=.01)continue;
  const e=p.burst?.packets?.find(e=>e[1]===packet);if(!e)continue;
  const a=clamp(angle(e[0],period),p.arc.start,p.arc.end);
  return {x:450+Math.cos(a)*p.arc.radius,y:450+Math.sin(a)*p.arc.radius,z:e[3]==='up'?5:0};
 }
 return null; // Never connect a guessed location or a label in place of a dot.
}
export function exchangeCurve(a,b){
 const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1,bend=Math.min(72,Math.max(24,len*.24));
 return [a,{x:(a.x+b.x)/2-dy/len*bend,y:(a.y+b.y)/2+dx/len*bend},b];
}
export function exchangePoint([a,c,b],t){const u=1-t;return{x:u*u*a.x+2*u*t*c.x+t*t*b.x,y:u*u*a.y+2*u*t*c.y+t*t*b.y};}
export function exchangeVisual(link,now,reduced=false){
 const age=now-link.createdAt,life=link.expiresAt-link.createdAt;
 if(age<0||age>=life)return null;
 // The arc stays with its real marks for the current circle turn. Only the
 // caption fades; missing anchors remove the arc when that traffic clears.
 return {alpha:clamp(age/180),labelAlpha:clamp(((link.captionUntil??link.createdAt+5200)-now)/1500),travel:reduced?1:clamp((age-180)/1150),pulse:reduced?0:Math.sin(clamp(age/1800)*Math.PI)};
}
export function exchangeCaption(link){
 const other=[...new Set((link.shownApps||[]).filter(p=>p.service&&p.service!=='whatsapp'&&p.service!=='unknown'&&p.app).map(p=>p.app))];
 return {title:link.label,detail:other.length?`WhatsApp alongside ${other.join(' / ')}`:''};
}
export class ExchangeOverlay{
 constructor(parent){
  this.canvas=document.createElement('canvas');this.canvas.className='circle-exchange-overlay';
  this.canvas.setAttribute('aria-label','Possible WhatsApp exchanges inferred from router traffic; recipients are unverified.');
  Object.assign(this.canvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'8'});
  parent.append(this.canvas);this.ctx=this.canvas.getContext('2d');
 }
 draw(links,now,rect,anchor,reduced=false){
  this.canvas.hidden=!links.length;
  if(!links.length){this.canvas.dataset.links='0';return 0;}
  const ratio=Math.min(2,globalThis.devicePixelRatio||1),w=Math.round(rect.width*ratio),h=Math.round(rect.height*ratio);
  if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}
  const c=this.ctx;c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,rect.width,rect.height);let drawn=0;
  for(const link of links){
   const v=exchangeVisual(link,now,reduced),a=anchor(link.from,link.fromPacket,link.fromEpoch),b=anchor(link.to,link.toPacket,link.toEpoch);
   if(!v||!a||!b)continue;
   const progress=Math.max(a.turnExit||0,b.turnExit||0);
   const cut=reduced?0:linkCut(progress,exitSeed(String(link.fromPacket)+'/'+link.toPacket));
   if(cut>=1||progress>=1)continue;
   const curve=exchangeCurve(a,b),end=exchangePoint(curve,v.travel),start=exchangePoint(curve,cut);
   // Right segment of the quadratic, with its original receive endpoint.
   const control={x:curve[1].x+(b.x-curve[1].x)*cut,y:curve[1].y+(b.y-curve[1].y)*cut};
   const fade=remainingInk(progress);if(reduced)v.alpha*=fade;
   drawn++;
   c.save();c.globalAlpha=v.alpha;c.lineCap='round';c.lineJoin='round';
   c.beginPath();c.moveTo(start.x,start.y);c.quadraticCurveTo(control.x,control.y,b.x,b.y);
   c.strokeStyle='#070d17';c.lineWidth=5;c.setLineDash([]);c.stroke();
   c.strokeStyle='#8fe9ff';c.lineWidth=1.5;c.setLineDash([3,6]);c.stroke();c.setLineDash([]);
   for(const [p,arrived]of [[a,true],[b,v.travel===1]]){
    if(p===a&&cut>0)continue;
    c.beginPath();c.arc(p.x,p.y,7+v.pulse*4,0,Math.PI*2);c.strokeStyle='#a6efff';c.lineWidth=1.6;c.stroke();
    if(arrived){c.beginPath();c.arc(p.x,p.y,3,0,Math.PI*2);c.fillStyle='#effcff';c.fill();}
   }
   if(!reduced&&v.travel>=cut&&v.travel<1){c.shadowBlur=12;c.shadowColor='#79dfff';c.fillStyle='#fff';c.beginPath();c.arc(end.x,end.y,3.2,0,Math.PI*2);c.fill();c.shadowBlur=0;}
   // A small arrow retains direction after the travelling light reaches B.
   const near=exchangePoint(curve,.94),dx=b.x-near.x,dy=b.y-near.y,len=Math.hypot(dx,dy)||1;
   c.beginPath();c.moveTo(b.x-dx/len*9-dy/len*3,b.y-dy/len*9+dx/len*3);c.lineTo(b.x,b.y);c.lineTo(b.x-dx/len*9+dy/len*3,b.y-dy/len*9-dx/len*3);c.strokeStyle='#b6f2ff';c.lineWidth=1.5;c.stroke();
   if(v.labelAlpha>0){
    c.globalAlpha=v.alpha*v.labelAlpha*(reduced?1:fade);
    const mid=exchangePoint(curve,.5),caption=exchangeCaption(link);c.font='500 12px "Space Grotesk",system-ui,sans-serif';c.textAlign='center';c.textBaseline='middle';
    const tw=Math.min(rect.width-32,Math.max(c.measureText(caption.title).width,c.measureText(caption.detail).width)),height=caption.detail?36:20,
     x=clamp(mid.x,tw/2+12,rect.width-tw/2-12),y=clamp(mid.y-16,14,rect.height-height);
    c.fillStyle='#080e17';c.fillRect(x-tw/2-7,y-10,tw+14,height);c.fillStyle='#c5f5ff';c.fillText(caption.title,x,y,tw);
    if(caption.detail){c.font='400 11px "Space Grotesk",system-ui,sans-serif';c.fillStyle='#a8c6d3';c.fillText(caption.detail,x,y+16,tw);}
   }c.restore();
  }
  this.canvas.dataset.links=String(drawn);return drawn;
 }
 destroy(){this.canvas.remove();}
}
