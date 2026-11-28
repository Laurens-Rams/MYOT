// Kept independent of Web Audio so the cold sample bank can be built in a worker.
export function renderGuitarNote(source,sourceRate,rate,note,body){
 const duration=body?3.5:4.8,length=Math.ceil(duration*rate),ratio=2**((note-60)/12);
 const channels=[];
 for(let c=0;c<2;c++){
  const out=new Float32Array(length),input=source[Math.min(c,source.length-1)];
  const sample=x=>{
   const i=Math.floor(x),f=x-i;
   return i>=0&&i+1<input.length?input[i]*(1-f)+input[i+1]*f:0;
  };
  if(body){
   let seed=note*213+17;
   const grain=Math.floor(.22*rate);
   for(let start=0;start+grain<length;start+=Math.floor(.055*rate)){
    seed=(seed*1664525+1013904223)>>>0;
    const offset=(.16+.49*seed/4294967296)*sourceRate;
    for(let j=0;j<grain;j++){
     out[start+j]+=.5*sample(offset+j/rate*sourceRate*ratio)*(.5-.5*Math.cos(2*Math.PI*j/(grain-1)));
    }
   }
   for(let i=0;i<length;i++)out[i]*=Math.min(1,i/rate/.32,(duration-i/rate)/.6);
  }else{
   for(let i=0;i<length;i++){
    const t=i/rate;
    let value=sample(t*sourceRate*ratio);
    if(t<.018)value+=.12*sample(t*sourceRate)*(1-t/.018);
    out[i]=value*Math.min(2.6,1+t*.62)*Math.exp(-t/5)*Math.min(1,t/.001,(duration-t)/.35);
   }
  }
  channels.push(out);
 }
 return channels;
}
