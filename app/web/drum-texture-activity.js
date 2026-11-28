const unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
// Use the drum engine's earned activity time, not a second gesture detector.
// Short pauses retain progress there, while activityGain quickly releases wet.
export function drumTextureBlend(entry,settings,now,identity){
 if(settings.control!=='maps')return 1;
 if(!entry||entry.identity!==identity||now<entry.at||now-entry.at>.6||['build','search','voice'].includes(entry.phase))return 0;
 const progress=unit(entry.seconds/Math.max(1,settings.rise||8));
 return progress*progress*(3-2*progress)*unit(entry.gate);
}
