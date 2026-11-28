const unit=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
// Rounded mono bass, using the same F register as the selected hook preview.
// Bass starts between kicks; this envelope cannot spill across the next beat.
export function playDropBass(player,o){
 const ctx=player.context,at=ctx.currentTime+Math.max(0,o.delay||0),length=Math.max(.06,Math.min(.32,o.length||.24));
 const sr=ctx.createOscillator(),harmonic=ctx.createOscillator(),mix=ctx.createGain(),low=ctx.createBiquadFilter(),gain=ctx.createGain();
 const frequency=440*2**(((o.noteTarget??29)-69)/12),level=unit(o.amount)*unit(o.volume??1)*unit(o.velocity/110)*.72;
 sr.type='sine';sr.frequency.value=frequency;harmonic.type='triangle';harmonic.frequency.value=frequency*2;mix.gain.value=.2;
 low.type='lowpass';low.Q.value=.6;low.frequency.value=220+520*unit(o.tone)*(.75+.25*unit(o.near??1));
 gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(level,at+.012);gain.gain.exponentialRampToValueAtTime(Math.max(.0001,level*.35),at+length*.6);gain.gain.linearRampToValueAtTime(0,at+length);
 sr.connect(low);harmonic.connect(mix);mix.connect(low);low.connect(gain);gain.connect(player.output(o.track));
 const source={stop:when=>{sr.stop(when);harmonic.stop(when);}},voice={track:o.track,source,gain,at,dropBass:true};player.voices.add(voice);
 sr.onended=()=>{for(const n of [sr,harmonic,mix,low,gain])n.disconnect();player.voices.delete(voice);};
 sr.start(at);harmonic.start(at);source.stop(at+length+.01);return true;
}
