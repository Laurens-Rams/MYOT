// Register only voices with an actual dry-layer implementation. New voices can
// join here after supplying their own layer routing; unknown voices stay whole.
export const DETAIL_VOICES=Object.freeze({
 drums:{label:'Groove drums',help:'Kick and main percussion follow left/right. Deep bass stays steady; lighter hits and echoes keep their spread.'},
 synth:{label:'Synth field',help:'The main chord and burst voice follow left/right. The lowest tone moves less; airy notes and echoes stay wide.'},
});
const unit=x=>Number.isFinite(x)?Math.max(0,Math.min(1,x)):0;
export function detailModes(value={}){return Object.fromEntries(Object.keys(DETAIL_VOICES).map(id=>[id,value?.[id]==='details'?'details':'whole']));}
export function movingDetails(settings={},instrument){return Object.hasOwn(DETAIL_VOICES,instrument)&&settings.spatial!==false&&settings.detailModes?.[instrument]==='details';}
export function detailControl(settings,instrument,balance=.5){return {detailAmount:movingDetails(settings,instrument)?unit(settings.spread??1):0,detailPosition:unit(balance)*2-1};}
export class DetailPositions {
 constructor(){this.positions=new Map();}
 read(track,frames,now){const f=frames.find(f=>f.track===track);if(f?.connected!==false&&f?.deadline>now&&Number.isFinite(f?.balance))this.positions.set(track,unit(f.balance));return this.positions.get(track)??.5;}
 clear(){this.positions.clear();}
}
