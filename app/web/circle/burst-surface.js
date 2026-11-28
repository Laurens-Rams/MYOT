// One offset shadow stroke and one unchanged evidence stroke. No canvas blur,
// shadow map, neighbour search or additional rendering pass.
export function drawBurstMark(ctx,{radius,start,end,width,ink,tipInk=null,alpha=1,active=true,dash=[]}){
 const offset=Math.min(4.5,Math.max(1,width*.18))/radius;
 ctx.beginPath();ctx.arc(450,450,radius,start+offset,end+offset);
 ctx.sceneShadow=true;ctx.setLineDash(dash);ctx.globalAlpha=alpha*(active?.62:.16);ctx.strokeStyle='#000000';ctx.lineWidth=width+3;ctx.stroke();ctx.sceneShadow=false;
 ctx.beginPath();ctx.arc(450,450,radius,start,end);
 let body=ink;
 if(tipInk){
  body=ctx.createLinearGradient(450+Math.cos(start)*radius,450+Math.sin(start)*radius,450+Math.cos(end)*radius,450+Math.sin(end)*radius);
  body.addColorStop(0,ink);body.addColorStop(.65,ink);body.addColorStop(1,tipInk);
 }
 ctx.globalAlpha=alpha*(active?1:.35);ctx.strokeStyle=body;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.stroke();
}
