import {CircleMusicPublisher,musicSource} from './circle-music-events.js';
// Timing/direction from the payload group that actually triggered the sound.
// BurstBuffer IDs are not the activity viewer's packet IDs; never equate them.
export function kineticCircleNotes(state,burst,plan,now,receivedAt){
 const source=musicSource(state,burst.track,'neutral');if(!source||!burst.sources?.length)return [];
 const sourceNow=source.data.now_ms+Math.max(0,Math.min(750,now-receivedAt));
 return burst.sources.flatMap(group=>plan.events.filter(e=>e.type==='on'&&e.velocity>0).slice(0,4).map(e=>({
  event:{track:burst.track,note:Math.round(plan.note),kind:'kinetic',duration:.12,release:.05,velocity:e.velocity},
  meta:{delay:.004+e.time,phrase:`neutral/${burst.sourceId}/${group.direction}`,part:e.part,trigger:'group',direction:group.direction,
   sourceMs:Math.max(0,sourceNow-group.firstAgeMs),sourceEndMs:Math.max(0,sourceNow-group.lastAgeMs),service:'neutral'},
 })));
}
export class NeutralKineticPublisher extends CircleMusicPublisher {
 burst(state,burst,plan,now,receivedAt){for(const n of kineticCircleNotes(state,burst,plan,now,receivedAt))this.note('neutral',n.event,state,n.meta);}
}
