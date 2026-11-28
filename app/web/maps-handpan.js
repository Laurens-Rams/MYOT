import {SCALE_NOTES} from './piano-scales.js';
import {retimeEvents} from './drum-distance-tempo.js';
const unit=x=>Math.max(0,Math.min(1,Number(x)||0)),mod=(n,d)=>(n%d+d)%d;
const contours=[[0,3,1,4,2,3,1,0],[0,2,4,3,1,4,2,1],[0,3,4,1,3,2,4,0]];

export function handpanNotes(music={}){
 const root=48+mod(Number.isInteger(music.root)?music.root:2,12),scale=SCALE_NOTES[music.scale]||SCALE_NOTES.minor_pentatonic;
 // Open chord tones, with a nearby upper response. Every pitch belongs to the
 // selected scale; all-notes mode uses a consonant minor palette for this trial.
 const degrees=scale.length===12?[0,3,5,7,10]:scale.length<=5?scale:[scale[0],scale[2],scale[3],scale[4],scale[6]];
 return [...new Set([...degrees.map(n=>root+n),root+12,root+12+degrees[1]])].filter(n=>n<=77);
}

// Packet-earned notes in a small repeating contour, not an autonomous song.
// Patterns are deliberate for this first audition; this is not a Genie model.
export class HandpanPackets {
 constructor(){this.queue=[];this.cursor=0;this.lastPacket=-Infinity;this.lastNote=null;this.nextBeat=-Infinity;this.lastHat=-Infinity;this.phrase=0;this.index=0;this.clock=null;this.soundingUntil=-Infinity;this.nextKick=null;}
 take(packets,{now,timing,options:o,gain=1,music={},opening=false,suspended=false,energy=0,pulse=.5}){
  retimeEvents(this.queue,this.clock,timing);this.clock={at:now,beat:timing.beat,bpm:timing.bpm};
  const sec=60/timing.bpm,events=[];
  if(!(gain>0)){this.queue=[];this.soundingUntil=-Infinity;this.lastPacket=-Infinity;return [];}
  const fresh=packets.filter(p=>p.id>this.cursor);for(const p of fresh)this.cursor=Math.max(this.cursor,p.id);
  const packet=fresh.reduce((a,b)=>!a||b.strength>a.strength?b:a,null);
  if(opening){this.queue=[];this.lastPacket=-Infinity;}
  else if(suspended){this.queue=[];if(packet)this.lastPacket=now;}
  else if(packet&&(o.handpanLevel??.78)>0){
   const gap=now-this.lastPacket;
   if(gap>=2){this.index=0;this.phrase++;this.lastNote=null;}
   this.lastPacket=now;
   // One slot for all arrivals in this eighth. Dense packets change touch and
   // register, never multiply voices or fill a backlog after traffic stops.
   if(timing.beat>=this.nextBeat-1e-8){
    const strength=unit(packet.strength),first=Math.ceil((timing.beat+.015/sec)*2-1e-8)/2;
    const notes=handpanNotes(music),shape=contours[mod(this.phrase,contours.length)],n=this.index++;
    const sizeLift=Math.min(2,Math.floor(Math.log2(1+(packet.up+packet.down)/1200)/3));
    let index=mod(shape[n%8]+(n%4?sizeLift:0),notes.length);
    if(notes[index]===this.lastNote)index=mod(index+1,notes.length);
    const note=notes[index];this.lastNote=note;this.nextBeat=first+(strength>.6?.5:1);
    const at=timing.timeFor(first),length=2.4+.55*strength;
    this.queue.push({type:'maps-sample',sample:'handpan',role:'packet-handpan',origin:'handpan-packets',
     at,sourceId:packet.id,capturedAt:packet.capturedAt??packet.at,traffic:true,note:note,noteTarget:note,velocity:Math.round((74+26*strength)*gain),
     amount:o.handpanLevel,length,pan:packet.up>packet.down?.12:-.12,touch:n%2});
    this.soundingUntil=Math.max(this.soundingUntil,at+length);
    // One small hat answer at most every two bars, only after the handpan has
    // established its phrase. A packet pays for it; quiet cannot start a hat.
    if(n>=6&&strength>.45&&first-this.lastHat>=8&&(o.handpanHats??.16)>0){
     const hat=Math.floor(first)+.5;this.lastHat=hat;
     this.queue.push({type:'maps-sample',sample:'aNoiseHat',cVoice:true,role:'handpan-hat',origin:'handpan-packets',
      sourceId:packet.id,capturedAt:packet.capturedAt??packet.at,traffic:true,at:timing.timeFor(hat),amount:o.handpanHats,velocity:72*gain,
      level:.28,length:.09,rate:.9,hp:2200,lp:6500,fade:.003,pan:.16});
    }
   }
  }
  this.nextKick=Math.max(this.nextKick??-Infinity,Math.ceil((timing.beat-.025/sec)*2));
  while(timing.timeFor(this.nextKick/2)<=now+.09){
   const beat=this.nextKick++/2,at=timing.timeFor(beat),pos=mod(Math.round(beat*2),8),bar=Math.floor(beat/4);
   const busy=!opening&&now-this.lastPacket<1.1;
   // Opening remains the regular four-on-the-floor. During play the downbeat
   // stays firm; one alternate bar trades a quarter for a quiet eighth pickup.
   const pattern=opening?{0:1,2:.86,4:.94,6:.86}:busy&&o.panningKickVariation&&mod(bar,4)===3?{0:1,3:.42,4:.92,6:.74}:busy?{0:1,2:.74,4:.94,6:.78}:{0:1,4:.91};
   const weight=pattern[pos]||0;
   if(pulse>0&&weight)events.push({type:'note',note:36,kitVoice:'kick',foundation:true,clocked:true,
    preserveAccent:true,role:'handpan-kick',at,length:.16,velocity:Math.round(108*pulse*gain*weight*(busy?.86:1))});
  }
  events.push(...this.queue.filter(h=>h.at<=now+.09&&h.at>=now-.025));this.queue=this.queue.filter(h=>h.at>now+.09);
  return events.sort((a,b)=>a.at-b.at);
 }
 noteStatus(now){return {handpanNotes:this.index,handpanLastNote:this.lastNote,handpanRinging:now<this.soundingUntil};}
 status(now){return {handpanMode:true,...this.noteStatus(now),
  panningFamily:'handpan',packetLayers:true,packetLayerGain:0,voiceGain:1,voiceMix:0,rollingPanPhase:'off',rollingPanMix:0,rollingPanGain:0};}
}
