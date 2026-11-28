// Shared by the accepted previews and live Maps drop.
export const SAW_CANDIDATES=['Low saw pulse','Wide minor saw','Rough chopped saw'];
export function sawPhrase(kind,bar){
 const root=kind===1?[29,29,25,27][bar%4]:29;
 const cells=kind===2?[0,2,3,4,6,7,8,10,12,14,15]:[0,2,4,6,7,8,10,12,14];
 return cells.map((step,i)=>({step,note:root+(kind===0&&bar%2&&step===14?3:kind===2&&step===10?12:0),
  length:step%2?.075:kind===1?.17:.13,accent:step%4===0?1:step===10?.86:.68,
  chord:kind===1&&[0,6,8,14].includes(step),pan:i%2?.1:-.1}));
}
export function playSaw(ctx,destination,{at,note,length,accent=1,chord=false,kind=0,open=.4,bpm=132,kickAt=null,colour=1,onended=null}){
 const beat=60/bpm,low=ctx.createBiquadFilter(),drive=ctx.createWaveShaper(),env=ctx.createGain();
 const body=ctx.createGain(),sub=ctx.createOscillator(),subGain=ctx.createGain(),nodes=[low,drive,env,body,sub,subGain];
 low.type='lowpass';low.Q.value=kind===2?1.1:.65;
 const top=(kind===1?950:kind===2?1500:650)+open*1700;
 low.frequency.setValueAtTime(top,at);low.frequency.exponentialRampToValueAtTime(kind===1?420:200,at+length);
 const curve=new Float32Array(1025),push=kind===2?2.2:1.3;
 for(let i=0;i<curve.length;i++)curve[i]=Math.tanh((i/512-1)*push)/push;
 drive.curve=curve;drive.oversample='4x';body.connect(low);low.connect(drive);drive.connect(env);
 const level=(kind===1?.32:.40)*accent;
 env.gain.setValueAtTime(0,at);env.gain.linearRampToValueAtTime(level,at+.005);
 env.gain.exponentialRampToValueAtTime(level*.38,at+length*.7);env.gain.linearRampToValueAtTime(0,at+length+.025);
 const duck=ctx.createGain();nodes.push(duck);env.connect(duck);subGain.connect(duck);duck.connect(destination);
 // Make room for every quarter-note kick; do not move the kick or add offbeat low hits.
 duck.gain.setValueAtTime(1,at);
 const origin=kickAt??Math.floor(at/beat)*beat;
 for(let k=0;k<=Math.ceil((at+length+.04-origin)/beat);k++){
  const kick=origin+k*beat;if(kick<at-1e-6)continue;
  if(kick>at){
   duck.gain.setValueAtTime(1,Math.max(at,kick-.004));
   duck.gain.linearRampToValueAtTime(.08,kick);
  }else duck.gain.setValueAtTime(.08,at);
  duck.gain.linearRampToValueAtTime(1,kick+.105);
 }
 sub.type='sine';sub.frequency.value=440*2**((note-69)/12);
 subGain.gain.setValueAtTime(0,at);subGain.gain.linearRampToValueAtTime(.26*accent,at+.008);
 subGain.gain.exponentialRampToValueAtTime(.025,at+length);subGain.gain.linearRampToValueAtTime(0,at+length+.025);sub.connect(subGain);
 const pitches=chord?[12,15,19]:[12],oscillators=[sub];
 for(const semitone of pitches)for(const sign of [-1,1]){
  const o=ctx.createOscillator(),g=ctx.createGain(),pan=ctx.createStereoPanner();
  o.type='sawtooth';o.frequency.value=440*2**((note+semitone-69)/12);o.detune.value=sign*(kind===1?8:kind===2?3:4);
  g.gain.value=(semitone===12?1:colour)/(2*Math.sqrt(pitches.length));pan.pan.value=chord?sign*.45:0;
  o.connect(g);g.connect(pan);pan.connect(body);oscillators.push(o);nodes.push(o,g,pan);
 }
 for(const o of oscillators){o.start(at);o.stop(at+length+.04);}
 sub.onended=()=>{nodes.forEach(n=>n.disconnect());onended?.();};
 return {stop:when=>{for(const o of oscillators)try{o.stop(when);}catch{}}};
}
