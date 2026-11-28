// Upper levels change orchestration and timbre without increasing burst density.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const phase=bar=>((bar%8)+8)%8;
export const upperNames=['Metal dialogue','Low / high exchange','Open harmonies','Peak / breath'];

export function upperGroove(events,bar,level,contrast=.75){
 if(level<5)return events;
 const section=phase(bar),depth=clamp(contrast);
 let notes=events.map(e=>({...e}));
 // Replace selected backbeats with the kit's clap, without doubling them.
 for(const e of notes){
  if(e.note===37&&e.beat===3&&section%2){e.note=41;e.kitVoice='clap';e.velocity=Math.round(e.velocity*.91);}
  if(level>=6&&e.note===38&&e.beat===.75){e.note=40;e.kitVoice='lowtom';e.velocity=70;e.length=.095;}
 }
 if(level>=6&&[2,3].includes(section)&&depth>0){
  // A two-bar half-time answer makes the following full groove feel different.
  notes=notes.filter(e=>!(e.beat===1&&[37,41].includes(e.note))&&
   !([38,39].includes(e.note)&&Math.round(e.beat*4)%2));
  for(const e of notes)if(e.beat===3&&[37,41].includes(e.note))e.velocity=108;
 }
 if(level>=7&&[4,5].includes(section)){
  for(const e of notes)if(e.note===38&&e.beat%1===.5){
   e.note=e.beat===2.5?39:43;e.kitVoice=e.note===39?'openhat':'rim';
   e.velocity=Math.round(e.velocity*.84);e.length=e.note===39?.12:.045;
  }
 }
 if(level>=8&&section===7&&depth>0){
  // A real breath before the downbeat: extra traffic can still answer it.
  const cut=depth<.4?3.5:depth<.8?3:2.5;
  notes=notes.filter(e=>e.beat<cut);
 }else if(level>=8&&section===6){
  for(const e of notes)if(e.note===37&&e.beat===1){e.note=41;e.kitVoice='clap';e.velocity=100;}
 }
 return notes;
}

export function upperAccent(hit,level,bar,index,{colour=.85,contrast=.75}={}){
 if(level<5)return hit;
 const section=phase(bar),amount=clamp(colour),e={...hit};
 if(e.type==='bell'){
  e.colour=level>=8&&[6,7].includes(section)?'flare':level>=7&&![2,3].includes(section)?'fifth':level>=6&&(level===6||[2,3].includes(section))?'hollow':'metal';
  e.colourAmount=amount;
  // Related registers, not new random pitches or extra independent hits.
  if(level>=7&&index%4===3&&amount>=.5)e.note=clamp(e.note-12,48,95);
 }else if(e.type==='tone'&&amount>=.5){
  const lift=level>=6&&section%2?12:0;
  e.note=clamp(e.note+lift,48,95);e.length=Math.max(.06,Math.min(.3,e.length*(section%2?.72:1)));
 }else if(e.kitVoice==='snare'&&section%2){e.note=41;e.kitVoice='clap';e.velocity=Math.round(e.velocity*.93);}
 else if(level>=6&&e.kitVoice==='rim'&&section%2===0){e.note=40;e.kitVoice='lowtom';e.length=.095;}
 return e;
}

export function bellColourSamples(base,sampleRate,kind,amount=1){
 if(!['metal','hollow','fifth','flare'].includes(kind)||amount<=0)return base;
 const mix=clamp(amount),duration=kind==='fifth'?.48:kind==='hollow'?.42:.36;
 const out=new Float32Array(Math.max(base.length,Math.round(sampleRate*duration))),f=261.626;
 let energy=0,target=0,peak=0;
 for(let i=0;i<out.length;i++){
  const t=i/sampleRate,w=2*Math.PI*f*t,a=Math.min(1,t/.003)*clamp((duration-t)/.03);
  const wet=kind==='hollow'?(Math.sin(w)+.12*Math.sin(w*2))*Math.exp(-t/.115):
   kind==='fifth'?(.7*Math.sin(w)+.42*Math.sin(w*1.498307)+.18*Math.sin(w*2))*Math.exp(-t/.14):
   kind==='flare'?(.7*Math.sin(w+2.3*Math.exp(-t/.055)*Math.sin(w*2.76))+.2*Math.sin(w*4.07))*Math.exp(-t/.085):
   (.65*Math.sin(w+1.2*Math.exp(-t/.04)*Math.sin(w*2.76))+.3*Math.sin(w*2.76))*Math.exp(-t/.09);
  out[i]=(base[i]||0)*(1-mix)+.42*a*wet*mix;
  energy+=out[i]**2;target+=(base[i]||0)**2;peak=Math.max(peak,Math.abs(out[i]));
 }
 // More colour should not secretly mean more energy or clipping.
 const gain=Math.min(Math.sqrt(target/Math.max(1e-12,energy)),.58/Math.max(1e-12,peak));
 for(let i=0;i<out.length;i++)out[i]*=gain;
 return out;
}
