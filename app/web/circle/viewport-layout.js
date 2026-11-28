// Page fit is independent of the note emphasis and phone count. Keep the data
// large; only a musical ring close to an edge is inset to fit its own extent.
export function circleViewScale(visuals){
 if(visuals.sceneMode!=='3d')return 1;
 return .94*(visuals.circleSize??1);
}
export function fitNoteRing(anchor,radius,margin=12){
 const r=Math.min(radius,450-margin),inset=r+margin;
 return {x:Math.max(inset,Math.min(900-inset,anchor.x)),y:Math.max(inset,Math.min(900-inset,anchor.y)),scale:r/Math.max(.001,radius)};
}
export function labelPlacement(box,anchor,scale,margin=8,bounds={left:0,top:0,width:900,height:900}){
 const width=box.width*scale,height=box.height*scale;
 return {x:Math.max(bounds.left+margin,Math.min(bounds.left+bounds.width-margin-width,anchor.x-width/2)),y:Math.max(bounds.top+margin,Math.min(bounds.top+bounds.height-margin-height,anchor.y-height/2)),scale};
}
export function sceneLabelPlacement(label,project,scale,margin=8,bounds){
 const b=label.box,f=label.frame??b,c={x:f.x+f.width/2,y:f.y+f.height/2},pivot=label.pivot??c,q=project(pivot.x,pivot.y,8);
 const a={x:q.x+(c.x-pivot.x)*scale,y:q.y+(c.y-pivot.y)*scale};
 const p=labelPlacement(f,a,scale,margin,bounds);
 return {...p,x:p.x+(b.x-f.x)*scale,y:p.y+(b.y-f.y)*scale};
}
export function bandReadout(band,size,viewScale=1){
 const radius=(band.inner+band.outer)/2;
 return {left:50,top:50-radius*viewScale/9,fontSize:Math.min(30,Math.max(18,(band.outer-band.inner)*viewScale*size/900*.8))};
}
// Names share the distance readout's screen position, not the orbiting label
// plane. Long names are ellipsised by CSS rather than extending into a lane.
export function phoneNamePlacement({readout=null,size,viewScale=1,centreScale=1,centre=null}){
 const single=!readout,unit=100/Math.max(1,size),left=readout?.left??(centre?centre.x/9:50),top=readout?.top??(centre?centre.y/9:50);
 const gap=single?24*size/900*viewScale*centreScale:readout.fontSize*.4+2;
 return {left,top:Math.min(97,top+gap*unit),fontSize:single?Math.max(11,Math.min(16,size/900*13)):Math.max(9,Math.min(12,readout.fontSize*.4))};
}
// Keep the original circle coordinates, but expose all of the page around it.
// Enlarging the circle no longer enlarges a square clipping mask with it.
export function pageViewport(phone,page,zoom=1){
 const unit=900/Math.max(1,phone.width),left=(page.left-phone.left)*unit,top=(page.top-phone.top)*unit;
 const width=page.width*unit,height=page.height*unit;
 const cx=(left+width/2-450)/zoom,cy=(450-top-height/2)/zoom;
 return {left,top,width,height,frustum:{left:cx-width/2,right:cx+width/2,top:cy+height/2,bottom:cy-height/2}};
}
