import {panningPhrase} from './maps-panning-phrase.js';
const mod=(n,d)=>((n%d)+d)%d;
const families=['body','machined','carbon'];

// Traffic chooses a colour; the shared beat chooses its position. One excerpt
// occupies the foreground at a time. Meter zeros alone never advance colours.
export class PanningCycle {
 constructor(){this.lastPacket=-Infinity;this.episode=-1;this.wanted='body';this.colour=0;this.colourBeat=null;this.choices=[];this.nextBeat=-Infinity;}
 observe(packet,now,alternate=true,beat=now*2,holdBeats=16){
  if(!packet)return;
  const reset=now-this.lastPacket>=8;
  if(reset){this.colour=0;this.colourBeat=beat;}
  if(now-this.lastPacket>=.8){
   this.episode++;
   if(!reset&&this.colourBeat!==null&&beat-this.colourBeat>=holdBeats){this.colour=(this.colour+1)%3;this.colourBeat=beat;}
   this.colourBeat??=beat;
  }
  this.wanted=alternate?families[this.colour]:'body';this.lastPacket=now;
 }
 phrase(packet,{now,timing,options:o,gain,progress}){
  if(!packet||!(o.panningReply>0)||timing.beat<this.nextBeat-1e-8)return null;
  const family=o.panningAlternates?this.wanted:'body',sec=60/timing.bpm;
  // Reserve beyond the common 90ms scheduler horizon, then use a whole beat.
  // Excerpts start at the corresponding source beat, not arbitrary offsets.
  const grid=family==='body'?2:1,first=Math.ceil((timing.beat+.105/sec)*grid-1e-8)/grid,beats=2;
  this.nextBeat=first+beats;
  this.choices=this.choices.filter(c=>c.until>=timing.beat-4);
  const choice={from:first,until:first+beats,family,sourceId:packet.id,episode:this.episode};this.choices.push(choice);
  if(family==='body')return {...choice,hits:panningPhrase(progress,packet.strength,o.panningReply,gain,this.episode).hits};
  return {...choice,hits:[{beat:0,type:'maps-sample',selectedMaps:true,selectedGroup:'panning-cycle',
   sample:family,sourceBpm:125,rate:timing.bpm/125,offset:mod(first,12)*60/125,length:beats*sec,
   level:family==='machined'?.48:.40,amount:o.panningReply,velocity:Math.round((82+22*packet.strength)*gain),
   hp:family==='machined'?240:180,lp:family==='machined'?3300:4000,trebleDb:-4.5,
   role:'panning-'+family}]};
 }
 choice(beat){return this.choices.findLast(c=>beat>=c.from-1e-8&&beat<c.until-1e-8);}
 kick(beat){
  const step=Math.round(beat*4),pos=mod(step,16),bar=Math.floor(beat/4),choice=this.choice(beat);
  if(!choice)return pos===0?1:pos===8?(mod(bar,2)?.87:.94):0;
  const variant=(families.indexOf(choice.family)+mod(bar,2))%3;
  // The downbeat stays dependable. Each alternative replaces a quarter kick
  // with one softer eighth-note pickup, so there is no second kick layer.
  const patterns=[{0:1,4:.76,8:.94,12:.82},{0:1,8:.93,14:.46},{0:1,6:.43,8:.91,12:.78}];
  return patterns[variant][pos]||0;
 }
 status(beat){const c=this.choice(beat);return {panningFamily:c?.family??'quiet',panningEpisode:Math.max(0,this.episode+1)};}
}
