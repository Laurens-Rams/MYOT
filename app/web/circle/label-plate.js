// Fit the visible lettering, including its side bearings and descenders, so
// top/bottom clearance matches, with a little more breathing room at the sides.
export function labelMetrics(ctx,text,padding=5,subtitle=''){
  ctx.textAlign='left';ctx.textBaseline='alphabetic';
  const m=ctx.measureText(text);
  const left=Number.isFinite(m.actualBoundingBoxLeft)?m.actualBoundingBoxLeft:0;
  const right=Number.isFinite(m.actualBoundingBoxRight)?m.actualBoundingBoxRight:m.width;
  const ascent=Number.isFinite(m.actualBoundingBoxAscent)?m.actualBoundingBoxAscent:10;
  const descent=Number.isFinite(m.actualBoundingBoxDescent)?m.actualBoundingBoxDescent:3;
  const verticalPadding=Math.max(2,padding-2);
  const metrics={width:Math.max(1,left+right)+2*padding,height:Math.max(1,ascent+descent)+2*verticalPadding,
    textX:padding+left,textY:verticalPadding+ascent,padding,verticalPadding};
  if(subtitle){
    const font=ctx.font,subFont='500 9px "Space Grotesk", sans-serif';
    ctx.font=subFont;const subWidth=ctx.measureText(subtitle).width;ctx.font=font;
    const width=Math.max(metrics.width,subWidth+2*padding);
    metrics.textX+=(width-metrics.width)/2;
    Object.assign(metrics,{subtitle,subFont,subX:(width-subWidth)/2,subY:metrics.height+7,width,height:metrics.height+12});
  }
  return metrics;
}

export function drawLabelPlate(ctx,box,text,metrics,ink,border=ink,lineWidth=.8){
  ctx.beginSceneLabel?.({...box,width:metrics.width,height:metrics.height});
  ctx.beginPath();ctx.rect(box.x,box.y,metrics.width,metrics.height);
  ctx.fillStyle='#06090f';ctx.fill();ctx.strokeStyle=border;ctx.lineWidth=lineWidth;ctx.stroke();
  ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.fillStyle=ink;
  // Add weight inside the existing padding without changing font metrics,
  // plate dimensions or the fixed centre of an already placed caption.
  ctx.strokeStyle=ink;ctx.lineWidth=.35;ctx.lineJoin='round';
  ctx.strokeText(text,box.x+metrics.textX,box.y+metrics.textY);
  ctx.fillText(text,box.x+metrics.textX,box.y+metrics.textY);
  if(metrics.subtitle){
    const font=ctx.font;ctx.font=metrics.subFont;
    ctx.fillText(metrics.subtitle,box.x+metrics.subX,box.y+metrics.subY);ctx.font=font;
  }
  if(metrics.evidenceRows?.length){
    const font=ctx.font;ctx.font='400 10px ui-monospace, monospace';ctx.fillStyle=metrics.evidenceColour||'#c3cdd9';
    metrics.evidenceRows.forEach((line,i)=>ctx.fillText(line,box.x+6,box.y+metrics.evidenceY+i*13));ctx.font=font;
  }
  ctx.endSceneLabel?.();
}
