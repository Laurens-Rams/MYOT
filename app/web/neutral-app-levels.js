import {neutralAppProfile} from './neutral-app-textures.js';
const unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
const at=(row,now)=>{const t=unit((now-row.start)/row.duration);return t===1?row.target:row.from+(row.target-row.from)*t;};
// Per-phone level automation. Keep an outgoing app's level until the existing
// instrument fade ends; rapid reversals start at the currently audible level.
export class NeutralAppLevels {
 constructor(){this.rows=new Map();}
 clear(){this.rows.clear();}
 value(track,state,neutralState,regular,prefs,now){
  const assigned=s=>s?.graph?.graph?.studio?.assignments?.[track-1];
  if(assigned(neutralState)!=='neutral'){this.rows.delete(track);return unit(regular);}
  const identity=[neutralState?.graph?.session,neutralState?.devices?.find(d=>d.track===track-1)?.id,neutralState?.graph?.tracks?.find(t=>t.track===track)?.generation].join('|');
  let row=this.rows.get(track);if(row?.identity!==identity)row=null;
  const app=assigned(state)==='neutral'?!!neutralAppProfile(state,track,prefs).service:row?.app??false;
  const target=unit(prefs.enabled&&app?prefs.appLevel:regular);
  if(!row){row={identity,app,from:target,target,start:now,duration:1};this.rows.set(track,row);}
  else if(target!==row.target){const from=at(row,now);Object.assign(row,{from,target,start:now,duration:Math.max(100,(prefs.fade||1.1)*1000)});}
  row.app=app;return at(row,now);
 }
}
