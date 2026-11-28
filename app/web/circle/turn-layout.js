import {payloadSlot} from './burst-slots.js';
export const mainLabel=group=>['app-start','voice','cue','curve','music','linkedin'].includes(group);
// Geometry is in the dial's 900-unit coordinate system, independent of browser size.
export class TurnLayout {
  constructor() {
    this.slots = new Map();
    this.layers = new Map();
    this.labels = new Map();
  }

  slot(burst, occupied, gap) {
    const level=payloadSlot(burst.payload,burst.service,burst.scaleMultiplier),ends=occupied[burst.direction][level];
    let placed=this.slots.get(burst.id);
    if (!placed || placed.level!==level) {
      let position=ends.findIndex(end=>end+gap<=burst.start);
      if(position<0)position=ends.indexOf(Math.min(...ends));
      placed={level,position};
      this.slots.set(burst.id,placed);
    }
    ends[placed.position]=Math.max(ends[placed.position],burst.end);
    return placed;
  }

  layer(id) {
    if (!this.layers.has(id)) this.layers.set(id,this.layers.size);
    return this.layers.get(id);
  }

  label(key,owner,group,limit,candidates) {
    const fixed=this.labels.get(key);
    if (fixed) return fixed.owner===owner ? fixed : null;
    const used=[...this.labels.values()];
    if (used.filter(box=>box.group===group).length>=limit) return null;
    for (const box of candidates) {
      if (box.x < 3 || box.x+box.width>897 || box.y<3 || box.y+box.height>897) continue;
      const overlaps=b=>{
        // App rows include a translucent backing and a byte subline. Reserve
        // their full painted extent, plus room for the gentle 3D projection.
        const app=group==='app-start'||b.group==='app-start',gx=app?10:4,gy=app?9:3;
        return box.x<b.x+b.width+gx&&box.x+box.width>b.x-gx&&box.y<b.y+b.height+gy&&box.y+box.height>b.y-gy;
      };
      if (used.some(b=>(!mainLabel(group)||mainLabel(b.group))&&overlaps(b))) continue;
      // A new main interaction may replace a network caption, never another
      // main interaction which the visitor has already seen.
      if(mainLabel(group))for(const [id,b]of this.labels)if(!mainLabel(b.group)&&overlaps(b))this.labels.delete(id);
      const placed={...box,owner,group,...(mainLabel(group)?{stable:true,priority:group==='app-start'?3:2}:{})};
      this.labels.set(key,placed);
      return placed;
    }
    return null;
  }
}

export const dialFaces = {
  pixel:{family:'"Squared", monospace', weight:400},
  clean:{family:'"Space Grotesk", sans-serif', weight:500},
  mono:{family:'"SFMono-Regular", Menlo, monospace', weight:400}
};
export function dialFont(face,size) {
  const {family,weight}=dialFaces[face] || dialFaces.clean;
  return weight+' '+size+'px '+family;
}
