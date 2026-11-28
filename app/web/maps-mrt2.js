import {MRT2PanSound} from './maps-mrt2-pan.js';
export {mrt2Position} from './maps-mrt2-pan.js';

const rate = 48000, length = 7680;
export function mrt2Buffer(context, encoded) {
 if (typeof encoded !== 'string' || encoded.length !== 4*Math.ceil(length*4/3)) throw Error('Incomplete MRT2 audio.');
 const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) : Uint8Array.from(atob(encoded), c=>c.charCodeAt(0));
 if (bytes.length !== length*4) throw Error('Incomplete MRT2 stereo audio.');
 const samples = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const buffer = context.createBuffer(2,length,rate);
 for (let ch=0; ch<2; ch++) {
  const out = buffer.getChannelData(ch);
  for (let i=0; i<length; i++) out[i] = samples.getInt16(4*i+2*ch,true)/32768;
 }
 return buffer;
}

export class MapsMRT2Stream {
 constructor(request,onFirstAudio) { this.request=request; this.onFirstAudio=onFirstAudio; this.status='MRT2 Small ready to audition'; this.retry=0; }
 get failed() { return this.retry===Infinity; }
 renew(player,{track,identity,region,volume,amount,gestureKind}) {
  const ctx=player?.context;
  if (!ctx || ctx.state!=='running' || !(volume>0 && amount>0)) {this.release(track);return false;}
  if (performance.now()<this.retry) return false;
  let voice=this.voice;
  if (voice && (voice.ctx!==ctx || voice.identity!==identity || voice.track!==track)) {
   if (voice.track!==track) return false;
   this.stop(); voice=null;
  }
  if (!voice) {
   const bus=ctx.createGain(); bus.gain.value=0;
   player.router.connectPhone(ctx,bus,track,{traffic:false,texture:false});
   voice=this.voice={ctx,bus,pan:new MRT2PanSound(ctx,bus),track,identity,owner:crypto.randomUUID(),ends:0,abort:new AbortController()};
   this.status='Loading MRT2 Small';
  }
  const now=ctx.currentTime;
  if(voice.region!==region)voice.pan.select(region,gestureKind==='pan',now);
  voice.region=region; voice.until=performance.now()+900;
  const gain=voice.bus.gain;
  if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now); else gain.cancelScheduledValues(now);
  gain.setTargetAtTime(.52*Math.min(1.2,volume)*Math.min(1.2,amount),now,.014);
  gain.setTargetAtTime(0,now+.84,.012);
  if (!voice.pumping) {voice.pumping=true;void this.pump(voice);}
  return true;
 }
 async pump(v) {
  if (this.voice!==v) return;
  if (performance.now()>v.until || v.ctx.state!=='running') {this.stop();return;}
  try {
   const ahead=v.ends-v.ctx.currentTime;
   if (ahead>.185) {v.timer=setTimeout(()=>this.pump(v),Math.max(8,(ahead-.18)*1000));return;}
   const result=await this.request({action:'mrt2_chunk',owner:v.owner,region:v.region},v.abort.signal);
   if (this.voice!==v) return;
   if (performance.now()>v.until || v.ctx.state!=='running') {this.stop();return;}
   if (result.busy) {this.status='MRT2 is serving another audition';v.timer=setTimeout(()=>this.pump(v),160);return;}
   const buffer=mrt2Buffer(v.ctx,result.pcm);
   const now=v.ctx.currentTime, contiguous=v.ends>=now+.005;
   if (v.ends && !contiguous) {
    v.gaps=(v.gaps||[]).filter(time=>now-time<5);v.gaps.push(now);
    if (v.gaps.length>=3) throw Error('MRT2 paused after repeated audio gaps. Switch it off and on to retry.');
   }
   const start=contiguous?v.ends:now+.060;
   const source=v.ctx.createBufferSource(),gain=v.ctx.createGain();
   source.buffer=buffer;source.connect(gain).connect(v.pan.body);
   // Remove the provisional tail when the next block arrives in time. If a
   // block misses its deadline, both exposed waveform edges fade independently.
   if (contiguous && v.tail && now<v.ends-.008) {
    v.tail.gain.cancelScheduledValues(v.ends-.008);v.tail.gain.setValueAtTime(1,v.ends-.008);
   } else {
    gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(1,start+.008);
   }
   const first=!v.ends;
   v.ends=start+buffer.duration;v.tail=gain;
   gain.gain.setValueAtTime(1,v.ends-.008);gain.gain.linearRampToValueAtTime(0,v.ends);
   source.onended=()=>{source.disconnect();gain.disconnect();};
   source.start(start);
   if(first)this.onFirstAudio?.(v.track,start-now);
   this.status='Playing live MRT2 Small';
   v.timer=setTimeout(()=>this.pump(v),0);
  } catch (error) {
   if (this.voice!==v) return;
   const detail=error.message;
   const helperInterrupted=/helper application|NSCocoaErrorDomain (4097|4099)/i.test(detail);
   if (helperInterrupted && !v.ends && !v.retriedStartup) {
    v.retriedStartup=true;
    this.status='Reopening the MRT2 plug-in';
    v.timer=setTimeout(()=>this.pump(v),350);
    return;
   }
   this.stop();this.retry=Infinity;
   if (detail==='Unknown drum action.') this.status='The receiver needs the MRT2 setup update.';
   else if (/helper application|Google MRT2 could not open/i.test(detail)) this.status='macOS could not open Google’s MRT2 plug-in.';
   else this.status=detail;
  }
 }
 release(track) { if (this.voice?.track===track) this.stop(); }
 stop() {
  const v=this.voice;
  this.voice=null;
  if (!v) return;
  clearTimeout(v.timer);v.abort.abort();
  const now=v.ctx.currentTime;
  if (v.bus.gain.cancelAndHoldAtTime) v.bus.gain.cancelAndHoldAtTime(now); else v.bus.gain.cancelScheduledValues(now);
  v.bus.gain.setTargetAtTime(0,now,.005);
  setTimeout(()=>{v.pan.disconnect();v.bus.disconnect();},45);
  void this.request({action:'mrt2_stop',owner:v.owner}).catch(()=>{});
  this.status='MRT2 stopped';
 }
}
