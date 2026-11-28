// Sharp screen-space cores have their own resolution. Traffic/glow share a
// bounded total allocation across phones; no CSS pixelated upscaling.
export function circleResolution({width,height,dpr=1,phones=1,preset='high',quality=1}){
 const native=Math.max(1,Math.min(2,dpr)),count=Math.max(1,phones),area=Math.max(1,width*height);
 const budget=preset==='maximum'?24e6:preset==='balanced'?3e6:5e6;
 const sharpBudget=preset==='maximum'?24e6:preset==='balanced'?3e6:8e6;
 const requested=preset==='maximum'?native:Math.min(native,preset==='balanced'?1:count===1?2:count<4?1.5:1);
 const screenRatio=Math.min(requested,Math.sqrt(sharpBudget/count/area));
 const sceneRatio=Math.min(screenRatio,Math.sqrt(budget/count/area))*Math.sqrt(quality);
 return {screenRatio,sceneRatio,width:Math.max(1,Math.round(width*sceneRatio)),height:Math.max(1,Math.round(height*sceneRatio)),screenWidth:Math.round(width*screenRatio),screenHeight:Math.round(height*screenRatio)};
}
