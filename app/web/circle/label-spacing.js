// Test screen-space boxes after lane compression / camera projection. Never
// slide an existing caption along time to solve a collision; omit the overlap.
export const labelsOverlap=(a,b,gap=3)=>a.x<b.x+b.width+gap&&a.x+a.width>b.x-gap&&a.y<b.y+b.height+gap&&a.y+a.height>b.y-gap;
export function reserveLabel(box,occupied){
 if(occupied.some(other=>labelsOverlap(box,other)))return false;
 occupied.push(box);return true;
}
