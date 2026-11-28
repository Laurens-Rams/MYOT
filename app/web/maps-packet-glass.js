import {NeutralGlassPhrase} from './neutral-glass-phrase.js';
import {neutralGlassReply,neutralGlassMaterial} from './neutral-packet-glass.js';
import {drumVolume} from './instrument-levels.js';

// A packet starts one quiet note, never an autonomous arpeggio. Reuse Neutral's
// size-led contour and cached struck-glass material, in the drum track's key.
export class MapsPacketGlass {
 constructor(){this.phrase=new NeutralGlassPhrase();this.last=-Infinity;}
 take(packet,now,music,amount,gain){
  if(!packet||!(amount>0&&gain>0)||now-this.last<.3)return null;
  const bytes=packet.up+packet.down,base=neutralGlassReply(bytes,music,.35);
  if(!base)return null;
  const reply=this.phrase.next(base,{bytes,music,closeness:.35,at:now});this.last=now;
  return {type:'maps-sample',sample:'packetGlass',role:'packet-glass',noteTarget:reply.note,
   amount:amount*reply.gain,velocity:100*gain,length:.95,
   pan:packet.up>packet.down?.16:-.16};
 }
}

export function playPacketGlass(player,{track,noteTarget,amount=0,volume=1,velocity=100,delay=0,pan=0}){
 const ctx=player.context;
 if(!(amount>0&&volume>0&&velocity>0)||!Number.isFinite(noteTarget)||!Number.isInteger(track)||track<1||track>5||ctx.state!=='running'&&typeof ctx.startRendering!=='function')return false;
 // At most four short voices per phone; dense traffic cannot grow a backlog.
 const at=ctx.currentTime+Math.max(0,delay);
 if([...player.voices].filter(v=>v.track===track&&v.packetGlass&&v.at<=at&&v.end>at).length>=4)return false;
 const source=ctx.createBufferSource(),gain=ctx.createGain(),stereo=ctx.createStereoPanner();
 source.buffer=neutralGlassMaterial(ctx,noteTarget);gain.gain.value=amount*drumVolume(volume)*Math.min(1,velocity/110)*.55;
 stereo.pan.value=pan;source.connect(gain).connect(stereo).connect(player.packetOutput(track));
 const voice={track,source,gain,at,end:at+.95,packetLayer:true,packetGlass:true};player.voices.add(voice);
 source.onended=()=>{source.disconnect();gain.disconnect();stereo.disconnect();player.voices.delete(voice);};source.start(at);source.stop(voice.end);return true;
}
