// Piano touch and phrasing. These functions author articulation and harmonic
// constraints, never a stored melody. Genie still chooses each attacked pitch.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const PIANO_TOUCHES={lyrical:'Singing legato',rubato:'Breathing rubato',detached:'Light staccato'};
export const TYPING_TEXTURES={chordal:'Chord accents · singing lead',tremolo:'Tremolo · repeating pairs',single:'Single-note line'};

export function shapeTyping(hits,request,options){
 const amount=options.expression??.75,touch=options.touch||'lyrical',n=hits.length;
 const texture=options.typingTexture||'chordal',pedal=options.typingPedal??.65;
 const voices=clamp(Math.round(options.typingVoices??3),1,3),tension=request.context.tension??0;
 const strength=clamp(Math.log2(1+(request.cue.bytes||164)/64)/8,0,1);
 const peak=Math.max(1,Math.round((n-1)*(.45+.2*strength)));
 const rubato=(touch==='rubato'?.65:touch==='lyrical'?.3:0)*amount;
 const gaps=Array.from({length:n},(_,i)=>1+rubato*Math.cos(2*Math.PI*i/Math.max(1,n-1)));
 const unit=request.seconds*.88/gaps.reduce((a,b)=>a+b,0);let offset=0;
 return hits.map((hit,i)=>{
  const gap=gaps[i]*unit,arch=Math.sin(Math.PI*i/Math.max(1,n-1));
  const role=i===0?'arrival':i===n-1?'suspension':i===peak?'accent':'passing';
  const pickup=i===0&&(request.phraseStart??request.cue.at)===request.cue.at;
  const strong=role==='accent'||role==='arrival'&&!pickup;
  const at=request.cue.at+offset;offset+=gap;
  const accent=amount*(pickup?.12:strong?.65:role==='suspension'?.3:.15);
  const chordVoices=texture==='single'?1:texture==='tremolo'?Math.min(2,voices):strong?voices:Math.min(2,voices);
  return {...hit,at,role,expression:amount,touch,accent,deltaTime:gap,texture,tension,chordVoices,
   recallPair:texture==='tremolo'&&i%2===1,
   preserveArticulation:true,
   duration:Math.max(.07,gap*(touch==='detached'?.45:1.15+.85*pedal),role==='suspension'&&touch!=='detached'?.28+.25*tension:0),
   release:Math.min(.8,options.release*(touch==='detached'?.5:1.4+1.35*pedal)),
   // A lighter first strike, not an amplitude/attack fade over the episode.
   velocity:clamp(hit.velocity*(pickup?.8:1+amount*(strong?.4:.2+.15*arch))*(texture==='tremolo'&&i%2?.8:1),.05,.92)};
 });
}

export function singingKeys(pitch,previous,role,expression=.75,tension=1){
 const keys=pitch.allowed;
 if(!keys.length||!role||expression===0)return keys;
 const last=Number.isFinite(previous)?previous:pitch.anchor;
 const centre=keys.reduce((best,n,i)=>Math.abs(n-last)<Math.abs(keys[best]-last)?i:best,0);
 const radius=role==='accent'?3:2;
 let nearby=keys.filter((_,i)=>Math.abs(i-centre)<=radius);
 const preferred=role==='arrival'||role==='accent'?nearby.filter(n=>pitch.chord.includes(n)):
  role==='suspension'&&tension>.1?nearby.filter(n=>!pitch.chord.includes(n)):nearby;
 // Recompute against today's register even if the last note was far away.
 return preferred.length?preferred:nearby.length?nearby:keys;
}

// Fixed-note methods get the same chord accents. Genie selects its companions
// itself from harmonyKeys; both paths use only the current distance palette.
export function typingVoicing(pitch,note,count=1){
 const companions=pitch.chord.filter(n=>n!==note).sort((a,b)=>{
  const cost=n=>Math.abs(n-note)+(Math.abs(n-note)<3?20:0);
  return cost(a)-cost(b)||a-b;
 });
 return [note,...companions.slice(0,Math.max(0,count-1))];
}

export function shapeAction(hits,options){
 const amount=options.expression??.75;
 return hits.map((hit,i)=>hit.group!=='send'?hit:{...hit,
  velocity:clamp(hit.velocity*(options.sendAccent??1.6)*(i===hits.length-1?1:.9),.05,.92),
  accent:.45+.45*amount,
  duration:hit.duration+.2*amount,release:Math.min(2.4,hit.release*(1+.3*amount))});
}

