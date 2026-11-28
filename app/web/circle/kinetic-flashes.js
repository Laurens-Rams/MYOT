const clamp=x=>Math.max(0,Math.min(1,x));
export const kineticFlashLife=.28;
export function kineticFlashShapes(phrases,now,{reduceMotion=false}={}){
 const shapes=[];
 for(const p of phrases)if(p.instrument==='neutral')for(const n of p.notes){
  const age=(now-n.at)/1000;if(age<0||age>=kineticFlashLife||now>=p.end)continue;
  const a=n.anchor||p.anchor;if(!a?.matchedWindow)continue;
  const envelope=(1-age/kineticFlashLife)**2,blink=reduceMotion?1:age<.045||age>.085&&age<.12?1:.22;
  const colour=n.direction==='down'?'#82b9ff':'#f5f8ff',strength=clamp(n.velocity),axis=(a.angle??0)+Math.PI/2;
  const alpha=envelope*blink*(.55+.4*strength),x=a.x,y=a.y;
  const point=(u,v)=>({x:x+Math.cos(axis)*u-Math.sin(axis)*v,y:y+Math.sin(axis)*u+Math.cos(axis)*v});
  // A short bright slice and a close cloud of crisp grains, no expanding ring.
  shapes.push({path:[point(-5-4*strength,0),point(5+4*strength,0)],width:1.3,colour,alpha});
  const count=8+Math.round(strength*8),seed=String(n.id||n.at).split('').reduce((v,c)=>(Math.imul(v,31)+c.charCodeAt(0))>>>0,17);
  for(let i=0;i<count;i++){
   const h=(Math.imul(seed+i*1597,1664525)+1013904223)>>>0,u=(h%1000/999-.5)*18,v=((h>>>10)%1000/999-.5)*7;
   const drift=reduceMotion?0:Math.sin(i*3.1+Math.floor(age*28))*(1-age/kineticFlashLife)*1.8;
   const at=point(u+drift,v),size=.55+(i%3)*.2;
   shapes.push({path:[{x:at.x-size,y:at.y-size},{x:at.x+size,y:at.y-size},{x:at.x+size,y:at.y+size},{x:at.x-size,y:at.y+size}],fill:true,colour,alpha:alpha*(.45+(i%4)*.15)});
  }
 }
 return shapes.slice(-512);
}
