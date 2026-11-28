import {strengthCeiling} from './burst-slots.js';
import {BurstRange} from './burst-range.js';
import {CIRCLE_HISTORY_MS} from './circle-time.js';

// A display choice belongs to a burst's first appearance, not to a frame.
// Keep it through recognition rebuilds, geometry changes and turn changes.
export class BurstScaleMemory {
  constructor(){this.range=new BurstRange();this.scope=null;this.entries=new Map();this.prunedAt=-Infinity;}
  apply(bursts,ceiling,scope,time,automatic=false,ignore=()=>false){
    if(scope!==this.scope){this.scope=scope;this.entries.clear();this.prunedAt=-Infinity;this.range.reset();}
    if(automatic)this.range.update(bursts,time,ceiling,ignore);
    for(const burst of bursts){
      let saved=this.entries.get(burst.id);
      if(!saved||saved.start!==burst.start){
        saved={start:burst.start,end:burst.end,ceiling:strengthCeiling(ceiling)*(automatic?this.range.multiplier(burst):1)};
        this.entries.set(burst.id,saved);
      }
      saved.end=burst.end;
      burst.scaleMultiplier=saved.ceiling;
    }
    if(time-this.prunedAt>=1000||time<this.prunedAt){
      // Longer than the maximum visible turn; only expired display history goes.
      for(const [id,saved] of this.entries)if(saved.end<time-CIRCLE_HISTORY_MS)this.entries.delete(id);
      this.prunedAt=time;
    }
    while(this.entries.size>300000)this.entries.delete(this.entries.keys().next().value);
    return bursts;
  }
}
