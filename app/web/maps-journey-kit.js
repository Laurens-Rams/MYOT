export const PHRASE_FRAMES=81920,PHRASE_RATE=22050,PHRASE_BEATS=8;
export function decodePhrase(ctx,encoded){
 if(typeof encoded!=='string'||encoded.length!==4*Math.ceil(PHRASE_FRAMES*2/3))throw Error('Incomplete RAVE phrase');
 const bytes=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(encoded):Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
 if(bytes.length!==PHRASE_FRAMES*2)throw Error('Invalid RAVE phrase length');
 const buffer=ctx.createBuffer(1,PHRASE_FRAMES,PHRASE_RATE),pcm=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const out=buffer.getChannelData(0);
 for(let i=0;i<out.length;i++)out[i]=pcm.getInt16(2*i,true)/32768;
 return buffer;
}
export async function prepareJourneyKit(ctx){
 const {default:encoded}=await import('./maps-phrase-bank.js');
 const bank=[];
 for(const phrase of encoded){
  bank.push(decodePhrase(ctx,phrase));
  // Yield between phrases on older Macs during warm-up.
  if(bank.length%3===0)await new Promise(resolve=>setTimeout(resolve,0));
 }
 return bank;
}
// A suspended UI can miss the next renewal. Fade the final 18 ms before
// the lease expires even when there is no later callback to release the phone.
function renewUntil(voice,level,expires){
 const param=voice.gain.gain;
 param.setValueAtTime(level,expires-.018);
 param.linearRampToValueAtTime(0,expires);
 voice.source.stop(expires);
}
export function playJourneyPhrase(player,{track,identity,region,beat,bpm,liveRave,amount,volume,phoneCount=1,delay=0}){
 const ctx=player.context,prepared=player.journeyKit?.[region];
 if(!prepared||!(amount>0&&volume>0&&bpm>0))return false;
 const cycle=Math.floor(beat/PHRASE_BEATS),at=ctx.currentTime+Math.max(0,delay);
 const phase=((beat%PHRASE_BEATS)+PHRASE_BEATS)%PHRASE_BEATS/PHRASE_BEATS;
 const rate=bpm/60*prepared.duration/PHRASE_BEATS;
 player.journeyPlaying??=new Map();player.journeyBuses??=new Map();
 const old=player.journeyPlaying.get(track);
 const fresh=liveRave?.get(ctx,track,region,identity,bpm,old);
 const active=old&&player.voices.has(old)&&old.expires>at&&old.identity===identity;
 const same=active&&old.region===region;
 // Let the first live take enter on the next half beat. Later takes resolve
 // every two bars, so repeated pans need never wait for a whole phrase.
 const hold=same&&old.cycle===cycle&&old.buffer!==prepared&&liveRave===old.liveRave;
 const buffer=hold?old.buffer:fresh||prepared;
 const level=Math.min(1.2,volume)*Math.min(1.2,amount)*.60/Math.max(1,phoneCount);
 const expires=at+Math.max(.85,100/bpm);
 // Distance can change the tempo on every tick. Track the beat actually
 // played at the previous rate, then retime the same source at the audio clock.
 const playedBeat=active?old.beat+(at-old.at)*old.bpm/60:null;
 if(same&&buffer===old.buffer&&Math.abs(playedBeat-beat)<.10){
  if(rate!==old.rate)old.source.playbackRate.setValueAtTime(rate,at);
  const param=old.gain.gain;
  // Cancel the previous tail before extending it, including a renewal that
  // arrives while that tail is already fading.
  if(at>=old.expires-.018&&param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(at);
  else param.cancelScheduledValues(Math.max(at,old.expires-.019));
  Object.assign(old,{at,beat:playedBeat,bpm,rate,cycle,liveRave,expires});
  param.setTargetAtTime(level,at,.015);
  renewUntil(old,level,expires);
  return false;
 }
 if(old&&player.voices.has(old)){
  if(old.gain.gain.cancelAndHoldAtTime)old.gain.gain.cancelAndHoldAtTime(at);
  else old.gain.gain.cancelScheduledValues(at);
  old.gain.gain.linearRampToValueAtTime(0,at+.018);
  old.source.stop(at+.019);
 }
 if(!player.journeyBuses.has(track)){
  const bus=ctx.createGain();player.router.connectPhone(ctx,bus,track,{traffic:false,texture:false});player.journeyBuses.set(track,bus);
 }
 const source=ctx.createBufferSource(),gain=ctx.createGain();
 source.buffer=buffer;source.loop=true;source.playbackRate.value=rate;
 gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+.018);
 source.connect(gain).connect(player.journeyBuses.get(track));
 const voice={source,gain,track,identity,region,buffer,at,beat,bpm,rate,cycle,liveRave,expires};
 player.journeyPlaying.set(track,voice);player.voices.add(voice);
 source.onended=()=>{
  source.disconnect();gain.disconnect();player.voices.delete(voice);
  if(player.journeyPlaying.get(track)===voice)player.journeyPlaying.delete(track);
 };
 source.start(at,phase*buffer.duration);renewUntil(voice,level,expires);
 return true;
}
